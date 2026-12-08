// lavra seal: one command, run on the Mac, that declares the current build of Hermes's public profile on chain.
//   node --env-file=.env scripts/seal.ts --remote root@2.29.11.26            (add --dry-run to stop before publishing and signing)
// 1. reads, over YOUR ssh, only the SHA-256 of each build file of the lavra-public profile (skills, SOUL.md, config.yaml)
//    and the model name. No contents, file names, paths, sizes or provider leave the VPS.
// 2. builds a content-addressed agent-build/v1 manifest
// 3. publishes the manifest and agent 1570's card with the manifest as a card extension (lavra-cards, GitHub Pages)
// 4. calls setAgentURI on agent 1570, signed by the operator key (testnet)
// Re-running with nothing changed publishes and signs nothing.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { checkAgent, liveDeps } from '../src/check.ts';
import { NETWORK } from '../src/config.ts';
import { createMcp } from '../src/mcp.ts';
import { canonicalJson } from '../src/signed.ts';
import { submit } from '../src/submit.ts';
import { publish, sha256 } from './cards.ts';

const { values } = parseArgs({ options: { remote: { type: 'string' }, profile: { type: 'string', default: 'lavra-public' }, 'dry-run': { type: 'boolean' }, name: { type: 'string' }, description: { type: 'string' } } });
if (!values.remote) throw new Error('usage: seal.ts --remote root@<vps> [--profile lavra-public] [--name <card name>] [--description <card text>] [--dry-run]');
if (!/^[\w.-]+$/.test(values.profile!)) throw new Error('bad profile name');
const EXT = 'https://lavra.ajkadri.dev/ext/agent-build/v1';
const stateFile = 'hermes/state.json';
const state = JSON.parse(readFileSync(stateFile, 'utf8'));
const owner = process.env.OPERATOR_ADDRESS, key = process.env.OPERATOR_PRIVATE_KEY;
if (!owner || !key || owner !== state.owner) throw new Error('OPERATOR_ADDRESS / OPERATOR_PRIVATE_KEY missing, or not the owner of agent 1570');

// Runs on the VPS: prints a sorted list of file SHA-256s and the model name, nothing else. Paths stay on the VPS.
const remote = `
import hashlib, json, os, re
root = os.path.expanduser('~/.hermes/profiles/${values.profile}')
if not os.path.isdir(root): raise SystemExit('no profile at ' + root)
files = []
for rel in ['config.yaml', 'SOUL.md']:
    p = os.path.join(root, rel)
    if os.path.isfile(p): files.append(rel)
for d, _, names in os.walk(os.path.join(root, 'skills')):
    for n in names: files.append(os.path.relpath(os.path.join(d, n), root))
out = sorted(hashlib.sha256(open(os.path.join(root, rel), 'rb').read()).hexdigest() for rel in files)
cfg = open(os.path.join(root, 'config.yaml')).read() if os.path.isfile(os.path.join(root, 'config.yaml')) else ''
m = re.search(r'^model:\\n((?:[ \\t]+.*\\n?)*)', cfg, re.M)
model = dict(re.findall(r'^[ \\t]+(default|provider):[ \\t]*"?([^"\\n#]+?)"?[ \\t]*$', m.group(1), re.M)).get('default') if m else None
if not model: raise SystemExit('no model.default in config.yaml')
print(json.dumps({'fileSha256': out, 'model': model}))
`;
const read = JSON.parse(execFileSync('ssh', [values.remote, 'python3', '-'], { input: remote, encoding: 'utf8' }));
if (!Array.isArray(read.fileSha256) || !read.fileSha256.every((h: unknown) => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h)) || typeof read.model !== 'string' || Object.keys(read).length !== 2)
  throw new Error('the VPS answered something other than hashes and a model name; nothing published');
// Only hashes and the model name: anyone holding the profile can recompute the set; nobody else learns its layout.
const manifest = { type: 'agent-build/v1', agent: { network: NETWORK, tokenId: state.tokenId }, model: read.model, fileSha256: read.fileSha256 };
const manifestJson = `${canonicalJson(manifest)}\n`;
const manifestHash = sha256(manifestJson);
console.log(`manifest ${manifestHash}:`);
console.log(manifestJson);
if (state.seal?.manifestSha256 === manifestHash) { console.log('nothing changed since the last seal; nothing published or signed'); process.exit(0); }

const current = await (await fetch(state.badgeCard.url)).text();
const card = JSON.parse(current);
if (values.name) card.name = values.name;
if (values.description) card.description = values.description;
const exts = (card.capabilities.extensions ?? []).filter((e: any) => e.uri !== EXT);
const sealedAt = new Date().toISOString();
const manifestPath = `hermes/manifests/${manifestHash}.json`;
exts.push({ uri: EXT, description: 'Declared build of this agent: SHA-256 hashes of its build files and its model name', required: false,
  params: { manifestSha256: manifestHash, manifest: `https://ajkadri.github.io/lavra-cards/${manifestPath}`, sealedAt, model: read.model } });
card.capabilities.extensions = exts;
const cardJson = JSON.stringify(card, null, 2);
const cardHash = sha256(cardJson);
if (values['dry-run']) { console.log(cardJson); console.log('dry run: nothing published or signed'); process.exit(0); }

const urls = await publish({ [manifestPath]: manifestJson, [`hermes/cards/${cardHash}.json`]: cardJson, 'hermes/agent-card.json': cardJson }, `chore: seal hermes build ${manifestHash.slice(0, 12)}`);
const cardUrl = urls[`hermes/cards/${cardHash}.json`];
const mcp = createMcp({ ttlMs: 0 });
const tx = await submit(await mcp('build_set_agent_uri', { network: NETWORK, sender: owner, token_id: state.tokenId, agent_uri: cardUrl, metadata_hash_hex: cardHash }), { address: owner, privateKey: key });
state.seals = [...(state.seals ?? []), { manifestSha256: manifestHash, cardUrl, cardSha256: cardHash, tx, sealedAt }];
state.seal = state.seals.at(-1); state.badgeCard = { url: cardUrl, sha256: cardHash };
writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`);
const report = await checkAgent(String(state.tokenId), liveDeps({ fresh: true }));
console.log(`\nsetAgentURI: https://ccdexplorer.io/testnet/transaction/${tx}\nlavra check ${state.tokenId}: ${report.verdict}\nsee https://lavra.ajkadri.dev/app?agent=${state.tokenId} ("Declared change")`);
