/**
 * vet402 (testnet agent 1268) as a second opinion, credited. It judges sellers from delivery records.
 * Its free check says whether it has any on a seller. Only then is a signed verdict bought over x402,
 * from the checker's own account, and only for a caller allowed to make the checker spend.
 */
import { createHash, createPublicKey, verify } from 'node:crypto';
import type { PayDeps, Result } from '../hermes-pay/src/pay.ts';
import { explorer } from './config.ts';
import type { Check } from './types.ts';

export const VET402 = {
  agentId: '1268',
  base: 'https://vet402-concordium.fly.dev',
  payTo: '3ZXiUAM8TYs1c9RfocVN6fude9vUnETLVGg3Tdk5vgSQhFi63D',
  judgeKey: '820c8bba6eed59ce8ab85b3e8ee01d8112eb2f72d18d6cc944a320afe10730bb', // pinned, from its agent card
  maxPriceCcd: '0.01',
};

export interface Verdict402 { badge: string; verdict: string; reason: string; payTo: string; ccdPayTo: string; P: string; F: string; as_of: string; rows_root: string; verdict_sha256: string; verdict_signature: string }

/** The verdict must be about the seller we asked about and signed by the pinned judge key. */
export function verifyVerdict(v: Verdict402, seller: string, judgeKey = VET402.judgeKey): boolean {
  try {
    if (v.badge !== seller) return false;
    const { verdict, reason, payTo, ccdPayTo, P, F, as_of, rows_root } = v;
    const sha = createHash('sha256').update(JSON.stringify({ verdict, reason, payTo, ccdPayTo, P, F, as_of, rows_root })).digest('hex');
    if (sha !== v.verdict_sha256) return false;
    const key = createPublicKey({ key: Buffer.from(`302a300506032b6570032100${judgeKey}`, 'hex'), format: 'der', type: 'spki' });
    return verify(null, Buffer.from(`vet402-verdict:v1:${sha}`), key, Buffer.from(v.verdict_signature, 'hex'));
  } catch { return false; }
}

const RESULT: Record<string, Check['result']> = { go: 'pass', hold: 'warning', no: 'fail', unproven: 'warning' };

export interface SecondOpinionDeps {
  /** Pays vet402 with the checker's own account. Absent where the checker holds no key. */
  buy?: (seller: string) => Promise<Result>;
  fetch?: typeof fetch;
}

export type SecondOpinion = (seller: string, options: { mayBuy: boolean }) => Promise<Check>;

export function vet402Opinion({ buy, fetch: http = fetch }: SecondOpinionDeps): SecondOpinion {
  return async (seller, { mayBuy }) => {
    const id = 'second_opinion';
    const who = `vet402 (agent ${VET402.agentId})`;
    const free = `${VET402.base}/check?agent=${seller}`;
    try {
      const res = await http(free, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const now = ((await res.json()) as any)?.vet402;
      if (!now?.verdict) throw new Error('no verdict in the reply');
      if (now.reason === 'unknown_agent' || (now.verdict === 'unproven' && !Number(now.N))) {
        return { id, result: 'warning', reason: `no delivery history at vet402: ${who} has no records on ${seller} (free check), so no paid verdict was bought`, evidence: free };
      }
      if (!buy || !mayBuy) {
        return { id, result: RESULT[now.verdict] ?? 'unknown', evidence: free, reason: `${who} free check: ${now.verdict} (${now.reason}); unsigned, no paid verdict bought` };
      }
      const bought = await buy(seller);
      const v = bought.response as Verdict402 | undefined;
      if (!v || (bought.outcome !== 'delivered' && bought.outcome !== 'replayed')) {
        return { id, result: 'unknown', reason: `second opinion not obtained from ${who}: ${bought.outcome}: ${bought.reason}`, evidence: bought.explorer ?? free };
      }
      if (!verifyVerdict(v, seller)) return { id, result: 'unknown', reason: `${who} answered, but the verdict or its signature does not check out`, evidence: bought.explorer ?? free };
      // A verdict bought earlier today must not hide a worse one now.
      const worst = [v.verdict, now.verdict].sort((a, b) => rank(b) - rank(a))[0];
      return {
        id, result: RESULT[worst] ?? 'unknown', evidence: bought.explorer ?? free,
        reason: `second opinion by ${who}: ${v.verdict} (${v.reason}), signed, as of ${v.as_of}; paid ${VET402.maxPriceCcd} CCD${bought.txHash ? ` in ${explorer.tx(bought.txHash)}` : ''}${now.verdict !== v.verdict ? `; its free check now says ${now.verdict}` : ''}`,
      };
    } catch (e) {
      return { id, result: 'unknown', reason: `second opinion unavailable: ${who}: ${(e as Error).message}`, evidence: free };
    }
  };
}
const rank = (v: string) => ({ go: 0, unproven: 1, hold: 2, no: 3 })[v] ?? 4;
