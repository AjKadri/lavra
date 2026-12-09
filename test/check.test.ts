// Offline tests with mocked dependencies: every branch, especially "outage => unknown, never pass".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { checkAgent, type Deps } from '../src/check.ts';
import { createApp } from '../src/server.ts';
import { createCardFetcher, isPublicAddress, type CardFetch } from '../src/card.ts';
import { createMcp } from '../src/mcp.ts';
import { Unavailable, BadInput } from '../src/errors.ts';
import type { AgentRecord } from '../src/types.ts';

const bytes = Buffer.from('{"name":"mock"}');
const sha = createHash('sha256').update(bytes).digest('hex');
const ok: CardFetch = { kind: 'ok', status: 200, bytes, sha256: sha };
const agent: AgentRecord = { token_id: '7', token_address: 'AAAAAAAAAAAAAAAAAAAAA', owner_account: 'owner', status: 'Active', agent_uri: 'https://example.com/c.json', metadata_hash_hex: sha };
const badge = {
  token_address: agent.token_address, card_sha256: sha, issues: [], network: 'testnet',
  checks: { card_fetched: true, badge_present: true, badge_well_formed: true, token_address_matches: true, owner_matches: true, contracts_match: true },
};
const KEY = { namespace: 'eip155:84532', key_type: 'secp256k1-compressed', public_key_hex: '030cd12f624d209bca07b269c468bee35e3795de4171f16f7fb2f8e66004c43edd' };
const EVM = '0xc432253393c5DD8DE7912B91a91F1538b0b2a86a';

interface Mock { agent?: AgentRecord | null; card?: CardFetch; badge?: any; down?: string[]; bindingNs?: string[]; bindingOwner?: string; held?: bigint; baseAgent?: { owner: string; wallet: string | null } | null }
function deps(m: Mock = {}): Deps {
  const down = (name: string) => { if (m.down?.includes(name)) throw new Unavailable(name, 'mocked outage'); };
  const record = m.agent === undefined ? agent : m.agent;
  return {
    mcp: async (tool) => {
      down('mcp'); down(tool);
      if (tool === 'agent_of') return record;
      if (tool === 'check_badge') return m.badge ?? badge;
      if (tool === 'parse_token_address') return { contract_index: 12802, contract_subindex: 0, token_id_u64: 7 };
      if (tool === 'agents_by_owner') return { agents: [{ token_id: 7 }] };
      if (tool === 'agent_by_external_reference') return { ...record, owner_account: agent.owner_account };
      throw new Error(`unmocked ${tool}`);
    },
    fetchCard: async () => (m.down?.includes('card') ? { kind: 'unavailable', reason: 'card URL timed out (mocked)' } : m.card ?? ok),
    registrations: async () => { down('cis8'); return (m.bindingNs ?? ['eip155:84532']).map((ns) => ({ owner: m.bindingOwner ?? agent.owner_account, key: { ...KEY, namespace: ns }, proofScheme: 'x', status: 'Active' as const, updatedAt: '' })); },
    evm: {
      balanceOf: async () => { down('base'); return m.held ?? 1n; },
      agent: async () => { down('base'); return m.baseAgent === undefined ? { owner: EVM, wallet: null } : m.baseAgent; },
    },
  };
}
const result = (r: Awaited<ReturnType<typeof checkAgent>>, id: string) => r.checks.find((c) => c.id === id)?.result;

test('healthy agent passes all three checks (payment destination is reported as not applicable)', async () => {
  const r = await checkAgent('7', deps());
  assert.equal(r.verdict, 'pass');
  assert.deepEqual(r.checks.map((c) => c.result), ['pass', 'pass', 'pass', 'not_applicable']);
});

for (const [name, mock] of [
  ['registry MCP down', { down: ['mcp'] }],
  ['agent_of down', { down: ['agent_of'] }],
  ['badge verifier down', { down: ['check_badge'] }],
  ['card URL timing out', { down: ['card'] }],
  ['card changed between fetches', { badge: { ...badge, card_sha256: 'ff'.repeat(32) } }],
  ['verifier could not fetch the card', { badge: { ...badge, checks: { ...badge.checks, card_fetched: false } } }],
  ['verifier answered about another token', { badge: { ...badge, token_address: 'BBBBBBBBBBBBBBBBBBBBB' } }],
] as [string, Mock][]) {
  test(`outage: ${name} -> unknown, never pass`, async () => {
    const r = await checkAgent('7', deps(mock));
    assert.equal(r.verdict, 'unknown', JSON.stringify(r.checks));
  });
}

test('outage: indexer down while resolving an account -> unknown', async () => {
  const r = await checkAgent(`did:ccd:testnet:acc:${'3'.repeat(50)}`, deps({ down: ['agents_by_owner'] }));
  assert.equal(r.verdict, 'unknown');
});
test('outage: token address parser down -> unknown', async () => {
  assert.equal((await checkAgent(agent.token_address, deps({ down: ['parse_token_address'] }))).verdict, 'unknown');
});
test('outage: CIS-8 read down -> unknown', async () => {
  assert.equal((await checkAgent(EVM, deps({ down: ['cis8'] }))).verdict, 'unknown');
});
test('outage: Base RPC down -> unknown', async () => {
  const r = await checkAgent(EVM, deps({ down: ['base'] }));
  assert.equal(r.verdict, 'unknown');
  assert.equal(result(r, 'base_agent_ownership'), 'unknown');
});
test('a proven failure stays a failure even if something else is down', async () => {
  const r = await checkAgent('7', deps({ agent: { ...agent, status: 'Revoked' }, down: ['card'] }));
  assert.equal(r.verdict, 'fail');
});

test('revoked, mismatch, missing card, no hash anchored, no agent_uri are all failures with distinct results', async () => {
  assert.equal(result(await checkAgent('7', deps({ agent: { ...agent, status: 'Revoked' } })), 'active'), 'fail');
  const mismatch = await checkAgent('7', deps({ agent: { ...agent, metadata_hash_hex: '00'.repeat(32) } }));
  assert.equal(result(mismatch, 'card_integrity'), 'fail');
  assert.match(mismatch.checks.find((c) => c.id === 'card_integrity')!.reason, /mismatch/);
  const missing = await checkAgent('7', deps({ card: { kind: 'missing', reason: 'card URL returned HTTP 404' } }));
  assert.equal(missing.verdict, 'fail');
  assert.match(missing.checks.find((c) => c.id === 'card_integrity')!.reason, /404/);
  const unanchored = await checkAgent('7', deps({ agent: { ...agent, metadata_hash_hex: null } }));
  assert.equal(result(unanchored, 'card_integrity'), 'not_anchored');
  assert.equal(unanchored.verdict, 'fail');
  assert.equal((await checkAgent('7', deps({ agent: { ...agent, agent_uri: null, metadata_hash_hex: null } }))).verdict, 'fail');
  assert.equal((await checkAgent('7', deps({ agent: null }))).verdict, 'fail');
});

test('a copied badge (card carries another agent’s token address) fails', async () => {
  const copied = { ...badge, checks: { ...badge.checks, token_address_matches: false }, issues: [{ severity: 'error', field: 'tokenAddress', message: 'badge short form does not match the on-chain token address', actual: 'BBBBBBBBBBBBBBBBBBBBB' }] };
  const r = await checkAgent('7', deps({ badge: copied }));
  assert.equal(r.verdict, 'fail');
  assert.equal(result(r, 'verified_owner'), 'fail');
  assert.equal(result(r, 'card_integrity'), 'pass');
});

test('EVM: full match, weaker match, ownership by wallet, and the failing cases', async () => {
  const full = await checkAgent(EVM, deps());
  assert.equal(full.verdict, 'pass');
  assert.equal(full.crossChain!.matchLevel, 'full');
  const weaker = await checkAgent(EVM, deps({ bindingNs: ['eip155:1'] }));
  assert.equal(weaker.crossChain!.matchLevel, 'weaker');
  assert.equal(weaker.verdict, 'pass', 'a weaker match is reported, not a fail');
  assert.equal((await checkAgent(EVM, deps({ baseAgent: { owner: '0x' + '1'.repeat(40), wallet: EVM } }), { baseAgentId: '5' })).verdict, 'pass');
  assert.equal((await checkAgent(EVM, deps({ baseAgent: { owner: '0x' + '1'.repeat(40), wallet: null } }), { baseAgentId: '5' })).verdict, 'fail');
  assert.equal((await checkAgent(EVM, deps({ baseAgent: null }), { baseAgentId: '5' })).verdict, 'fail');
  assert.equal((await checkAgent(EVM, deps({ held: 0n }))).verdict, 'unknown', 'CIS-8 alone never passes');
  assert.equal((await checkAgent(EVM, deps({ bindingNs: [] }))).verdict, 'fail');
  assert.equal((await checkAgent(EVM, deps({ bindingOwner: 'someone-else' }))).verdict, 'fail', 'agent and binding must share an owner');
});

test('bad input and wrong networks are rejected', async () => {
  for (const bad of ['', 'hello!', 'did:ccd:mainnet:acc:' + '3'.repeat(50), 'ccd:9dd9ca4d19e9393877d2c44b70f89acb/cis-2:Mf22soLh1NuZYFgBK8iSs']) {
    await assert.rejects(checkAgent(bad, deps()), BadInput, bad);
  }
});

test('MCP client refuses calls without an explicit testnet network, and replies for another network', async () => {
  let calls = 0;
  const reply = (network: string) => async () => { calls++; return Response.json({ result: { content: [{ text: JSON.stringify({ network }) }] } }); };
  const mcp = createMcp({ fetchImpl: reply('testnet') });
  await assert.rejects(mcp('agent_of', { token_id: '1' }), /must be passed explicitly/);
  await assert.rejects(mcp('agent_of', { token_id: '1', network: 'mainnet' }), /must be passed explicitly/);
  assert.equal(calls, 0);
  await mcp('agent_of', { token_id: '1', network: 'testnet' });
  await mcp('agent_of', { token_id: '1', network: 'testnet' });
  assert.equal(calls, 1, 'second read is served from the short-TTL cache');
  await assert.rejects(createMcp({ fetchImpl: reply('mainnet') })('agent_of', { network: 'testnet' }), /answered for mainnet/);
});

test('MCP cache expires and never stores failures', async () => {
  let calls = 0, clock = 0, fail = true;
  const mcp = createMcp({ ttlMs: 100, now: () => clock, fetchImpl: async () => { calls++; return fail ? new Response('x', { status: 429 }) : Response.json({ result: { content: [{ text: '1' }] } }); } });
  const call = () => mcp('is_active', { network: 'testnet' });
  await assert.rejects(call(), Unavailable);
  fail = false;
  await call(); await call();
  assert.equal(calls, 2);
  clock = 101; await call();
  assert.equal(calls, 3);
});

test('card fetcher never reaches private addresses', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '100.120.140.87', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1']) assert.equal(isPublicAddress(ip), false, ip);
  assert.equal(isPublicAddress('93.184.216.34'), true);
  const fetchCard = createCardFetcher({ timeoutMs: 3000 });
  for (const url of ['http://127.0.0.1:9/x', 'http://localhost:9/x', 'http://[::1]:9/x', 'file:///etc/passwd', 'not a url']) {
    assert.equal((await fetchCard(url)).kind, 'missing', url);
  }
});

const WALLET = '4qo3UoDD8ztpzWed61j7ZYQ3jdMzPA8wH5LiGgZ54eV6yJ8wAp';
const OTHER = '34hyqL9dYjS1rnLfacRKVFPTZouPACo2waETtVqiVjFuRDpFJc';
const withWallet = { ...agent, agent_wallet: WALLET };

test('payTo equal to the registered wallet keeps a pass', async () => {
  const r = await checkAgent('7', deps({ agent: withWallet }), { payTo: WALLET });
  assert.equal(r.verdict, 'pass');
  assert.equal(result(r, 'payment_destination'), 'pass');
});

test('payTo different from the registered wallet is a warning that names both accounts', async () => {
  const r = await checkAgent('7', deps({ agent: withWallet }), { payTo: OTHER });
  assert.equal(r.verdict, 'pass-with-warnings');
  const c = r.checks.find((x) => x.id === 'payment_destination')!;
  assert.equal(c.result, 'warning');
  assert.ok(c.reason.includes(OTHER) && c.reason.includes(WALLET) && /redirection/.test(c.reason));
});

test('no registered wallet is a warning', async () => {
  assert.equal((await checkAgent('7', deps(), { payTo: OTHER })).verdict, 'pass-with-warnings');
});

test('a warning never hides a failure or an unknown', async () => {
  assert.equal((await checkAgent('7', deps({ agent: { ...withWallet, status: 'Revoked' } }), { payTo: OTHER })).verdict, 'fail');
  assert.equal((await checkAgent('7', deps({ agent: withWallet, down: ['card'] }), { payTo: OTHER })).verdict, 'unknown');
});

test('without payTo the payment check is still reported, as not_applicable, and does not change the verdict', async () => {
  const r = await checkAgent('7', deps({ agent: withWallet }));
  const c = r.checks.find((x) => x.id === 'payment_destination')!;
  assert.equal(c.result, 'not_applicable');
  assert.equal(c.reason, 'no payTo given; pass ?payTo=<account> to compare it with the registered wallet');
  assert.equal(c.evidence, null);
  assert.equal(r.verdict, 'pass');
});

test('not_applicable is ignored by the verdict: a failure still fails and an unknown stays unknown', async () => {
  const { verdictOf, paymentCheck } = await import('../src/checks.ts');
  const na = paymentCheck(agent);
  const c = (result: any) => ({ id: 'active' as const, result, reason: '', evidence: null });
  assert.equal(verdictOf([c('pass'), na]), 'pass');
  assert.equal(verdictOf([c('fail'), na]), 'fail');
  assert.equal(verdictOf([c('unknown'), na]), 'unknown');
  assert.equal(verdictOf([na]), 'unknown', 'nothing proven is never a pass');
});

test('a malformed payTo is bad input', async () => {
  await assert.rejects(checkAgent('7', deps(), { payTo: 'nonsense' }), BadInput);
});

test('card fetches are throttled: never more than 4 at once', async () => {
  const { createCardFetcher: make, cardFetchesRunning, MAX_CARD_FETCHES } = await import('../src/card.ts');
  const slow = make({ timeoutMs: 1500 });
  let peak = 0;
  const timer = setInterval(() => { peak = Math.max(peak, cardFetchesRunning()); }, 5);
  // 12 fetches to an unroutable documentation address: each holds its slot until its own timeout.
  const results = await Promise.all(Array.from({ length: 12 }, () => slow('https://192.0.2.1/card.json')));
  clearInterval(timer);
  assert.equal(MAX_CARD_FETCHES, 4);
  assert.ok(peak > 0 && peak <= 4, `peak ${peak}`);
  assert.ok(results.every((r) => r.kind === 'unavailable'), 'a fetch that never answers is unavailable, never ok');
});

test('every report carries the registry block height and when it was read; a failed read gives null and changes nothing', async () => {
  const block = { height: 51873729, readAt: '2026-12-09T09:00:01.250Z' };
  const r = await checkAgent('7', { ...deps(), registryBlock: async () => block });
  assert.deepEqual(r.registryBlock, block);
  assert.equal(r.verdict, 'pass');
  assert.ok(Object.keys(r).indexOf('registryBlock') === Object.keys(r).indexOf('checkedAt') + 1, 'sits next to checkedAt in the JSON');
  const failed = await checkAgent('7', { ...deps(), registryBlock: async () => { throw new Unavailable('registry MCP', 'mocked outage'); } });
  assert.equal(failed.registryBlock, null);
  assert.equal(failed.verdict, 'pass');
  assert.equal((await checkAgent('7', deps())).registryBlock, null, 'no reader configured');
  const none = await checkAgent('7', { ...deps({ agent: null }), registryBlock: async () => block });
  assert.deepEqual(none.registryBlock, block, 'also on a not-found result');
});

test('registry block reader: asks network_status for testnet, reuses a read for 10 s with its own readAt, never caches a failure', async () => {
  const { createRegistryBlockReader } = await import('../src/registry-block.ts');
  let t = Date.parse('2026-12-09T09:00:00Z'), calls = 0, fail = false;
  const seen: unknown[] = [];
  const mcp = async (tool: string, args: Record<string, unknown>) => {
    seen.push([tool, args]); calls++;
    if (fail) throw new Unavailable('registry MCP', 'mocked outage');
    return { network: 'testnet', latest_block_height: 100 + calls };
  };
  const read = createRegistryBlockReader(mcp, { now: () => t });
  assert.deepEqual(await read(), { height: 101, readAt: '2026-12-09T09:00:00.000Z' });
  assert.deepEqual(seen[0], ['network_status', { network: 'testnet' }]);
  t += 9_000;
  assert.deepEqual(await read(), { height: 101, readAt: '2026-12-09T09:00:00.000Z' });
  assert.equal(calls, 1);
  t += 2_000;
  assert.deepEqual(await read(), { height: 102, readAt: '2026-12-09T09:00:11.000Z' });
  t += 20_000; fail = true;
  await assert.rejects(read(), Unavailable);
  fail = false;
  assert.equal((await read()).height, 104, 'a failure is retried at once');
  const odd = createRegistryBlockReader(async () => ({ latest_block_height: 'x' }), { now: () => t });
  await assert.rejects(odd(), /no block height/);
});

test('a token id that is not in the registry fails with reasonCode not_found; other failures carry no code', async () => {
  const r = await checkAgent('99999', deps({ agent: null }));
  assert.equal(r.verdict, 'fail');
  assert.equal(r.reasonCode, 'not_found');
  const c = r.checks.find((x) => x.id === 'agent_exists')!;
  assert.equal(c.result, 'fail');
  assert.equal(c.reasonCode, 'not_found');
  assert.match(c.reason, /no agent with token id 99999 in the testnet CIS-8004 registry/);
  assert.equal(r.agent, undefined);
  const revoked = await checkAgent('7', deps({ agent: { ...agent, status: 'Revoked' } }));
  assert.equal(revoked.verdict, 'fail');
  assert.equal(revoked.reasonCode, undefined);
  const outage = await checkAgent('7', deps({ down: ['agent_of'] }));
  assert.equal(outage.verdict, 'unknown', 'a registry outage is not "not found"');
  assert.equal(outage.reasonCode, undefined);
});

test('/check for an unknown token answers 200 with verdict fail and reasonCode not_found', async () => {
  const app = createApp({ ...deps({ agent: null }) }, () => deps({ agent: null }), { perMinute: 0 });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const body: any = await (await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/check/99999`)).json();
    assert.equal(body.verdict, 'fail');
    assert.equal(body.reasonCode, 'not_found');
    assert.equal(body.checks[0].reasonCode, 'not_found');
  } finally { server.close(); }
});
