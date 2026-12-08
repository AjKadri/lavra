/**
 * The paid product: a verdict signed by the checker's Concordium account (the account that owns the Lavra agent).
 * Anyone can verify it against that account's keys on chain with verifyMessageSignature from @concordium/web-sdk.
 */
import { createHash } from 'node:crypto';
import { AccountAddress, type AccountSigner, signMessage } from '@concordium/web-sdk';
import type { Report } from './types.ts';

/** JSON with sorted keys and no spaces: the exact bytes whose SHA-256 is signed. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  return `{${Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canonicalJson(x)}`).join(',')}}`;
}

export interface SignedVerdict {
  report: Report;
  signature: { scheme: 'concordium-signMessage/v1'; account: string; message: string; signature: unknown; verify: string };
}

export async function signReport(report: Report, account: string, signer: AccountSigner): Promise<SignedVerdict> {
  const message = `lavra-verdict:v1:${createHash('sha256').update(canonicalJson(report)).digest('hex')}`;
  const signature = await signMessage(AccountAddress.fromBase58(account), message, signer);
  return {
    report,
    signature: {
      scheme: 'concordium-signMessage/v1', account, message, signature,
      verify: 'message = "lavra-verdict:v1:" + sha256(canonical JSON of report, keys sorted, no spaces); check with verifyMessageSignature (@concordium/web-sdk) against the account\'s on-chain keys',
    },
  };
}
