/** Reads every CIS-8 registration from the contract's `view`. CIS-8 is keyed by public key, so this is how an EVM *address* is resolved. */
import { ECDH } from 'node:crypto';
import { ContractAddress, ReceiveName } from '@concordium/web-sdk';
import { ConcordiumGRPCNodeClient, credentials } from '@concordium/web-sdk/nodejs';
import { keccak256, getAddress } from 'viem';
import { CIS8, GENESIS_HASH, GRPC, TIMEOUT_MS } from './config.ts';
import { Unavailable } from './errors.ts';
import { Reader } from './history.ts';
import type { ExternalKey } from './types.ts';

export interface Registration { owner: string; key: ExternalKey; proofScheme: string; status: 'Active' | 'Revoked'; updatedAt: string }

export function decodeView(buf: Buffer): Registration[] {
  const r = new Reader(buf);
  const count = r.u32();
  const out: Registration[] = [];
  for (let i = 0; i < count; i++) {
    const owner = r.account();
    const key = { namespace: r.string(), key_type: r.string(), public_key_hex: r.bytes().toString('hex') };
    const proofScheme = r.string();
    for (let n = r.u32(); n > 0; n--) { r.string(); r.string(); }
    const status = r.u8() === 0 ? 'Active' : 'Revoked';
    out.push({ owner, key, proofScheme, status, updatedAt: r.timestamp() });
  }
  // After the entries: the chain's genesis hash and the optional admin account.
  const genesis = r.take(32).toString('hex');
  if (genesis !== GENESIS_HASH) throw new Error(`view is for another chain (genesis ${genesis.slice(0, 16)}…)`);
  r.option(() => r.account());
  r.end();
  return out;
}

export function evmAddressOf(key: ExternalKey): string | null {
  if (!key.key_type.startsWith('secp256k1')) return null;
  try {
    const hex = key.public_key_hex.length === 128 ? `04${key.public_key_hex}` : key.public_key_hex;
    const full = ECDH.convertKey(hex, 'secp256k1', 'hex', 'hex', 'uncompressed') as string;
    return getAddress(`0x${keccak256(`0x${full.slice(2)}`).slice(-40)}`);
  } catch { return null; }
}

export type ListRegistrations = () => Promise<Registration[]>;

export function createCis8Reader({ ttlMs = 30_000, timeoutMs = TIMEOUT_MS } = {}): ListRegistrations {
  const client = new ConcordiumGRPCNodeClient(GRPC.host, GRPC.port, credentials.createSsl(), { timeout: timeoutMs });
  let cached: { at: number; value: Registration[] } | null = null;
  return async () => {
    if (cached && Date.now() - cached.at < ttlMs) return cached.value;
    try {
      const res = await client.invokeContract({ contract: ContractAddress.create(BigInt(CIS8.index), BigInt(CIS8.subindex)), method: ReceiveName.fromString('CIS-8.view') });
      if (res.tag !== 'success' || !res.returnValue) throw new Error('view call failed');
      const raw = res.returnValue as unknown as { buffer?: Uint8Array };
      const value = decodeView(Buffer.from(raw.buffer ?? (res.returnValue as unknown as Uint8Array)));
      cached = { at: Date.now(), value };
      return value;
    } catch (e) {
      throw new Unavailable('CIS-8 contract read', (e as Error).message);
    }
  };
}
