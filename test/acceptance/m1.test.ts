// M1 acceptance against REAL testnet data. These agents belong to strangers and can change;
// a failure here may mean the world moved, so read the printed reasons.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { execFileSync, spawnSync } from 'node:child_process';
import { checkAgent, liveDeps } from '../../src/check.ts';
import { createMcp } from '../../src/mcp.ts';
import { createCardFetcher } from '../../src/card.ts';
import { createApp } from '../../src/server.ts';
import type { Report } from '../../src/types.ts';

const deps = liveDeps();
const run = (ref: string) => checkAgent(ref, deps);
const results = (r: Report) => Object.fromEntries(r.checks.map((c) => [c.id, c.result]));
const reason = (r: Report, id: string) => r.checks.find((c) => c.id === id)?.reason ?? '';
const show = (r: Report) => console.log(`    ${r.input} -> ${r.verdict}\n${r.checks.map((c) => `      ${c.result.padEnd(12)} ${c.id}: ${c.reason}`).join('\n')}`);
async function expect(ref: string, verdict: string, checks: Record<string, string>) {
  const r = await run(ref); show(r);
  assert.equal(r.verdict, verdict);
  for (const [id, result] of Object.entries(checks)) assert.equal(results(r)[id], result, `${id}: ${reason(r, id)}`);
  assert.equal(r.network, 'testnet');
  return r;
}
const ALL_PASS = { verified_owner: 'pass', active: 'pass', card_integrity: 'pass' };

test('pass: 1560', async () => { await expect('1560', 'pass', ALL_PASS); });
test('pass: 1566', async () => { await expect('1566', 'pass', ALL_PASS); });
// 1557 was the M1 mismatch case; its owner re-anchored the card on 30 Nov 2026 (tx 3e6f3254…), so it passes now.
test('fail, card mismatch: 1486', async () => assert.match(reason(await expect('1486', 'fail', { card_integrity: 'fail', active: 'pass' }), 'card_integrity'), /mismatch/));
test('fail, card 404: 1552', async () => assert.match(reason(await expect('1552', 'fail', { card_integrity: 'fail' }), 'card_integrity'), /404/));
test('fail, revoked: 1548', async () => { await expect('1548', 'fail', { active: 'fail' }); });
test('fail, no badge: 1561', async () => assert.match(reason(await expect('1561', 'fail', { verified_owner: 'fail', card_integrity: 'pass' }), 'verified_owner'), /no Concordium badge/));
test('distinct "no hash anchored": 1545', async () => { await expect('1545', 'fail', { card_integrity: 'not_anchored', verified_owner: 'fail', active: 'pass' }); });
test('nonexistent token id: 9999999', async () => assert.match(reason(await expect('9999999', 'fail', { agent_exists: 'fail' }), 'agent_exists'), /no agent/));
test('copied badge: 1454 serves the badge of 1224', async () => {
  const r = await expect('1454', 'fail', { verified_owner: 'fail', active: 'pass', card_integrity: 'pass' });
  assert.match(reason(r, 'verified_owner'), /does not match/);
});

test('EVM key resolves to agent 1566 and reports the namespace match level', async () => {
  const r = await run('0xc432253393c5DD8DE7912B91a91F1538b0b2a86a'); show(r);
  console.log(`      matchLevel=${r.crossChain?.matchLevel} bindings=${r.crossChain?.bindings.map((b) => b.namespace).join(',')}`);
  assert.equal(r.agent?.tokenId, '1566');
  assert.equal(r.crossChain?.matchLevel, 'full');
  assert.equal(results(r).cis8_binding, 'pass');
  // This throwaway key holds no Base agent, so it must NOT pass.
  assert.equal(results(r).base_agent_ownership, 'unknown');
  assert.equal(r.verdict, 'unknown');
});
test('EVM key claimed as a real Base agent it does not own -> fail', async () => {
  const r = await checkAgent('0xc432253393c5DD8DE7912B91a91F1538b0b2a86a', deps, { baseAgentId: '10961' }); show(r);
  assert.equal(results(r).base_agent_ownership, 'fail');
  assert.equal(r.verdict, 'fail');
});

test('other input forms: token address, CAIP-19, did:ccd account', async () => {
  for (const ref of ['JyP9UTG8HBSkuwSCgsUGy', 'ccd:4221332d34e1694168c2a0c0b3fd0f27/cis-2:JyP9UTG8HBSkuwSCgsUGy']) await expect(ref, 'pass', ALL_PASS);
  const r = await run('did:ccd:testnet:acc:36kPRW68sAnUx9HV949dTWNydj3dZSnMeE3aFZgFw54LQGGRUh'); show(r);
  assert.ok(r.agent?.tokenId === '1566' || /owns \d+ agents/.test(r.checks[0].reason));
});

test('dependency outage -> unknown, never pass (real pipeline, broken endpoints)', async () => {
  const dead = 'http://127.0.0.1:9/';
  const cases: [string, Parameters<typeof checkAgent>[1]][] = [
    ['MCP down', { ...liveDeps(), mcp: createMcp({ url: dead, timeoutMs: 3000 }) }],
    ['card fetch timing out', { ...liveDeps(), fetchCard: createCardFetcher({ timeoutMs: 1 }) }],
  ];
  for (const [name, broken] of cases) {
    const r = await checkAgent('1560', broken); console.log(`    [${name}]`); show(r);
    assert.equal(r.verdict, 'unknown', name);
  }
});

test('REST: /health, /check/:agentRef and bad input', async () => {
  const server = createApp(deps).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    assert.deepEqual(await (await fetch(`${base}/health`)).json(), { ok: true, network: 'testnet' });
    const ok = await fetch(`${base}/check/1566`);
    assert.equal(ok.status, 200);
    assert.equal(((await ok.json()) as Report).verdict, 'pass');
    assert.equal((await fetch(`${base}/check/not-an-agent!`)).status, 400);
  } finally { server.close(); }
});

test('CLI: lavra check, with exit codes', () => {
  const bin = new URL('../../bin/lavra.js', import.meta.url).pathname;
  assert.match(execFileSync(bin, ['check', '1560'], { encoding: 'utf8' }), /^PASS {2}1560/);
  assert.equal(spawnSync(bin, ['check', '1486']).status, 1);
  assert.equal(spawnSync(bin, ['check', 'nonsense!']).status, 64);
});
