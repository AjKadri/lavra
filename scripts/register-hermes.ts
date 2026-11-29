// Registers the Hermes public agent. TESTNET only.
//   node scripts/register-hermes.ts preview                 prints the card; signs and publishes nothing
//   node --env-file=.env scripts/register-hermes.ts register  publishes the card on GitHub Pages and registers
// What `register` publishes: a PUBLIC repo (default <you>/lavra-cards) holding only the agent card.
// It is safe to re-run: finished steps are recorded in hermes/state.json and skipped.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCardFetcher } from '../src/card.ts';
import { checkAgent, liveDeps } from '../src/check.ts';
import { CIS8004, NETWORK, REST_URL } from '../src/config.ts';
import { createMcp } from '../src/mcp.ts';
import { submit } from '../src/submit.ts';

const mode = process.argv[2];
const REPO = process.env.CARDS_REPO ?? 'lavra-cards';
const OWNER_ROLE = process.env.HERMES_OWNER_ROLE ?? 'OPERATOR';
const meta = JSON.parse(readFileSync('hermes/card.json', 'utf8'));
const owner = process.env[`${OWNER_ROLE}_ADDRESS`];
if (!owner) throw new Error(`${OWNER_ROLE}_ADDRESS is not set (run with --env-file=.env)`);
const stateFile = 'hermes/state.json';
const state: any = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : { network: NETWORK, owner };
const save = () => writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`);
const mcp = createMcp({ ttlMs: 0 });
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

async function buildCard(agentUri: string, tokenId?: number) {
  const built = await mcp('build_agent_card', { ...meta, skills: [], agent_uri: agentUri, owner_account: owner, network: NETWORK, ...(tokenId === undefined ? {} : { token_id: tokenId }) });
  // Drift Seal (M4) appends its `agent-build/v1` entry to capabilities.extensions, next to the badge.
  return built.agent_card_json as string;
}

if (mode === 'preview') {
  console.log(await buildCard(`https://<you>.github.io/${REPO}/hermes/agent-card.json`));
  process.exit(0);
}
if (mode !== 'register') throw new Error('usage: register-hermes.ts preview | register');
if (state.owner !== owner) throw new Error(`state.json belongs to ${state.owner}; refusing to continue as ${owner}`);

const run = (cmd: string, args: string[], cwd?: string) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const gh = (...args: string[]) => run('gh', args);
const login = gh('api', 'user', '-q', '.login');
const base = `https://${login.toLowerCase()}.github.io/${REPO}/hermes`;

/** Writes cards/<sha256>.json (immutable, what the chain points at) plus agent-card.json (latest). */
async function publish(card: string) {
  const hash = sha(card);
  const url = `${base}/cards/${hash}.json`;
  try { gh('repo', 'view', `${login}/${REPO}`, '--json', 'name'); }
  catch { gh('repo', 'create', `${login}/${REPO}`, '--public', '--add-readme', '--description', 'Public agent cards (Concordium testnet)'); console.log(`created public repo ${login}/${REPO}`); }
  const dir = mkdtempSync(join(tmpdir(), 'cards-'));
  run('gh', ['repo', 'clone', `${login}/${REPO}`, dir]);
  mkdirSync(join(dir, 'hermes', 'cards'), { recursive: true });
  writeFileSync(join(dir, '.nojekyll'), '');
  writeFileSync(join(dir, 'hermes', 'cards', `${hash}.json`), card);
  writeFileSync(join(dir, 'hermes', 'agent-card.json'), card);
  run('git', ['add', '-A'], dir);
  if (run('git', ['status', '--porcelain'], dir)) {
    run('git', ['commit', '-m', `chore: publish agent card ${hash.slice(0, 12)}`], dir);
    // Use the gh login for this push, so git never stops to prompt for a password.
    run('git', ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'push', 'origin', 'HEAD'], dir);
  }
  const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], dir);
  try { gh('api', `repos/${login}/${REPO}/pages`); }
  catch { gh('api', '-X', 'POST', `repos/${login}/${REPO}/pages`, '-f', `source[branch]=${branch}`, '-f', 'source[path]=/'); console.log('enabled GitHub Pages'); }
  const fetchCard = createCardFetcher();
  process.stdout.write(`waiting for ${url} `);
  for (let i = 0; i < 60; i++) {
    const got = await fetchCard(url);
    if (got.kind === 'ok' && got.sha256 === hash) { console.log(' served'); return { url, sha256: hash }; }
    process.stdout.write('.');
    await new Promise((r) => setTimeout(r, 10_000));
  }
  throw new Error('GitHub Pages did not serve the card within 10 minutes; re-run this command later');
}

const account = { address: owner, privateKey: process.env[`${OWNER_ROLE}_PRIVATE_KEY`] ?? '' };
if (!account.privateKey) throw new Error(`${OWNER_ROLE}_PRIVATE_KEY is not set`);
const latest = `${base}/agent-card.json`;

if (state.tokenId === undefined) {
  const mine = async (uri: string) => ((await mcp('agents_by_owner', { network: NETWORK, owner_account: owner })).agents ?? []).find((a: any) => a.agent_uri === uri);
  const card = state.preMint ?? (await publish(await buildCard(latest)));
  state.preMint = card; save();
  if (!state.registerTx) {
    if (await mine(card.url)) throw new Error('an agent with this card already exists; set tokenId in hermes/state.json');
    state.registerTx = await submit(await mcp('build_register', { network: NETWORK, sender: owner, agent_uri: card.url, metadata_hash_hex: card.sha256 }), account);
    save();
  }
  for (let i = 0; i < 20 && state.tokenId === undefined; i++) {
    const found = await mine(card.url);
    if (found) state.tokenId = Number(found.token_id);
    else await new Promise((r) => setTimeout(r, 3000));
  }
  if (state.tokenId === undefined) throw new Error('indexer has not shown the new agent yet; re-run this command');
  state.tokenAddress = (await mcp('token_address', { contract_index: CIS8004.index, contract_subindex: 0, token_id: state.tokenId })).token_address;
  save();
  console.log(`registered: token id ${state.tokenId}, badge ${state.tokenAddress}`);
}

if (!state.setUriTx) {
  const card = state.badgeCard ?? (await publish(await buildCard(latest, state.tokenId)));
  state.badgeCard = card; save();
  state.setUriTx = await submit(await mcp('build_set_agent_uri', { network: NETWORK, sender: owner, token_id: state.tokenId, agent_uri: card.url, metadata_hash_hex: card.sha256 }), account);
  save();
}

const badge = await (await fetch(`${REST_URL}/check-badge/${state.tokenAddress}?network=${NETWORK}`)).json();
console.log(`\n$ curl "${REST_URL}/check-badge/${state.tokenAddress}?network=${NETWORK}"\n${JSON.stringify(badge)}`);
const report = await checkAgent(String(state.tokenId), liveDeps());
console.log(`\n$ lavra check ${state.tokenId}\n${JSON.stringify(report, null, 2)}`);
writeFileSync('notes/hermes-registration.txt', `register tx ${state.registerTx}\nsetAgentURI tx ${state.setUriTx}\n${JSON.stringify(badge)}\n${JSON.stringify(report, null, 2)}\n`);
console.log(badge.badge_valid && report.verdict === 'pass' ? '\nDONE: badge valid, Lavra verdict pass' : '\nNOT PASSING YET: send me the output above');
