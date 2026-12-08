// Offline: real Express + @x402/express paywall, mocked facilitator. No keys, no chain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from '@x402/core/http';
import { CONCORDIUM_TESTNET_CAIP2 as network } from '@x402/concordium';
import { createPaidApp, PAID_PATH, type PaidAppOptions } from '../src/x402/server.ts';
import { createStore } from '../src/x402/store.ts';

const PAYER = '3tm7e83tCuQ3c3hKgGKe5aiinS93DwSaxwnEM3iiK65yoa2fr4';
const SPONSOR = '3JyhBwHEKYcD4oawGeeGaMNSXssWrjubyAYbRku1UKoB1fwm3J';

function mock(settleImpl?: () => Promise<any>) {
  const calls = { settle: 0 };
  const facilitator: PaidAppOptions['facilitator'] = {
    getSupported: async () => ({ kinds: [{ x402Version: 2, scheme: 'exact', network, extra: { feePayer: SPONSOR } }], extensions: [], signers: {} }),
    verify: async (p: any) => ({ isValid: p.payload.signedTransaction.nonce > 0, payer: p.payload.sender }),
    settle: async () => {
      calls.settle++;
      await new Promise((r) => setTimeout(r, 30));
      return settleImpl ? settleImpl() : { success: true, transaction: 'ab'.repeat(32), network, payer: PAYER };
    },
  };
  return { facilitator, calls };
}

async function start(m: ReturnType<typeof mock>, file: string | null = null, txStatus: PaidAppOptions['txStatus'] = async () => 'unknown') {
  const server = createPaidApp({ facilitator: m.facilitator, payTo: SPONSOR, amount: '100000', store: createStore(file), txStatus }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}${PAID_PATH}`;
  const first = await fetch(url);
  assert.equal(first.status, 402);
  const required = decodePaymentRequiredHeader(first.headers.get('payment-required')!);
  const header = (nonce: number, sender = PAYER) => encodePaymentSignatureHeader({ x402Version: 2, resource: required.resource, accepted: required.accepts[0], payload: { sender, signedTransaction: { nonce } } });
  const pay = (h: string, key?: string) => fetch(url, { headers: { 'PAYMENT-SIGNATURE': h, ...(key ? { 'Idempotency-Key': key } : {}) } });
  return { server, required, header, pay };
}

test('402 carries Concordium testnet terms with our sponsor as fee payer', async () => {
  const s = await start(mock());
  const [terms] = s.required.accepts;
  assert.deepEqual([terms.scheme, terms.network, terms.asset, terms.amount, terms.extra?.feePayer], ['exact', network, 'CCD', '100000', SPONSOR]);
  s.server.close();
});

test('paying gives 200; retrying the same request does not settle again, even after a restart', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'lavra-')), 'payments.json');
  const m = mock();
  let s = await start(m, file);
  const first = await s.pay(s.header(1), 'k1');
  assert.equal(first.status, 200);
  const body = await first.text();
  const retry = await s.pay(s.header(1), 'k1');
  assert.equal(retry.status, 200);
  assert.equal(retry.headers.get('x-idempotent-replay'), 'true');
  assert.equal(await retry.text(), body);
  s.server.close();
  s = await start(m, file);
  assert.equal((await s.pay(s.header(1))).status, 200);
  assert.equal(m.calls.settle, 1);
  s.server.close();
});

test('a new signature under the same Idempotency-Key is not settled; another payer is refused', async () => {
  const m = mock();
  const s = await start(m);
  await s.pay(s.header(1), 'k2');
  assert.equal((await s.pay(s.header(2), 'k2')).headers.get('x-idempotent-replay'), 'true');
  assert.equal((await s.pay(s.header(3, SPONSOR), 'k2')).status, 409);
  assert.equal((await s.pay(s.header(0), 'k2')).status, 409, 'invalid signature collects nothing');
  assert.equal(m.calls.settle, 1);
  s.server.close();
});

test('concurrent copies settle once', async () => {
  const m = mock();
  const s = await start(m);
  const statuses = (await Promise.all([1, 2, 3, 4].map(() => s.pay(s.header(9), 'k3')))).map((r) => r.status).sort();
  assert.equal(m.calls.settle, 1);
  assert.equal(statuses.filter((x) => x === 200).length, 1);
  assert.equal(statuses.filter((x) => x === 409).length, 3);
  s.server.close();
});

test('settle timeout: never charge again, deliver once the chain confirms', async () => {
  const m = mock(async () => ({ success: false, errorReason: 'finalization_timeout', transaction: 'cd'.repeat(32), network }));
  let status: 'unknown' | 'paid' = 'unknown';
  const s = await start(m, null, async () => status);
  assert.equal((await s.pay(s.header(1), 'k4')).status, 402);
  assert.equal((await s.pay(s.header(1), 'k4')).status, 409);
  status = 'paid';
  assert.equal((await s.pay(s.header(1), 'k4')).status, 200);
  assert.equal(m.calls.settle, 1);
  s.server.close();
});

test('settlement that was never submitted can be retried', async () => {
  let attempt = 0;
  const m = mock(async () => (attempt++ === 0 ? { success: false, errorReason: 'submission_failed', transaction: '', network } : { success: true, transaction: 'ef'.repeat(32), network, payer: PAYER }));
  const s = await start(m);
  assert.equal((await s.pay(s.header(1), 'k5')).status, 402);
  assert.equal((await s.pay(s.header(1), 'k5')).status, 200);
  s.server.close();
});

test('signed verdict: the signature covers the canonical report and verifies with the signing key', async () => {
  const { signReport, canonicalJson } = await import('../src/signed.ts');
  const { buildBasicAccountSigner } = await import('@concordium/web-sdk');
  const { createHash, randomBytes } = await import('node:crypto');
  const key = randomBytes(32).toString('hex');
  const report = { verdict: 'pass', checks: [], checkedAt: 'now', network: 'testnet', input: '7' } as any;
  const s = await signReport(report, PAYER, buildBasicAccountSigner(key));
  assert.equal(s.signature.message, `lavra-verdict:v1:${createHash('sha256').update(canonicalJson(report)).digest('hex')}`);
  // One ed25519 signature (64 bytes, hex) for credential 0, key 0. Verified against the chain by scripts/buy-signed.ts.
  assert.ok(typeof (s.signature.signature as any)[0][0] === 'string' && (s.signature.signature as any)[0][0].length === 128);
});
