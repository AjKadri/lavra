export type Verdict = 'pass' | 'pass-with-warnings' | 'fail' | 'unknown';
/**
 * `not_anchored` = no metadata hash on chain, which is different from a mismatch.
 * `warning` = something the payer should know, which does not by itself refuse the agent.
 */
export type CheckResult = 'pass' | 'warning' | 'fail' | 'unknown' | 'not_anchored';

export interface Check {
  id: 'agent_exists' | 'verified_owner' | 'active' | 'card_integrity' | 'resolution' | 'cis8_binding' | 'base_agent_ownership' | 'payment_destination' | 'second_opinion';
  result: CheckResult;
  reason: string;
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

export interface Report {
  verdict: Verdict;
  checks: Check[];
  checkedAt: string;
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
