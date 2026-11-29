// Check 3. Usage: node register.mjs mint | badge | update
// What leaves this machine: the agent card JSON (name, description, public testnet address)
// to a SECRET GitHub gist on your account, and signed testnet transactions. No private key is sent anywhere.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { call } from './mcp.mjs';
import { account } from './lib.mjs';
import { send } from './send.mjs';

const network = 'testnet';
const owner = account('CHECKER_OWNER').address;
const stateFile = new URL('state.json', import.meta.url);
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : { versions: [] };
const save = () => writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`);
const gh = (args, input) => execFileSync('gh', args, { input, encoding: 'utf8' });
const meta = { name: 'Lavra M0 test agent', description: 'Testnet spike for the Lavra trust checker. Not a live service.' };

async function host(cardText) {
  const files = { 'agent-card.json': { content: cardText } };
  const g = JSON.parse(state.gist
    ? gh(['api', '-X', 'PATCH', `gists/${state.gist}`, '--input', '-'], JSON.stringify({ files }))
    : gh(['api', '-X', 'POST', 'gists', '--input', '-'], JSON.stringify({ public: false, description: 'Lavra testnet agent card', files })));
  state.gist = g.id;
  state.stableUrl = `https://gist.githubusercontent.com/${g.owner.login}/${g.id}/raw/agent-card.json`;
  save();
  const url = g.files['agent-card.json'].raw_url; // pinned to this revision
  const bytes = Buffer.from(await (await fetch(url)).arrayBuffer());
  if (!bytes.equals(Buffer.from(cardText))) throw new Error('served bytes differ from uploaded card');
  return { url, sha256: createHash('sha256').update(bytes).digest('hex') };
}

async function setUri(card, label) {
  const { url, sha256 } = await host(card);
  const built = await call('build_set_agent_uri', { token_id: state.tokenId, agent_uri: url, metadata_hash_hex: sha256, sender: owner, network });
  const { hash } = await send('CHECKER_OWNER', built);
  state.versions.push({ label, url, sha256, tx: hash });
  save();
}

async function check() {
  const r = await (await fetch(`https://agent-registry-mcp.concordium.com/v1/check-badge/${state.tokenAddress}`)).json();
  console.log('check-badge', state.tokenAddress, 'badge_valid=', r.badge_valid, 'issues=', JSON.stringify(r.issues), 'checks=', JSON.stringify(r.checks));
}

async function history() {
  const h = await call('agent_history', { token_id: state.tokenId, network });
  for (const e of h.events) console.log(e.block_height, e.event_tag, e.event_name, e.tx_hash);
}

const step = process.argv[2];
if (step === 'mint') {
  if (state.tokenId !== undefined) throw new Error(`already minted ${state.tokenId}`);
  if (!state.gist) await host('{}\n');
  const v1 = await call('build_agent_card', { ...meta, agent_uri: state.stableUrl, owner_account: owner, network });
  const { url, sha256 } = await host(v1.agent_card_json);
  const built = await call('build_register', { sender: owner, agent_uri: url, metadata_hash_hex: sha256, network });
  const { hash } = await send('CHECKER_OWNER', built);
  state.versions.push({ label: 'register (pre-mint card)', url, sha256, tx: hash });
  save();
  for (let i = 0; i < 20 && state.tokenId === undefined; i++) {
    const r = await call('agents_by_owner', { owner_account: owner, network });
    const mine = (r.agents ?? []).find((x) => x.agent_uri === url);
    if (mine) state.tokenId = mine.token_id;
    else await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  if (state.tokenId === undefined) throw new Error('indexer did not show the new agent within 60 s');
  state.tokenAddress = (await call('token_address', { contract_index: 12802, contract_subindex: 0, token_id: state.tokenId })).token_address;
  save();
  console.log('tokenId', state.tokenId, 'tokenAddress', state.tokenAddress);
} else if (step === 'badge') {
  const v2 = await call('build_agent_card', { ...meta, agent_uri: state.stableUrl, owner_account: owner, token_id: state.tokenId, network });
  console.log('get_badge_json:', JSON.stringify(await call('get_badge_json', { token_address: state.tokenAddress, network })).slice(0, 600));
  await setUri(v2.agent_card_json, 'badge card');
  await check();
} else if (step === 'update') {
  const v3 = await call('build_agent_card', { ...meta, description: `${meta.description} Card updated once.`, version: '1.0.1', agent_uri: state.stableUrl, owner_account: owner, token_id: state.tokenId, network });
  await setUri(v3.agent_card_json, 'updated card');
  await check();
  await new Promise((resolve) => setTimeout(resolve, 15000)); // give the indexer time
  await history();
} else throw new Error('step must be mint, badge or update');
