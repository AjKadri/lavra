// Watchtower: a real Base agent, registered on Base Sepolia (ERC-8004) during the hackathon, then linked to a
// Concordium agent through CIS-8, to show Lavra refusing it before the link and approving it after.
//   node --env-file=.env scripts/watchtower.ts preview      files that would be published; signs nothing
//   node --env-file=.env scripts/watchtower.ts base         publish the ERC-8004 file, register on Base Sepolia (Watchtower key, needs Base Sepolia ETH)
//   node --env-file=.env scripts/watchtower.ts before       Lavra on Watchtower's address + real unlinked Base agents (reads only)
//   node --env-file=.env scripts/watchtower.ts link         Concordium agent "Watchtower" + badge card + CIS-8 key + external reference (operator; 4 testnet txs, about 45 CCD)
//   node --env-file=.env scripts/watchtower.ts after        Lavra on Watchtower's address again (reads only)
// Resumable: finished steps are kept in watchtower/state.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, parseAbi, parseEventLogs } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { baseSepolia } from 'viem/chains';
import { checkAgent, liveDeps } from '../src/check.ts';
import { CIS8, CIS8004, EVM_CHAINS, NETWORK, REST_URL } from '../src/config.ts';
import { createMcp } from '../src/mcp.ts';
import { submit } from '../src/submit.ts';
import { publish, sha256 } from './cards.ts';

const mode = process.argv[2];
const meta = JSON.parse(readFileSync('watchtower/registration.json', 'utf8'));
const stateFile = 'watchtower/state.json';
const state: any = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {};
const save = () => writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`);
const need = (n: string) => process.env[n] || (() => { throw new Error(`${n} is not set (run with --env-file=.env)`); })();
const evm = privateKeyToAccount(need('WATCHTOWER_EVM_PRIVATE_KEY') as `0x${string}`);
const chain = EVM_CHAINS[84532];
const pub = createPublicClient({ chain: baseSepolia, transport: http(chain.rpc) });
const abi = parseAbi(['function register(string agentURI) returns (uint256 agentId)', 'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)']);
const mcp = createMcp({ ttlMs: 0 });
const owner = need('OPERATOR_ADDRESS');
const operator = { address: owner, privateKey: process.env.OPERATOR_PRIVATE_KEY ?? '' };
const NS = 'eip155:84532';

const erc8004 = () => JSON.stringify({
  type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
  name: meta.name, description: meta.description,
  endpoints: [{ name: 'web', endpoint: meta.endpoint }, { name: 'docs', endpoint: meta.docs }, { name: 'source', endpoint: meta.source }],
  ...(state.ccd?.tokenId !== undefined ? { registrations: [{ agentRegistry: `ccd:4221332d34e1694168c2a0c0b3fd0f27:${CIS8004.index}.0`, agentId: state.ccd.tokenId }] } : {}),
  supportedTrust: [],
}, null, 2);

async function lavra(label: string) {
  const r = await checkAgent(evm.address, liveDeps({ fresh: true }), { baseAgentId: String(state.base.agentId) });
  console.log(`\n${label}: lavra check ${evm.address} --base-agent ${state.base.agentId} -> ${r.verdict.toUpperCase()}`);
  for (const c of r.checks) console.log(`  ${c.result.padEnd(12)} ${c.id}: ${c.reason}`);
  return r;
}

if (mode === 'preview') {
  if (meta._status) console.log(`NOTE: ${meta._status}\n`);
  console.log(`Watchtower EVM address: ${evm.address}\n\nERC-8004 registration file:\n${erc8004()}`);
  console.log(`\nConcordium agent card fields: ${JSON.stringify({ name: meta.name, description: meta.description, url: meta.endpoint, version: meta.version })}`);
} else if (mode === 'base') {
  if (meta._status) throw new Error('registration.json is still a draft: remove _status once the wording is approved');
  if (!state.base?.agentId) {
    const body = erc8004();
    const path = `watchtower/erc8004/${sha256(body)}.json`;
    const uri = state.base?.uri ?? (await publish({ [path]: body }, 'chore: publish Watchtower ERC-8004 registration'))[path];
    state.base = { uri }; save();
    const balance = await pub.getBalance({ address: evm.address });
    if (balance === 0n) throw new Error(`${evm.address} has no Base Sepolia ETH yet; fund it and re-run`);
    const wallet = createWalletClient({ account: evm, chain: baseSepolia, transport: http(chain.rpc) });
    const { request } = await pub.simulateContract({ account: evm, address: chain.registry, abi, functionName: 'register', args: [uri] });
    const hash = await wallet.writeContract(request);
    console.log(`register submitted: ${chain.explorer}/tx/${hash}`);
    const receipt = await pub.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error(`reverted: ${chain.explorer}/tx/${hash}`);
    const minted = parseEventLogs({ abi, logs: receipt.logs, eventName: 'Transfer' }).find((l) => l.args.to.toLowerCase() === evm.address.toLowerCase());
    state.base = { uri, tx: hash, agentId: String(minted!.args.tokenId), registry: chain.registry, chainId: 84532 }; save();
  }
  console.log(`Watchtower is Base Sepolia ERC-8004 agent ${state.base.agentId}, owner ${evm.address}: ${chain.explorer}/tx/${state.base.tx}`);
} else if (mode === 'before' || mode === 'after') {
  if (!state.base?.agentId) throw new Error('run "base" first');
  // Saved for the README and the video: the printed transcript and every full Lavra report behind it.
  const lines: string[] = [], reports: Record<string, unknown> = {};
  const log = console.log; console.log = (...a: unknown[]) => { lines.push(a.join(' ')); log(...a); };
  process.on('exit', () => {
    writeFileSync(`watchtower/${mode}.txt`, `${new Date().toISOString()} (Concordium testnet, Base Sepolia)\n${lines.join('\n')}\n`);
    writeFileSync(`watchtower/${mode}.json`, `${JSON.stringify(reports, null, 2)}\n`);
    log(`\nsaved watchtower/${mode}.txt and watchtower/${mode}.json`);
  });
  const r = await lavra(mode === 'before' ? 'BEFORE the CIS-8 link' : 'AFTER the CIS-8 link');
  state[mode] = { verdict: r.verdict, checkedAt: r.checkedAt, checks: r.checks }; save();
  reports[`watchtower ${evm.address} base-agent ${state.base.agentId}`] = r;
  if (mode === 'before') {
    // Other real Base Sepolia agents: 1 and 100 have no CIS-8 link; 10961 is linked but its Concordium badge is invalid.
    const reg = (await import('../src/base.ts')).createEvmRegistry();
    for (const id of ['1', '100', '10961']) {
      const a = await reg.agent(84532, id).catch(() => null);
      if (!a) continue;
      const u = await checkAgent(a.owner, liveDeps(), { baseAgentId: id });
      reports[`base agent ${id} owner ${a.owner}`] = u;
      console.log(`  Base agent ${id} (owner ${a.owner}): ${u.verdict.toUpperCase()} - ${u.checks.find((c) => c.result !== 'pass')?.reason ?? ''}`);
    }
  }
} else if (mode === 'link') {
  if (!state.base?.agentId) throw new Error('run "base" first');
  if (!operator.privateKey) throw new Error('OPERATOR_PRIVATE_KEY is not set');
  const card = async (tokenId?: number) => (await mcp('build_agent_card', { name: meta.name, description: meta.description, version: meta.version, skills: [], agent_uri: `https://ajkadri.github.io/lavra-cards/watchtower/agent-card.json`, owner_account: owner, network: NETWORK, ...(tokenId === undefined ? {} : { token_id: tokenId }) })).agent_card_json as string;
  const host = async (body: string) => { const p = `watchtower/cards/${sha256(body)}.json`; return { url: (await publish({ [p]: body, 'watchtower/agent-card.json': body }, 'chore: publish Watchtower agent card'))[p], sha256: sha256(body) }; };
  state.ccd ??= {};
  if (state.ccd.tokenId === undefined) {
    const pre = state.ccd.preMint ?? await host(await card());
    state.ccd.preMint = pre; save();
    if (!state.ccd.registerTx) { state.ccd.registerTx = await submit(await mcp('build_register', { network: NETWORK, sender: owner, agent_uri: pre.url, metadata_hash_hex: pre.sha256 }), operator); save(); }
    for (let i = 0; i < 30 && state.ccd.tokenId === undefined; i++) {
      const mine = ((await mcp('agents_by_owner', { network: NETWORK, owner_account: owner })).agents ?? []).find((a: any) => a.agent_uri === pre.url);
      if (mine) state.ccd.tokenId = Number(mine.token_id); else await new Promise((r) => setTimeout(r, 3000));
    }
    if (state.ccd.tokenId === undefined) throw new Error('indexer has not shown the new agent yet; re-run "link"');
    state.ccd.tokenAddress = (await mcp('token_address', { contract_index: CIS8004.index, contract_subindex: 0, token_id: state.ccd.tokenId })).token_address; save();
  }
  if (!state.ccd.setUriTx) {
    const b = state.ccd.badgeCard ?? await host(await card(state.ccd.tokenId));
    state.ccd.badgeCard = b; save();
    state.ccd.setUriTx = await submit(await mcp('build_set_agent_uri', { network: NETWORK, sender: owner, token_id: state.ccd.tokenId, agent_uri: b.url, metadata_hash_hex: b.sha256 }), operator); save();
  }
  const uncompressed = { namespace: NS, key_type: 'secp256k1-uncompressed', public_key_hex: evm.publicKey.slice(2) };
  if (!state.ccd.cis8Tx) {
    const existing = await mcp('owner_of_key', { external_key: uncompressed, network: NETWORK });
    if (existing?.registration) throw new Error(`key already bound in CIS-8: ${JSON.stringify(existing)}`);
    const c = await mcp('build_cis8_canonical_bytes', { concordium_account: owner, external_namespace: NS, external_key_namespace: NS, external_key_type: uncompressed.key_type, external_public_key_hex: uncompressed.public_key_hex, proof_scheme: 'ethereum-personal-sign', network: NETWORK });
    const signature = await evm.signMessage({ message: { raw: `0x${c.bytes_hex}` } });
    state.ccd.cis8Tx = await submit(await mcp('build_cis8_register', { external_key: uncompressed, proof: { scheme: 'ethereum-personal-sign', signature_hex: signature.slice(2) }, sender: owner, network: NETWORK }), operator); save();
  }
  if (!state.ccd.setRefTx) {
    // CIS-8 stores the key compressed; the reference must use that form (bugs.md 14).
    const compressed = { namespace: NS, key_type: 'secp256k1-compressed', public_key_hex: (parseInt(evm.publicKey.slice(-1), 16) % 2 ? '03' : '02') + evm.publicKey.slice(4, 68) };
    const external_reference = { contract_address: { index: CIS8.index, subindex: CIS8.subindex }, kind: 'Cis8', key: compressed };
    state.ccd.setRefTx = await submit(await mcp('build_set_external_reference', { token_id: state.ccd.tokenId, external_reference, sender: owner, network: NETWORK }), operator); save();
  }
  const badge = await (await fetch(`${REST_URL}/check-badge/${state.ccd.tokenAddress}?network=${NETWORK}`)).json();
  console.log(`Concordium agent ${state.ccd.tokenId} (${state.ccd.tokenAddress}) badge valid: ${badge.badge_valid}`);
  for (const k of ['registerTx', 'setUriTx', 'cis8Tx', 'setRefTx']) console.log(`  ${k}: https://ccdexplorer.io/testnet/transaction/${state.ccd[k]}`);
} else {
  throw new Error('usage: watchtower.ts preview | base | before | link | after');
}
process.exit(0);
