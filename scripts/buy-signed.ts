// Pays once for a signed Lavra verdict over x402 (testnet) and verifies the signature against the chain.
//   node --env-file=.env scripts/buy-signed.ts https://lavra.ajkadri.dev 1566
// Uses PAYER_ADDRESS / PAYER_PRIVATE_KEY. Writes notes/signed-verdict.json.
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { AccountAddress, buildBasicAccountSigner, verifyMessageSignature } from '@concordium/web-sdk';
import { ConcordiumGRPCNodeClient, credentials } from '@concordium/web-sdk/nodejs';
import { decodePaymentResponseHeader } from '@x402/core/http';
import { explorer, GRPC } from '../src/config.ts';
import { canonicalJson } from '../src/signed.ts';
import { createHash } from 'node:crypto';
import { preparePayment, sendPayment } from '../src/x402/client.ts';

const [base, agent] = process.argv.slice(2);
if (!base || !agent) throw new Error('usage: buy-signed.ts <checker base URL> <agent>');
const need = (n: string) => process.env[n] ?? (() => { throw new Error(`${n} is not set; run with --env-file=.env`); })();
const url = `${base.replace(/\/$/, '')}/check/${encodeURIComponent(agent)}/signed`;
const payer = { accountAddress: AccountAddress.fromBase58(need('PAYER_ADDRESS')), signer: buildBasicAccountSigner(need('PAYER_PRIVATE_KEY')) };

const payment = await preparePayment(url, payer, '10000'); // refuses anything above 0.01 CCD
console.log('402 terms:', JSON.stringify(payment.required.accepts[0]));
const key = randomUUID();
const res = await sendPayment(url, payment.signature, key);
const proof = res.headers.get('payment-response');
const body: any = await res.json();
console.log('HTTP', res.status);
if (res.status !== 200) { console.log(JSON.stringify(body)); throw new Error('not paid or not delivered; do NOT re-run, send me this output'); }
const tx = proof ? decodePaymentResponseHeader(proof).transaction : null;

const expected = `lavra-verdict:v1:${createHash('sha256').update(canonicalJson(body.report)).digest('hex')}`;
const chain = new ConcordiumGRPCNodeClient(GRPC.host, GRPC.port, credentials.createSsl());
const info = await chain.getAccountInfo(AccountAddress.fromBase58(body.signature.account));
const valid = body.signature.message === expected && await verifyMessageSignature(expected, body.signature.signature, info);
console.log('verdict:', body.report.verdict, '| signed by', body.signature.account, '| signature valid against the chain:', valid);
if (tx) console.log('payment:', explorer.tx(tx));
writeFileSync('notes/signed-verdict.json', JSON.stringify({ url, payment: tx && explorer.tx(tx), signatureValid: valid, ...body }, null, 2));
process.exit(valid ? 0 : 1);
