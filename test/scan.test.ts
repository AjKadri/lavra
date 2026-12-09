// Scanner: bounded concurrency, stored results, readable reasons, observed changes between two scans.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import type { Deps } from '../src/check.ts';
import { reasonsOf, runScan, scanHistory, scanSummary } from '../src/scan.ts';
import type { Report } from '../src/types.ts';

const report = (id: string, verdict: Report['verdict'], card: string | null, status = 'Active', extra: Report['checks'] = []): Report => ({
  verdict, input: id, network: 'testnet', checkedAt: new Date().toISOString(),
  agent: { tokenId: id, tokenAddress: 'x', owner: 'o', wallet: null, cardSha256: card },
  checks: [{ id: 'active', result: status === 'Active' ? 'pass' : 'fail', reason: `on-chain status is ${status}`, evidence: null }, ...extra],
});

test('one pass, never more than 4 checks at once, every agent stored', async () => {
  const db = new DatabaseSync(':memory:');
  let now = 0, peak = 0;
  const check = async (id: string) => { now++; peak = Math.max(peak, now); await new Promise((r) => setTimeout(r, 5)); now--; return report(id, 'pass', 'aa'); };
  await runScan(db, {} as Deps, { list: async () => Array.from({ length: 30 }, (_, i) => String(i)), check, log: () => {}, spacingMs: 0, retryWaitsMs: [] });
  assert.equal(peak, 4);
  assert.equal(scanSummary(db).scan?.total, 30);
  assert.deepEqual(scanSummary(db).verdicts, { pass: 30 });
});

test('a check that throws is stored as unknown, and the scan still finishes', async () => {
  const db = new DatabaseSync(':memory:');
  const ids = Array.from({ length: 10 }, (_, i) => String(i));
  await runScan(db, {} as Deps, { list: async () => ids, check: async (id) => { if (id === '2') throw new Error('MCP down'); return report(id, 'pass', 'aa'); }, log: () => {}, spacingMs: 0, retryWaitsMs: [] });
  assert.deepEqual(scanSummary(db).verdicts, { pass: 9, unknown: 1 });
});

test('observed changes: card hash or status changed between two scans; unreadable cards are not changes', async () => {
  const db = new DatabaseSync(':memory:');
  const first: Record<string, Report> = { '1': report('1', 'pass', 'aa'), '2': report('2', 'pass', 'bb'), '3': report('3', 'pass', 'cc'), '4': report('4', 'pass', 'dd') };
  const second: Record<string, Report> = {
    '1': report('1', 'pass', 'aa'),                       // same
    '2': report('2', 'fail', 'b2'),                       // card edited
    '3': report('3', 'fail', 'cc', 'Revoked'),            // revoked
    '4': report('4', 'unknown', null),                    // card unreachable this time: not a change
    '5': report('5', 'pass', 'ee'),                       // new
  };
  await runScan(db, {} as Deps, { list: async () => Object.keys(first), check: async (id) => first[id], log: () => {}, spacingMs: 0, retryWaitsMs: [] });
  await runScan(db, {} as Deps, { list: async () => Object.keys(second), check: async (id) => second[id], log: () => {}, spacingMs: 0, retryWaitsMs: [] });
  const changes = scanSummary(db).changes.map((c) => `${c.tokenId}: ${c.what.join(', ')}`);
  assert.deepEqual(changes, ['2: card changed', '3: status Active -> Revoked', '5: newly registered']);
  assert.equal(scanHistory(db, '2').length, 2);
});

test('reasons are short labels, one per problem', () => {
  assert.deepEqual(reasonsOf([
    { id: 'card_integrity', result: 'fail', reason: 'card mismatch: served SHA-256 a does not equal on-chain b', evidence: null },
    { id: 'verified_owner', result: 'fail', reason: 'badge invalid: badge short form does not match the on-chain token address (found X)', evidence: null },
    { id: 'active', result: 'fail', reason: 'on-chain status is Revoked', evidence: null },
    { id: 'card_integrity', result: 'not_anchored', reason: 'no hash anchored', evidence: null },
  ]), ['card changed since anchoring (hash mismatch)', 'badge names a different token address', 'revoked', 'no card hash anchored on chain']);
});

test('a payment check that was not applicable is not a reason', () => {
  assert.deepEqual(reasonsOf([{ id: 'payment_destination', result: 'not_applicable', reason: 'no payTo given; pass ?payTo=<account> to compare it with the registered wallet', evidence: null }]), []);
});

test('an agent that is unknown because a dependency failed is asked again', async () => {
  const db = new DatabaseSync(':memory:');
  let calls = 0;
  const flaky = async (id: string) => (++calls < 3
    ? { ...report(id, 'unknown', null), checks: [{ id: 'resolution' as const, result: 'unknown' as const, reason: 'registry MCP unavailable: chain RPC failed', evidence: null }] }
    : report(id, 'pass', 'aa'));
  await runScan(db, {} as Deps, { list: async () => ['1'], check: flaky, log: () => {}, spacingMs: 0, retryWaitsMs: [1, 1, 1] });
  assert.equal(calls, 3);
  assert.deepEqual(scanSummary(db).verdicts, { pass: 1 });
});

test('a scan that is mostly unknown is not reported and does not count as done', async () => {
  const { lastUsableScanAt } = await import('../src/scan.ts');
  const db = new DatabaseSync(':memory:');
  const down = async (id: string) => ({ ...report(id, 'unknown', null), checks: [{ id: 'resolution' as const, result: 'unknown' as const, reason: 'x', evidence: null }] });
  await runScan(db, {} as Deps, { list: async () => ['1', '2', '3'], check: down, log: () => {}, spacingMs: 0, retryWaitsMs: [] });
  assert.equal(scanSummary(db).scan, null);
  assert.equal(lastUsableScanAt(db), null);
  await runScan(db, {} as Deps, { list: async () => ['1', '2', '3'], check: async (id) => report(id, 'pass', 'aa'), log: () => {}, spacingMs: 0, retryWaitsMs: [] });
  assert.equal(scanSummary(db).scan?.id, 2);
});

test('breakdown counts each failing agent once, by its most basic problem, and sums to the failures', async () => {
  const db = new DatabaseSync(':memory:');
  const f = (id: string, checks: Report['checks']) => ({ ...report(id, 'fail', 'aa'), checks });
  const reps: Record<string, Report> = {
    '1': f('1', [{ id: 'active', result: 'fail', reason: 'on-chain status is Revoked', evidence: null }, { id: 'card_integrity', result: 'fail', reason: 'card mismatch: x', evidence: null }]),
    '2': f('2', [{ id: 'verified_owner', result: 'fail', reason: 'badge invalid: badge is missing required field `tokenAddress`', evidence: null }]),
    '3': f('3', [{ id: 'card_integrity', result: 'fail', reason: 'card mismatch: x', evidence: null }]),
  };
  for (let i = 4; i < 10; i++) reps[String(i)] = report(String(i), 'pass', 'aa');
  await runScan(db, {} as Deps, { list: async () => Object.keys(reps), check: async (id) => reps[id], log: () => {}, spacingMs: 0, retryWaitsMs: [] });
  const s = scanSummary(db);
  assert.deepEqual(Object.fromEntries(s.breakdown.map((b) => [b.reason, b.agents])), { revoked: 1, 'legacy or incomplete badge': 1, 'card changed since anchoring (hash mismatch)': 1 });
  assert.equal(s.breakdown.reduce((n, b) => n + b.agents, 0), s.verdicts.fail);
});

test('a badge missing required fields is legacy/incomplete even though its address also does not match', () => {
  assert.deepEqual(reasonsOf([{ id: 'verified_owner', result: 'fail', reason: 'badge invalid: badge is missing required field `tokenAddress`; badge short form does not match the on-chain token address', evidence: null }]), ['legacy or incomplete badge']);
});

test('a legacy badge with this agent\'s own address in the short form is legacy, not a different address', () => {
  const ev = 'https://agent-registry-mcp.concordium.com/v1/check-badge/JyP9VYia1Z63sSTAwh11n?network=testnet';
  const own = 'badge invalid: badge short form does not match the on-chain token address; CAIP-19 token address does not match (found JyP9VYia1Z63sSTAwh11n)';
  assert.deepEqual(reasonsOf([{ id: 'verified_owner', result: 'fail', reason: own, evidence: ev }]), ['legacy or incomplete badge']);
  const other = 'badge invalid: badge short form does not match the on-chain token address (found JyP9XfKVsCUMaaEsDtyoS); CAIP-19 token address does not match (found ccd:4221332d34e1694168c2a0c0b3fd0f27/cis-2:JyP9XfKVsCUMaaEsDtyoS)';
  assert.deepEqual(reasonsOf([{ id: 'verified_owner', result: 'fail', reason: other, evidence: 'https://agent-registry-mcp.concordium.com/v1/check-badge/JyP9XAsE2iPKCcrZJf9se?network=testnet' }]), ['badge names a different token address']);
  assert.deepEqual(reasonsOf([{ id: 'verified_owner', result: 'fail', reason: own, evidence: null }]), ['badge names a different token address']);
});
