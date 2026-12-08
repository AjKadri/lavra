/** Wiring for the vet402 second opinion. */
import { capsFromEnv, ccdToMicro } from '../hermes-pay/src/config.ts';
import { liveChain } from '../hermes-pay/src/chain.ts';
import { openLedger } from '../hermes-pay/src/ledger.ts';
import { pay } from '../hermes-pay/src/pay.ts';
import { signer } from '../hermes-pay/src/sign.ts';
import { checkAgent, liveDeps } from './check.ts';
import { type SecondOpinion, VET402, vet402Opinion } from './second-opinion.ts';

export interface SecondOpinionConfig { address?: string; key?: string; ledgerDir: string; dailyCcd?: string }

/** The free check is always available. Buying needs the checker's key, read from its secret file by the caller. */
export function liveSecondOpinion({ address, key, ledgerDir, dailyCcd = process.env.LAVRA_SECOND_OPINION_DAILY_CCD || '0.1' }: SecondOpinionConfig): SecondOpinion {
  if (!address || !key) return vet402Opinion({});
  const ledger = openLedger(ledgerDir);
  const deps = {
    payer: address, sign: signer(address, key), chain: liveChain(), ledger,
    caps: capsFromEnv({ PAY_CAP_PER_PAYMENT_CCD: VET402.maxPriceCcd, PAY_CAP_DAILY_CCD: dailyCcd }),
    // Lavra checks vet402 itself before paying it. No second opinion on the second opinion.
    check: (agentId: string, payTo?: string) => checkAgent(agentId, liveDeps({ fresh: true }), { payTo }),
  };
  return vet402Opinion({
    // One purchase per seller per UTC day: the same request id replays the receipt instead of paying again.
    buy: (seller) => pay({
      requestId: `vet402-${seller}-${new Date().toISOString().slice(0, 10)}`, agentId: VET402.agentId,
      url: `${VET402.base}/judge?badge=${seller}`, sponsored: false, sellerMax: ccdToMicro(VET402.maxPriceCcd), payouts: [VET402.payTo],
    }, deps),
  });
}
