/** Decoder for the indexer's raw-hex CIS-8004 events (`payload.raw_hex`, `decoded: false`). */
import { AccountAddress } from '@concordium/web-sdk';

interface Base { tag: number; tokenId: string }
export type RegistryEvent = Base & (
  | { name: 'Mint'; amount: number; owner: string }
  | { name: 'Registered'; owner: string; agentUri: string | null; metadataHash: string | null; externalReference: ExternalRef | null; timestamp: string }
  | { name: 'URIUpdated'; agentUri: string | null; metadataHash: string | null; timestamp: string }
  | { name: 'ExternalReferenceSet'; externalReference: ExternalRef | null; timestamp: string }
  | { name: 'Revoked'; by: string; reason: string | null; timestamp: string }
  | { name: 'AgentWalletSet'; wallet: string | null; timestamp: string }
  | { name: 'Unknown'; rawHex: string }
);
export interface ExternalRef { contract: { index: string; subindex: string }; kind: 'Cis8'; namespace: string; keyType: string; publicKeyHex: string }

export class Reader {
  offset = 0;
  readonly buf: Buffer;
  constructor(buf: Buffer) { this.buf = buf; }
  take(n: number) {
    if (this.offset + n > this.buf.length) throw new Error(`truncated at byte ${this.offset}`);
    return this.buf.subarray(this.offset, (this.offset += n));
  }
  u8() { return this.take(1)[0]; }
  u32() { return this.take(4).readUInt32LE(); }
  u64() { return this.take(8).readBigUInt64LE(); }
  bytes() { return this.take(this.u32()); }
  string() { return this.bytes().toString('utf8'); }
  account() { return AccountAddress.toBase58(AccountAddress.fromBuffer(Uint8Array.from(this.take(32)).buffer)); }
  option<T>(read: () => T): T | null {
    const flag = this.u8();
    if (flag > 1) throw new Error(`bad option flag ${flag}`);
    return flag ? read() : null;
  }
  timestamp() { return new Date(Number(this.u64())).toISOString(); }
  tokenId() {
    if (this.u8() !== 8) throw new Error('token id is not 8 bytes');
    return this.u64().toString();
  }
  end() { if (this.offset !== this.buf.length) throw new Error(`${this.buf.length - this.offset} unread bytes`); }
}

function externalRef(r: Reader): ExternalRef {
  const contract = { index: r.u64().toString(), subindex: r.u64().toString() };
  const kind = r.u8();
  if (kind !== 0) throw new Error(`unknown external reference kind ${kind}`);
  return { contract, kind: 'Cis8', namespace: r.string(), keyType: r.string(), publicKeyHex: r.bytes().toString('hex') };
}

export function decodeEvent(rawHex: string): RegistryEvent {
  const r = new Reader(Buffer.from(rawHex, 'hex'));
  const tag = r.u8();
  if (![0xfe, 0xf0, 0xf1, 0xf2, 0xf4, 0xf5].includes(tag)) return { name: 'Unknown', tag, tokenId: '', rawHex };
  const tokenId = r.tokenId();
  const hash = () => r.take(32).toString('hex');
  const uri = () => r.string();
  let event: RegistryEvent;
  if (tag === 0xfe) {
    const amount = r.u8();
    if (r.u8() !== 0) throw new Error('mint to a contract address');
    event = { name: 'Mint', tag, tokenId, amount, owner: r.account() };
  } else if (tag === 0xf0) {
    event = { name: 'Registered', tag, tokenId, owner: r.account(), agentUri: r.option(uri), metadataHash: r.option(hash), externalReference: r.option(() => externalRef(r)), timestamp: r.timestamp() };
  } else if (tag === 0xf1) {
    event = { name: 'URIUpdated', tag, tokenId, agentUri: r.option(uri), metadataHash: r.option(hash), timestamp: r.timestamp() };
  } else if (tag === 0xf2) {
    event = { name: 'ExternalReferenceSet', tag, tokenId, externalReference: r.option(() => externalRef(r)), timestamp: r.timestamp() };
  } else if (tag === 0xf4) {
    event = { name: 'Revoked', tag, tokenId, by: r.account(), reason: r.option(() => r.string()), timestamp: r.timestamp() };
  } else {
    event = { name: 'AgentWalletSet', tag, tokenId, wallet: r.option(() => r.account()), timestamp: r.timestamp() };
  }
  r.end();
  return event;
}
