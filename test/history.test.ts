import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeEvent } from '../src/history.ts';
import { agentHistory, createIndexer } from '../src/indexer.ts';

const fixture = (id: number) => JSON.parse(readFileSync(new URL(`./fixtures/history-${id}.json`, import.meta.url), 'utf8'));
const events = (id: number) => fixture(id).events.map((e: any) => ({ raw: e.payload.raw_hex, indexerName: e.event_name, ...decodeEvent(e.payload.raw_hex) }));
const state = JSON.parse(readFileSync(new URL('../spikes/state.json', import.meta.url), 'utf8'));
const OWNER = '36kPRW68sAnUx9HV949dTWNydj3dZSnMeE3aFZgFw54LQGGRUh';

test('agent 1566: every real event decodes and matches the indexer event name', () => {
  const all = events(1566);
  for (const e of all) assert.equal(e.name, e.indexerName);
  assert.deepEqual(all.map((e: any) => e.name), ['Mint', 'Registered', 'AgentWalletSet', 'URIUpdated', 'URIUpdated', 'ExternalReferenceSet']);
  for (const e of all) assert.equal(e.tokenId, '1566');
});

test('agent 1566: decoded values equal what was actually sent', () => {
  const [mint, registered, wallet, badge, update, ref] = events(1566);
  assert.equal(mint.owner, OWNER);
  assert.equal(mint.amount, 1);
  assert.equal(registered.owner, OWNER);
  assert.equal(wallet.wallet, OWNER);
  for (const [event, version] of [[registered, 0], [badge, 1], [update, 2]] as const) {
    assert.equal(event.agentUri, state.versions[version].url);
    assert.equal(event.metadataHash, state.versions[version].sha256);
  }
  assert.equal(registered.externalReference, null);
  assert.deepEqual(ref.externalReference, {
    contract: { index: '12801', subindex: '0' }, kind: 'Cis8', namespace: 'eip155:84532', keyType: 'secp256k1-compressed',
    publicKeyHex: '030cd12f624d209bca07b269c468bee35e3795de4171f16f7fb2f8e66004c43edd',
  });
  assert.match(registered.timestamp, /^2026-11-29T13:18/);
});

test('revocations decode, with and without a reason', () => {
  assert.equal(events(1548).find((e: any) => e.name === 'Revoked').reason, null);
  assert.equal(events(11).find((e: any) => e.name === 'Revoked').reason, 'was just a test, purpously made to be wrong');
});

test('truncated or padded events are rejected; unknown tags are passed through', () => {
  const raw = events(1566)[3].raw;
  assert.throws(() => decodeEvent(raw.slice(0, -4)), /truncated/);
  assert.throws(() => decodeEvent(`${raw}00`), /unread/);
  assert.equal(decodeEvent('f3aabb').name, 'Unknown');
});

test('agentHistory asks for testnet and refuses another network', async () => {
  let asked: URL | undefined;
  const get = createIndexer({ fetchImpl: async (url) => { asked = url as URL; return Response.json(fixture(1566)); } });
  assert.equal((await agentHistory('1566', get)).length, 6);
  assert.equal(asked!.searchParams.get('network'), 'testnet');
  await assert.rejects(get('/agents', {}), /must be passed explicitly/);
  const wrong = createIndexer({ fetchImpl: async () => Response.json({ network: 'devnet', events: [] }) });
  await assert.rejects(agentHistory('1566', wrong), /answered for devnet/);
});
