export type Verdict = 'pass' | 'pass-with-warnings' | 'fail' | 'unknown';
/**
 * `not_anchored` = no metadata hash on chain, which is different from a mismatch.
 * `warning` = something the payer should know, which does not by itself refuse the agent.
 * `not_applicable` = the check had nothing to compare (for example no payTo was given). It never changes the verdict.
 */
export type CheckResult = 'pass' | 'warning' | 'fail' | 'unknown' | 'not_anchored' | 'not_applicable';

/** A machine-readable cause, so a client need not parse `reason`. Only set where a client has asked for one. */
export type ReasonCode = 'not_found';

export interface Check {
  id: 'agent_exists' | 'verified_owner' | 'active' | 'card_integrity' | 'resolution' | 'cis8_binding' | 'base_agent_ownership' | 'payment_destination' | 'second_opinion';
  result: CheckResult;
  reason: string;
  reasonCode?: ReasonCode;
  evidence: string | null;
}

export interface AgentRecord {
  token_id: string;
  token_address: string;
  owner_account: string;
  status: 'Active' | 'Revoked';
  agent_uri?: string | null;
  metadata_hash_hex?: string | null;
  agent_wallet?: string | null;
  external_reference?: { kind: string; contract_address: { index: number; subindex: number }; key?: ExternalKey } | null;
}

export interface ExternalKey {
  namespace: string;
  key_type: string;
  public_key_hex: string;
}

export interface RegistryBlock {
  height: number;
  readAt: string;
}

export interface Report {
  verdict: Verdict;
  checks: Check[];
  checkedAt: string;
  /** The registry node's latest block height just around the check, and when it was read. null if it could not be read. */
  registryBlock?: RegistryBlock | null;
  /** `not_found`: no agent has this token id. The verdict is still `fail`: never pay it. */
  reasonCode?: ReasonCode;
  network: 'testnet';
  input: string;
  agent?: { tokenId: string; tokenAddress: string; owner: string; wallet: string | null; cardSha256: string | null };
  crossChain?: CrossChain;
}

export interface CrossChain {
  evmAddress: string;
  chainId: number;
  matchLevel: 'full' | 'weaker' | 'none';
  bindings: { namespace: string; owner: string; status: string }[];
}
