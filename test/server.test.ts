// Public hosting: who is limited, who is exempt, and who may make the checker spend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Deps } from '../src/check.ts';
import { callerOf, dockerGateway, trustedPeers } from '../src/client-ip.ts';
import { openHistory } from '../src/history-store.ts';
import { readSecret } from '../src/secrets.ts';
import { createApp } from '../src/server.ts';
import type { AgentRecord } from '../src/types.ts';

import { createHash } from 'node:crypto';
const bytes = Buffer.from('{}');
const sha = createHash('sha256').update(bytes).digest('hex');
// A healthy agent, so that a second opinion is asked for at all.
const agent: AgentRecord = { token_id: '7', token_address: 'AAAAAAAAAAAAAAAAAAAAA', owner_account: 'owner', status: 'Active', agent_uri: 'https://example.com/c.json', metadata_hash_hex: sha };
const badge = { token_address: agent.token_address, card_sha256: sha, issues: [], network: 'testnet',
  checks: { card_fetched: true, badge_present: true, badge_well_formed: true, token_address_matches: true, owner_matches: true, contracts_match: true } };

async function start(options: Parameters<typeof createApp>[2]) {
  const seen: boolean[] = [];
  const deps = {
    mcp: async (tool: string) => (tool === 'check_badge' ? badge : agent),
    fetchCard: async () => ({ kind: 'ok', status: 200, bytes, sha256: sha }),
    secondOpinion: async (_s: string, o: { mayBuy: boolean }) => { seen.push(o.mayBuy); return { id: 'second_opinion', result: 'pass', reason: 'x', evidence: null }; },
  } as unknown as Deps;
  const app = createApp(deps, () => deps, options);
  const server = app.listen(0, '127.0.0.1'); // the test client is a loopback peer, like Caddy or Hermes on the host
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const status = async (headers: Record<string, string> = {}, path = '/check/7') => (await fetch(base + path, { headers })).status;
  return { base, seen, status, close: () => server.close() };
}
const xff = (v: string) => ({ 'x-forwarded-for': v });

test('local/Hermes: a trusted peer with no X-Forwarded-For is never limited', async () => {
  const s = await start({ perMinute: 2 });
  try {
    for (let i = 0; i < 10; i++) assert.equal(await s.status(), 200);
  } finally { s.close(); }
});

test('public via Caddy: limited per forwarded client, and clients do not share a bucket', async () => {
  const s = await start({ perMinute: 2 });
  try {
    assert.deepEqual([await s.status(xff('203.0.113.7')), await s.status(xff('203.0.113.7')), await s.status(xff('203.0.113.7'))], [200, 200, 429]);
    assert.equal(await s.status(xff('198.51.100.9')), 200);
    assert.equal(await s.status(), 200, 'Hermes still exempt while a public client is limited');
  } finally { s.close(); }
});

test('a client that sends its own X-Forwarded-For through the proxy is still limited (rightmost entry counts)', async () => {
  const s = await start({ perMinute: 2 });
  try {
    // The client invents a new left part each time; the proxy's own entry (rightmost) stays the same.
    const codes = [];
    for (const fake of ['1.1.1.1', '8.8.8.8', '127.0.0.1', '10.0.0.1']) codes.push(await s.status(xff(`${fake}, 203.0.113.50`)));
    assert.deepEqual(codes, [200, 200, 429, 429]);
    // An empty header does not count as "no header".
    assert.equal(await s.status(xff('')), 200);
    assert.equal(await s.status(xff('')), 200);
    assert.equal(await s.status(xff('')), 429);
  } finally { s.close(); }
});

test('an untrusted peer is limited by its own address and its X-Forwarded-For is ignored', async () => {
  const s = await start({ perMinute: 2, trustedPeer: () => false });
  try {
    assert.deepEqual([await s.status(), await s.status(xff('198.51.100.1')), await s.status(xff('198.51.100.2'))], [200, 200, 429]);
  } finally { s.close(); }
});

test('paid second opinions: token holder may buy and is not limited; a wrong token is refused; no token buys nothing', async () => {
  const s = await start({ buyToken: 'secret-token', perMinute: 1 });
  try {
    const sec = (h: Record<string, string>) => s.status(h, '/check/7?secondOpinion=1');
    assert.equal(await sec({ authorization: 'Bearer wrong-token!', ...xff('203.0.113.7') }), 401);
    assert.equal(await sec(xff('203.0.113.8')), 200);
    for (let i = 0; i < 3; i++) assert.equal(await sec({ authorization: 'Bearer secret-token', ...xff('203.0.113.9') }), 200);
    assert.deepEqual(s.seen, [false, true, true, true]);
  } finally { s.close(); }
});

test('callerOf: rules in isolation', () => {
  const t = trustedPeers('172.18.0.1', null);
  assert.deepEqual(callerOf('172.18.0.1', undefined, t), { local: true });
  assert.deepEqual(callerOf('::ffff:172.18.0.1', '203.0.113.7', t), { local: false, key: '203.0.113.7' });
  assert.deepEqual(callerOf('172.18.0.5', undefined, t), { local: false, key: '172.18.0.5' });
  assert.deepEqual(callerOf('127.0.0.1', ['1.2.3.4', '5.6.7.8'], t), { local: false, key: '5.6.7.8' });
});

test('docker gateway is read from the route table', () => {
  const dir = mkdtempSync(join(tmpdir(), 'route-'));
  writeFileSync(join(dir, 'route'), 'Iface\tDestination\tGateway\tFlags\neth0\t00000000\t010012AC\t0003\neth0\t000012AC\t00000000\t0001\n');
  assert.equal(dockerGateway(join(dir, 'route')), '172.18.0.1');
  assert.equal(dockerGateway(join(dir, 'missing')), null);
});

test('secrets come from files; a missing file is undefined', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sec-'));
  writeFileSync(join(dir, 'lavra_token'), 'abc123\n');
  assert.equal(readSecret('lavra_token', dir), 'abc123');
  assert.equal(readSecret('checker_key', dir), undefined);
});

test('history survives a restart (SQLite file)', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'hist-')), 'lavra.sqlite');
  const s = await start({ history: openHistory(file) });
  try { assert.equal(await s.status(), 200); } finally { s.close(); }
  const reopened = openHistory(file);
  assert.equal(reopened.recent('7').length, 1);
  reopened.close();
});

test('the /app page script is valid JavaScript', async () => {
  const { appPage } = await import('../src/web.ts');
  const js = appPage().split('<script>')[1].split('</script>')[0];
  assert.doesNotThrow(() => new Function(js));
});

test('/check keeps every existing field and adds registryBlock next to checkedAt', async () => {
  const s = await start({ perMinute: 0 });
  try {
    const body: any = await (await fetch(`${s.base}/check/7`)).json();
    for (const k of ['verdict', 'checks', 'checkedAt', 'network', 'input', 'agent']) assert.ok(k in body, k);
    assert.ok('registryBlock' in body);
    assert.deepEqual(body.checks.map((c: any) => c.id), ['verified_owner', 'active', 'card_integrity', 'payment_destination']);
    assert.equal(body.checks.at(-1).result, 'not_applicable');
  } finally { s.close(); }
});
