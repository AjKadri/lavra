// Run:  node --env-file=.env src/x402/run.ts     (testnet; signs one real payment of 0.1 CCD)
// Starts the paid server, pays it over HTTP, retries the same request, and proves there was one charge.
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { AccountAddress, buildBasicAccountSigner, TransactionHash } from '@concordium/web-sdk';
import { ConcordiumGRPCNodeClient, credentials } from '@concordium/web-sdk/nodejs';
import { decodePaymentResponseHeader } from '@x402/core/http';
import { x402Facilitator } from '@x402/core/facilitator';
import { CONCORDIUM_TESTNET_CAIP2 as network, toConcordiumFacilitatorSigner } from '@x402/concordium';
import { ExactConcordiumScheme } from '@x402/concordium/exact/facilitator';
import { explorer, GRPC } from '../config.ts';
import { preparePayment, sendPayment } from './client.ts';
import { createPaidApp, PAID_PATH } from './server.ts';
import { createStore } from './store.ts';

const need = (name: string) => process.env[name] ?? (() => { throw new Error(`${name} is not set; run with --env-file=.env`); })();
const amount = '100000'; // 0.1 testnet CCD
const payer = need('PAYER_ADDRESS'), sponsor = need('SPONSOR_ADDRESS'), payTo = need('CHECKER_OWNER_ADDRESS');
const chain = new ConcordiumGRPCNodeClient(GRPC.host, GRPC.port, credentials.createSsl());
const balance = async (a: string) => Number((await chain.getAccountInfo(AccountAddress.fromBase58(a))).accountAmount.microCcdAmount) / 1e6;
const balances = async () => ({ payer: await balance(payer), sponsor: await balance(sponsor), payTo: await balance(payTo) });

const facilitator = new x402Facilitator().register(network, new ExactConcordiumScheme({
  signer: toConcordiumFacilitatorSigner(sponsor, need('SPONSOR_PRIVATE_KEY'), { host: GRPC.host, port: GRPC.port, useTls: true }),
}));
const app = createPaidApp({
  facilitator: { verify: (p, r) => facilitator.verify(p, r), settle: (p, r) => facilitator.settle(p, r), getSupported: async () => facilitator.getSupported() as any },
  payTo, amount, store: createStore('data/payments.json'),
  txStatus: async (hash) => {
    try {
      const s: any = await chain.getBlockItemStatus(TransactionHash.fromHexString(hash));
      if (s.status !== 'finalized') return 'unknown';
      return s.outcome.summary.transactionType === 'failed' ? 'failed' : 'paid';
    } catch { return 'unknown'; }
  },
});
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}${PAID_PATH}`;

const lines: string[] = [];
const log = (s: string) => { console.log(s); lines.push(s); };
async function show(label: string, res: Response, key: string) {
  const pr = res.headers.get('payment-response');
  log(`\n## ${label}\n> GET ${PAID_PATH}\n> PAYMENT-SIGNATURE: <signed payment>\n> Idempotency-Key: ${key}\n< HTTP ${res.status}${res.headers.get('x-idempotent-replay') ? '\n< x-idempotent-replay: true' : ''}`);
  if (pr) log(`< PAYMENT-RESPONSE (decoded): ${JSON.stringify(decodePaymentResponseHeader(pr))}`);
  log(`< ${await res.text()}`);
  return pr ? decodePaymentResponseHeader(pr) : null;
}

try {
  const before = await balances();
  log(`balances before (CCD): ${JSON.stringify(before)}`);
  const signerFor = () => ({ accountAddress: AccountAddress.fromBase58(payer), signer: buildBasicAccountSigner(need('PAYER_PRIVATE_KEY')) });
  const payment = await preparePayment(url, signerFor(), amount);
  log(`\n## 1. unpaid request\n> GET ${PAID_PATH}\n< HTTP ${payment.status}\n< PAYMENT-REQUIRED (decoded): ${JSON.stringify(payment.required)}`);
  const key = randomUUID();
  const settled = await show('2. paid request', await sendPayment(url, payment.signature, key), key);
  if (!settled?.success) throw new Error('payment did not settle; do NOT re-run, send me this output');
  await show('3. retry of the identical request', await sendPayment(url, payment.signature, key), key);
  const again = await preparePayment(url, signerFor(), amount);
  await show('4. retry with a freshly signed payment under the same Idempotency-Key', await sendPayment(url, again.signature, key), key);

  const status: any = await chain.getBlockItemStatus(TransactionHash.fromHexString(settled.transaction));
  const sponsorInfo = status.outcome.summary.sponsor;
  const after = await balances();
  log(`\nbalances after (CCD): ${JSON.stringify(after)}`);
  log(`payer paid ${(before.payer - after.payer).toFixed(6)} CCD in total (one payment is 0.100000)`);
  log(`fee paid by sponsor: ${Number(sponsorInfo?.cost?.microCcdAmount ?? sponsorInfo?.cost) / 1e6} CCD`);
  log(`transaction: ${explorer.tx(settled.transaction)}`);
} finally {
  server.close();
  mkdirSync('notes', { recursive: true });
  writeFileSync('notes/x402-http-transcript.txt', `${lines.join('\n')}\n`);
}
