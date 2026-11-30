// Public hosting: spending needs the token, and anonymous callers are rate limited.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { Deps } from '../src/check.ts';
import { createApp, defaultPerMinute } from '../src/server.ts';
import type { AgentRecord } from '../src/types.ts';

const agent: AgentRecord = { token_id: '7', token_address: 'AAAAAAAAAAAAAAAAAAAAA', owner_account: 'owner', status: 'Active', agent_uri: null, metadata_hash_hex: null };

async function start(options: Parameters<typeof createApp>[2]) {
  const seen: boolean[] = [];
  const deps = {
    mcp: async () => agent,
    fetchCard: async () => ({ kind: 'missing', reason: 'x' }),
    secondOpinion: async (_s: string, o: { mayBuy: boolean }) => { seen.push(o.mayBuy); return { id: 'second_opinion', result: 'pass', reason: 'x', evidence: null }; },
  } as unknown as Deps;
  // An agent with no card fails, so make the three checks pass for this one test double.
  const app = createApp(deps, () => deps, options);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { base, seen, close: () => server.close() };
}

test('anonymous callers are limited per minute; the token holder is not', async () => {
  const s = await start({ buyToken: 'secret-token', perMinute: 2 });
  try {
    const status = async (headers: Record<string, string> = {}) => (await fetch(`${s.base}/check/7`, { headers })).status;
    assert.deepEqual([await status(), await status(), await status()], [200, 200, 429]);
    assert.equal(await status({ authorization: 'Bearer secret-token' }), 200);
    assert.equal(await status({ authorization: 'Bearer wrong-token!' }), 429);
  } finally { s.close(); }
});

test('a local checker is not limited, so a reviewer sweep of dozens of agents is not refused; a hosted one is', () => {
  assert.equal(defaultPerMinute('127.0.0.1'), 0);
  assert.equal(defaultPerMinute('0.0.0.0'), 30);
  assert.equal(defaultPerMinute('0.0.0.0', '5'), 5);
});
