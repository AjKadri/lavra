export type Verdict = 'pass' | 'fail' | 'unknown';
/** `not_anchored` = no metadata hash on chain, which is different from a mismatch. */
export type CheckResult = 'pass' | 'fail' | 'unknown' | 'not_anchored';

export interface Check {
  id: 'agent_exists' | 'verified_owner' | 'active' | 'card_integrity' | 'resolution' | 'cis8_binding' | 'base_agent_ownership';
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
  agent?: { tokenId: string; tokenAddress: string; owner: string };
  crossChain?: CrossChain;
}

export interface CrossChain {
  evmAddress: string;
  chainId: number;
  matchLevel: 'full' | 'weaker' | 'none';
  bindings: { namespace: string; owner: string; status: string }[];
}
