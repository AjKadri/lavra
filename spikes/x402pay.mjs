// Check 4: one sponsored x402 `exact` CCD payment, payer -> checker-owner, own in-process facilitator. Testnet only.
import { x402Client } from '@x402/core/client';
import { x402Facilitator } from '@x402/core/facilitator';
import { CONCORDIUM_TESTNET_CAIP2 as network, toConcordiumFacilitatorSigner } from '@x402/concordium';
import { ExactConcordiumScheme as ClientScheme } from '@x402/concordium/exact/client';
import { ExactConcordiumScheme as FacilitatorScheme } from '@x402/concordium/exact/facilitator';
import { env, account, balance, txLink, json } from './lib.mjs';

const payer = account('PAYER'), sponsor = account('SPONSOR'), payee = account('CHECKER_OWNER');
const amount = '1000000'; // 1 testnet CCD
const facilitator = new x402Facilitator().register(network, new FacilitatorScheme({
  signer: toConcordiumFacilitatorSigner(sponsor.address, env.SPONSOR_PRIVATE_KEY, { host: 'grpc.testnet.concordium.com', port: 20000, useTls: true }) }));
const client = new x402Client().register(network, new ClientScheme({ accountAddress: payer.accountAddress, signer: payer.signer }));
// x402 client spend controls reject native CCD unless listed; allow it on testnet only, capped at this price.
client.setSpendControls({ allowedAssets: [{ network, asset: 'CCD', maxAmountPerPayment: amount }] });
const requirements = { scheme: 'exact', network, asset: 'CCD', amount, payTo: payee.address, maxTimeoutSeconds: 300, extra: { feePayer: sponsor.address } };
const balances = async () => ({ payer: await balance(payer.address), sponsor: await balance(sponsor.address), payee: await balance(payee.address) });

console.log('before', await balances());
const payload = await client.createPaymentPayload({ x402Version: 2, resource: { url: 'https://example.invalid/lavra-m0' }, accepts: [requirements] });
const verified = await facilitator.verify(payload, requirements);
console.log('verify', json(verified));
if (!verified.isValid) process.exit(1);
const settled = await facilitator.settle(payload, requirements);
console.log('settle', json(settled));
if (!settled.success) process.exit(1);
console.log(txLink(settled.transaction));
console.log('after', await balances());
