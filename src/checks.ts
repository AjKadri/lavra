/** The three M1 checks and the payment destination check. Pure functions over what was read, so every branch is testable. */
import { bareAccount } from './refs.ts';
import type { CardFetch } from './card.ts';
import { explorer, NETWORK, REST_URL } from './config.ts';
import type { AgentRecord, Check, Verdict } from './types.ts';

const badgeUrl = (a: AgentRecord) => `${REST_URL}/check-badge/${a.token_address}?network=${NETWORK}`;

export function activeCheck(a: AgentRecord): Check {
  const result = a.status === 'Active' ? 'pass' : a.status === 'Revoked' ? 'fail' : 'unknown';
  return { id: 'active', result, reason: `on-chain status is ${a.status}`, evidence: explorer.registry };
}

export function cardCheck(a: AgentRecord, card: CardFetch | null): Check {
  const id = 'card_integrity';
  const evidence = a.agent_uri ?? explorer.registry;
  const anchored = a.metadata_hash_hex?.toLowerCase() || null;
  if (!anchored) return { id, result: 'not_anchored', reason: 'no hash anchored: the agent has no metadata_hash on chain, so its card cannot be verified', evidence };
  if (!card) return { id, result: 'fail', reason: 'no agent_uri on chain: there is no card to match the anchored hash', evidence };
  if (card.kind === 'unavailable') return { id, result: 'unknown', reason: card.reason, evidence };
  if (card.kind === 'missing') return { id, result: 'fail', reason: card.reason, evidence };
  if (card.sha256 !== anchored) return { id, result: 'fail', reason: `card mismatch: served SHA-256 ${card.sha256} does not equal on-chain ${anchored}`, evidence };
  return { id, result: 'pass', reason: `served card SHA-256 equals on-chain metadata_hash ${anchored}`, evidence };
}

/** Issues about status, hash or fetching belong to the other checks. Everything else is about the badge itself. */
const NOT_BADGE_FIELDS = new Set(['status', 'metadata_hash', 'card_fetch', 'agent_uri']);
const REQUIRED_BADGE_FLAGS = ['badge_present', 'badge_well_formed', 'token_address_matches', 'owner_matches', 'contracts_match'];

export function badgeCheck(a: AgentRecord, card: CardFetch | null, badge: any): Check {
  const id = 'verified_owner';
  const evidence = badgeUrl(a);
  if (!card) return { id, result: 'fail', reason: 'no agent_uri on chain, so there is no card carrying a Concordium Badge', evidence };
  if (card.kind === 'unavailable') return { id, result: 'unknown', reason: card.reason, evidence };
  if (card.kind === 'missing') return { id, result: 'fail', reason: `no badge can be read: ${card.reason}`, evidence };
  if (!badge) return { id, result: 'unknown', reason: 'badge verifier gave no answer', evidence };
  if (badge.token_address !== a.token_address) return { id, result: 'unknown', reason: 'badge verifier answered about a different token', evidence };
  const flags = badge.checks ?? {};
  // The verifier fetches the card itself. If it saw something else than we did, we do not know.
  if (flags.card_fetched !== true) return { id, result: 'unknown', reason: 'badge verifier could not fetch the card that we could', evidence };
  if (badge.card_sha256 !== card.sha256) return { id, result: 'unknown', reason: 'card changed between our fetch and the badge verifier’s fetch', evidence };
  const errors = (badge.issues ?? []).filter((i: any) => i.severity === 'error' && !NOT_BADGE_FIELDS.has(i.field));
  const missingFlags = REQUIRED_BADGE_FLAGS.filter((f) => flags[f] !== true);
  if (errors.length || missingFlags.length) {
    const why = errors.length ? errors.map((i: any) => i.message + (i.actual ? ` (found ${i.actual})` : '')).join('; ') : `not satisfied: ${missingFlags.join(', ')}`;
    return { id, result: 'fail', reason: `badge invalid: ${why}`, evidence };
  }
  return { id, result: 'pass', reason: `Concordium Badge is well formed and matches owner ${a.owner_account}`, evidence };
}

/**
 * Check 4: does the money go to the wallet the agent registered? Always reported, so a caller can see the check exists:
 * without payTo it is `not_applicable` and never changes the verdict. A mismatch is a warning, not a failure:
 * some honest sellers collect on another account.
 */
export function paymentCheck(a: AgentRecord, payTo?: string): Check {
  const id = 'payment_destination';
  if (payTo === undefined) return { id, result: 'not_applicable', reason: 'no payTo given; pass ?payTo=<account> to compare it with the registered wallet', evidence: null };
  const evidence = explorer.account(payTo);
  const wallet = a.agent_wallet ? bareAccount(a.agent_wallet) ?? a.agent_wallet : null;
  if (!wallet) return { id, result: 'warning', reason: `possible payment redirection: payTo ${payTo} cannot be compared, the agent has no registered wallet (agentWallet) on chain`, evidence };
  if (wallet !== payTo) return { id, result: 'warning', reason: `possible payment redirection: payTo ${payTo} is not the agent's registered wallet ${wallet} (compared with agentWallet)`, evidence };
  return { id, result: 'pass', reason: `payTo ${payTo} matches the agent's registered wallet (agentWallet)`, evidence };
}

/** Any failure wins; otherwise anything not proven is unknown. `not_anchored` is a failure to verify. `not_applicable` is ignored. */
export function verdictOf(all: Check[]): Verdict {
  const checks = all.filter((c) => c.result !== 'not_applicable');
  if (checks.some((c) => c.result === 'fail' || c.result === 'not_anchored')) return 'fail';
  if (checks.length === 0 || checks.some((c) => c.result !== 'pass' && c.result !== 'warning')) return 'unknown';
  return checks.some((c) => c.result === 'warning') ? 'pass-with-warnings' : 'pass';
}
