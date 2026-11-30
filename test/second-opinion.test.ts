// The fixture is a real signed verdict from vet402's /judge/sample (testnet).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { type Verdict402, verifyVerdict, vet402Opinion } from '../src/second-opinion.ts';

const sample = JSON.parse(readFileSync(new URL('./fixtures/vet402-sample.json', import.meta.url), 'utf8')).judge as Verdict402;
const seller = sample.badge;
const free = (verdict: string, reason = 'x', N = 3) => (async () => new Response(JSON.stringify({ vet402: { verdict, reason, N } }))) as typeof fetch;
const may = { mayBuy: true };
const delivered = (response: unknown) => async () => ({ outcome: 'delivered' as const, reason: '', requestId: 'r', agentId: '1268', response, txHash: 'ab'.repeat(32) });
const never = async () => { throw new Error('must not buy'); };

test('the real sample verdict verifies, and any change to it does not', () => {
  assert.equal(verifyVerdict(sample, seller), true);
  assert.equal(verifyVerdict({ ...sample, verdict: 'no' }, seller), false);
  assert.equal(verifyVerdict(sample, 'someone-else'), false);
  assert.equal(verifyVerdict({ ...sample, verdict_signature: '00'.repeat(64) }, seller), false);
});

test('a signed go is a credited pass with its transaction', async () => {
  const c = await vet402Opinion({ buy: delivered(sample), fetch: free('go') })(seller, may);
  assert.equal(c.result, 'pass');
  assert.match(c.reason, /vet402 \(agent 1268\): go/);
  assert.match(c.reason, /ccdexplorer\.io\/testnet\/transaction/);
});

test('a worse verdict now overrides the bought one', async () => {
  assert.equal((await vet402Opinion({ buy: delivered(sample), fetch: free('no') })(seller, may)).result, 'fail');
});

test('no records: a finding, and nothing is bought', async () => {
  const c = await vet402Opinion({ buy: never, fetch: free('unproven', 'unknown_agent', 0) })(seller, may);
  assert.equal(c.result, 'warning');
  assert.match(c.reason, /no delivery history at vet402/);
});

test('records, but the caller may not spend or there is no key: the free verdict, nothing bought', async () => {
  for (const [buy, mayBuy] of [[never, false], [undefined, true]] as const) {
    const c = await vet402Opinion({ buy, fetch: free('no') })(seller, { mayBuy });
    assert.equal(c.result, 'fail');
    assert.match(c.reason, /free check: no .*no paid verdict bought/);
  }
});

test('vet402 down, a forged verdict or an unconfirmed payment are unknown, never pass', async () => {
  const down = (async () => { throw new Error('ECONNREFUSED'); }) as typeof fetch;
  assert.equal((await vet402Opinion({ buy: never, fetch: down })(seller, may)).result, 'unknown');
  assert.equal((await vet402Opinion({ buy: delivered({ ...sample, verdict: 'hold' }), fetch: free('go') })(seller, may)).result, 'unknown');
  const unsure = async () => ({ outcome: 'unknown' as const, reason: 'do not pay again', requestId: 'r', agentId: '1268' });
  assert.equal((await vet402Opinion({ buy: unsure, fetch: free('go') })(seller, may)).result, 'unknown');
});
