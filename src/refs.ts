import { CAIP2, CIS8004, DEFAULT_EVM_CHAIN, EVM_CHAINS, NETWORK } from './config.ts';
import { BadInput } from './errors.ts';

export type AgentRef =
  | { kind: 'tokenId'; tokenId: string }
  | { kind: 'tokenAddress'; tokenAddress: string }
  | { kind: 'account'; account: string }
  | { kind: 'evm'; address: `0x${string}`; chainId: number; baseAgentId: string | null };

const B58 = '[1-9A-HJ-NP-Za-km-z]';
const TOKEN = new RegExp(`^${B58}{15,40}$`);
const ACCOUNT = new RegExp(`^${B58}{50}$`);

/**
 * A payTo or wallet as a bare account address. Accepts the CAIP-10 form agent cards publish (ccd:<testnet chain id>:<address>).
 * Returns null for anything else, including another chain.
 */
export function bareAccount(s: string): string | null {
  const bare = s.startsWith(`${CAIP2}:`) ? s.slice(CAIP2.length + 1) : s;
  return ACCOUNT.test(bare) ? bare : null;
}

/** Accepts a badge/token address (bare or CAIP-19), token id, did:ccd account, account, or EVM address. */
export function parseRef(input: string, { baseAgentId, chainId = DEFAULT_EVM_CHAIN }: { baseAgentId?: string; chainId?: number } = {}): AgentRef {
  const s = input.trim();
  if (!s || s.length > 200) throw new BadInput('empty or oversized agent reference');
  if (baseAgentId !== undefined && !/^\d{1,18}$/.test(baseAgentId)) throw new BadInput('base agent id must be a number');
  if (/^0x[0-9a-fA-F]{40}$/.test(s)) {
    if (!EVM_CHAINS[chainId]) throw new BadInput(`chain ${chainId} is not supported (supported: ${Object.keys(EVM_CHAINS).join(', ')})`);
    return { kind: 'evm', address: s as `0x${string}`, chainId, baseAgentId: baseAgentId ?? null };
  }
  if (/^\d{1,18}$/.test(s)) return { kind: 'tokenId', tokenId: BigInt(s).toString() };
  if (s.startsWith('did:ccd:')) {
    const m = s.match(new RegExp(`^did:ccd:${NETWORK}:acc:(${B58}{50})$`));
    if (!m) throw new BadInput(`only did:ccd:${NETWORK}:acc:<account> is supported`);
    return { kind: 'account', account: m[1] };
  }
  if (s.startsWith('ccd:')) {
    const [chain, ...rest] = s.split('/');
    if (chain !== CAIP2) throw new BadInput('not a Concordium testnet CAIP identifier');
    const m = rest.join('/').match(new RegExp(`^cis-2:(${B58}{15,40})$`));
    if (m) return { kind: 'tokenAddress', tokenAddress: m[1] };
    throw new BadInput(`expected ${CAIP2}/cis-2:<token address> for the registry <${CIS8004.index},0>`);
  }
  if (ACCOUNT.test(s)) return { kind: 'account', account: s };
  if (TOKEN.test(s)) return { kind: 'tokenAddress', tokenAddress: s };
  throw new BadInput('not a token address, token id, did:ccd account or EVM address');
}
