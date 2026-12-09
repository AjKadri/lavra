import { type CardFetch, createCardFetcher, type FetchCard } from './card.ts';
import { createCis8Reader, evmAddressOf, type ListRegistrations } from './cis8.ts';
import { createEvmRegistry, type EvmRegistry } from './base.ts';
import { activeCheck, badgeCheck, cardCheck, paymentCheck, verdictOf } from './checks.ts';
import { CIS8, CIS8004, EVM_CHAINS, explorer, INDEXER_URL, NETWORK, CAIP2 } from './config.ts';
import { BadInput, Unavailable } from './errors.ts';
import type { SecondOpinion } from './second-opinion.ts';
import { VET402 } from './second-opinion.ts';
import { createMcp, type McpCall } from './mcp.ts';
import { createRegistryBlockReader, type ReadRegistryBlock } from './registry-block.ts';
import { type AgentRef, parseRef, bareAccount } from './refs.ts';
import type { AgentRecord, Check, CrossChain, Report } from './types.ts';

export interface Deps {
  mcp: McpCall;
  fetchCard: FetchCard;
  registrations: ListRegistrations;
  evm: EvmRegistry;
  secondOpinion?: SecondOpinion;
  /** Reads the registry's latest block height for the report. Optional: without it the report says null. */
  registryBlock?: ReadRegistryBlock;
}

/** `fresh` skips the registry cache: use it for the re-check right before money moves. */
export const liveDeps = ({ fresh = false } = {}): Deps => ({
  mcp: createMcp(fresh ? { ttlMs: 0 } : {}),
  fetchCard: createCardFetcher(),
  registrations: createCis8Reader(),
  evm: createEvmRegistry(),
  // Its own uncached client: the height must be read now, not served from the 30 s cache.
  registryBlock: createRegistryBlockReader(createMcp({ ttlMs: 0 }), { maxAgeMs: fresh ? 0 : 10_000 }),
});

export interface CheckOptions {
  baseAgentId?: string;
  chainId?: number;
  /** The account the caller is about to pay. Adds the payment destination check. */
  payTo?: string;
  /** The caller is considering paying this seller: include what vet402 has on it. */
  secondOpinion?: boolean;
  /** The caller may make the checker spend on a paid verdict. */
  mayBuy?: boolean;
}

/** One verdict for one agent. Throws BadInput for references we cannot interpret; never throws for outages. */
export async function checkAgent(input: string, deps: Deps, options: CheckOptions = {}): Promise<Report> {
  const ref = parseRef(input, options);
  const payTo = options.payTo === undefined ? undefined : bareAccount(options.payTo);
  if (payTo === null) throw new BadInput(`payTo must be a Concordium testnet account address, bare or as ${CAIP2}:<address>`);
  const report: Report = { verdict: 'unknown', checks: [], checkedAt: new Date().toISOString(), registryBlock: null, network: NETWORK, input };
  // Read alongside the checks; if it fails the report says null. It never changes a verdict.
  const block = (deps.registryBlock?.() ?? Promise.resolve(null)).catch(() => null);
  try {
    if (ref.kind === 'evm') await checkEvm(ref, deps, report, payTo);
    else {
      const tokenId = await resolveTokenId(ref, deps, report);
      if (tokenId !== null) await checkToken(tokenId, deps, report, payTo);
    }
    report.verdict = verdictOf(report.checks);
  } catch (e) {
    if (e instanceof BadInput) throw e;
    const reason = e instanceof Unavailable ? e.message : `checker error: ${(e as Error).message}`;
    report.checks.push({ id: 'resolution', result: 'unknown', reason, evidence: null });
    // A failure already proven stays a failure; nothing can become a pass.
    report.verdict = verdictOf(report.checks) === 'fail' ? 'fail' : 'unknown';
  }
  report.registryBlock = await block;
  if (options.secondOpinion) await addSecondOpinion(deps, report, options.mayBuy === true);
  return report;
}

/** Only for an agent that would otherwise be approved: nothing to add about a refused one. */
async function addSecondOpinion(deps: Deps, report: Report, mayBuy: boolean): Promise<void> {
  if (!report.agent || report.agent.tokenId === VET402.agentId) return;
  if (report.verdict !== 'pass' && report.verdict !== 'pass-with-warnings') return;
  report.checks.push(deps.secondOpinion
    ? await deps.secondOpinion(report.agent.owner, { mayBuy })
    : { id: 'second_opinion', result: 'unknown', reason: 'a second opinion was requested but this checker has none configured', evidence: null });
  report.verdict = verdictOf(report.checks);
}

async function resolveTokenId(ref: Exclude<AgentRef, { kind: 'evm' }>, deps: Deps, report: Report): Promise<string | null> {
  if (ref.kind === 'tokenId') return ref.tokenId;
  if (ref.kind === 'tokenAddress') {
    let parsed: any;
    try { parsed = await deps.mcp('parse_token_address', { token_address: ref.tokenAddress }); }
    catch (e) {
      // The parser rejecting the string is an input problem; the parser being unreachable is not.
      if (e instanceof Unavailable && /checksum|invalid|decode|base58/i.test(e.message)) throw new BadInput('not a valid token address');
      throw e;
    }
    const index = Number(parsed.contract_index ?? parsed.contract?.index);
    const subindex = Number(parsed.contract_subindex ?? parsed.contract?.subindex);
    const tokenId = parsed.token_id_u64 ?? parsed.token_id;
    if (index !== CIS8004.index || subindex !== CIS8004.subindex) {
      report.checks.push({ id: 'agent_exists', result: 'fail', reason: `token belongs to contract <${index},${subindex}>, not the testnet agent registry <${CIS8004.index},0>`, evidence: explorer.registry });
      return null;
    }
    if (tokenId === undefined || tokenId === null) throw new BadInput('token address does not hold a registry token id');
    return String(tokenId);
  }
  // agents_by_owner is indexer-backed: if the indexer is down this throws and the verdict is unknown.
  const mine = (await deps.mcp('agents_by_owner', { network: NETWORK, owner_account: ref.account })).agents;
  if (!Array.isArray(mine)) throw new Unavailable('registry indexer', 'agents_by_owner returned no list');
  if (mine.length === 1) return String(mine[0].token_id);
  report.checks.push(mine.length === 0
    ? { id: 'agent_exists', result: 'fail', reason: 'this account owns no agent in the testnet registry', evidence: explorer.account(ref.account) }
    : { id: 'resolution', result: 'unknown', reason: `account owns ${mine.length} agents (token ids ${mine.map((a: any) => a.token_id).join(', ')}); check one of them`, evidence: explorer.account(ref.account) });
  return null;
}

async function readAgent(tokenId: string, deps: Deps): Promise<AgentRecord | null> {
  const record = await deps.mcp('agent_of', { network: NETWORK, token_id: tokenId });
  if (record === null) return null;
  if (String(record.token_id) !== tokenId || !record.status || !record.owner_account) throw new Unavailable('registry MCP', 'agent_of returned an unexpected record');
  return record;
}

async function checkToken(tokenId: string, deps: Deps, report: Report, payTo?: string): Promise<AgentRecord | null> {
  const agent = await readAgent(tokenId, deps);
  if (!agent) {
    report.checks.push({ id: 'agent_exists', result: 'fail', reasonCode: 'not_found', reason: `no agent with token id ${tokenId} in the testnet CIS-8004 registry`, evidence: explorer.registry });
    report.reasonCode = 'not_found';
    return null;
  }
  report.agent = { tokenId, tokenAddress: agent.token_address, owner: agent.owner_account, wallet: agent.agent_wallet ?? null, cardSha256: null };
  const status = activeCheck(agent);
  status.evidence = `${INDEXER_URL}/agents/${tokenId}/history?network=${NETWORK}`;

  const card: CardFetch | null = agent.agent_uri ? await deps.fetchCard(agent.agent_uri) : null;
  if (card?.kind === 'ok') report.agent.cardSha256 = card.sha256;
  let badge: any = null;
  let badgeError: string | null = null;
  if (card?.kind === 'ok') {
    try { badge = await deps.mcp('check_badge', { network: NETWORK, id: agent.token_address }); }
    catch (e) { badgeError = (e as Error).message; }
  }
  const owner = badgeCheck(agent, card, badge);
  if (badgeError) owner.reason = badgeError;
  report.checks.push(owner, status, cardCheck(agent, card));
  report.checks.push(paymentCheck(agent, payTo));
  return agent;
}

async function checkEvm(ref: Extract<AgentRef, { kind: 'evm' }>, deps: Deps, report: Report, payTo?: string): Promise<void> {
  const wanted = ref.address.toLowerCase();
  const bindings = (await deps.registrations()).filter((r) => evmAddressOf(r.key)?.toLowerCase() === wanted);
  const active = bindings.filter((r) => r.status === 'Active');
  const cross: CrossChain = { evmAddress: ref.address, chainId: ref.chainId, matchLevel: 'none', bindings: bindings.map((r) => ({ namespace: r.key.namespace, owner: r.owner, status: r.status })) };
  report.crossChain = cross;
  if (active.length === 0) {
    report.checks.push({ id: 'cis8_binding', result: 'fail', reason: bindings.length ? 'the CIS-8 binding for this key was revoked' : 'no CIS-8 binding: no verified Concordium owner is linked to this EVM key', evidence: explorer.cis8 });
    return;
  }

  // An agent counts only if it points at the key AND the same account owns both the agent and the binding.
  const exact = `eip155:${ref.chainId}`;
  const ordered = [...active].sort((a, b) => Number(b.key.namespace === exact) - Number(a.key.namespace === exact));
  const matches: { tokenId: string; namespace: string }[] = [];
  for (const reg of ordered) {
    const found = await deps.mcp('agent_by_external_reference', { network: NETWORK, external_reference: { contract_address: CIS8, kind: 'Cis8', key: reg.key } });
    if (found && found.owner_account === reg.owner && !matches.some((m) => m.tokenId === String(found.token_id))) {
      matches.push({ tokenId: String(found.token_id), namespace: reg.key.namespace });
    }
  }
  if (matches.length === 0) {
    report.checks.push({ id: 'cis8_binding', result: 'fail', reason: 'key is bound to a Concordium account, but no agent owned by that account references it', evidence: explorer.cis8 });
    return;
  }
  if (matches.length > 1) {
    report.checks.push({ id: 'resolution', result: 'unknown', reason: `key resolves to several agents (token ids ${matches.map((m) => m.tokenId).join(', ')}); check one by token id`, evidence: explorer.cis8 });
    return;
  }

  const [match] = matches;
  const anyExact = active.some((r) => r.key.namespace === exact);
  cross.matchLevel = anyExact ? 'full' : 'weaker';
  report.checks.push({
    id: 'cis8_binding', result: 'pass', evidence: explorer.cis8,
    reason: cross.matchLevel === 'full'
      ? `full match: key bound under ${exact} resolves to agent ${match.tokenId}`
      : `weaker match: key bound under ${match.namespace}, not ${exact}; resolves to agent ${match.tokenId}`,
  });
  await checkToken(match.tokenId, deps, report, payTo);
  report.checks.push(await baseOwnership(ref, deps));
}

/** CIS-8 proves control of a key only. Whether that key is the Base agent's owner or wallet is checked on Base. */
async function baseOwnership(ref: Extract<AgentRef, { kind: 'evm' }>, deps: Deps): Promise<Check> {
  const id = 'base_agent_ownership';
  const chain = EVM_CHAINS[ref.chainId];
  const evidence = `${chain.explorer}/address/${chain.registry}`;
  const wanted = ref.address.toLowerCase();
  try {
    if (ref.baseAgentId !== null) {
      const agent = await deps.evm.agent(ref.chainId, ref.baseAgentId);
      if (!agent) return { id, result: 'fail', reason: `no agent ${ref.baseAgentId} in the ${chain.name} registry`, evidence };
      const role = agent.owner.toLowerCase() === wanted ? 'ownerOf' : agent.wallet?.toLowerCase() === wanted ? 'agent wallet' : null;
      return role
        ? { id, result: 'pass', reason: `key is the ${role} of ${chain.name} agent ${ref.baseAgentId}`, evidence }
        : { id, result: 'fail', reason: `key is neither ownerOf nor agent wallet of ${chain.name} agent ${ref.baseAgentId}`, evidence };
    }
    const held = await deps.evm.balanceOf(ref.chainId, ref.address);
    return held > 0n
      ? { id, result: 'pass', reason: `key is ownerOf ${held} agent(s) in the ${chain.name} registry`, evidence }
      : { id, result: 'unknown', reason: `key owns no agent on ${chain.name}; agent-wallet roles cannot be searched by address, so pass the Base agent id`, evidence };
  } catch (e) {
    if (!(e instanceof Unavailable)) throw e;
    return { id, result: 'unknown', reason: e.message, evidence };
  }
}
