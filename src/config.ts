/** Everything is pinned to Concordium TESTNET. There is deliberately no network switch. */
export const NETWORK = 'testnet';
export const MCP_URL = 'https://agent-registry-mcp.concordium.com/mcp';
export const REST_URL = 'https://agent-registry-mcp.concordium.com/v1';
export const INDEXER_URL = 'https://agent-registry-indexer.concordium.com';
export const GRPC = { host: 'grpc.testnet.concordium.com', port: 20000 };
export const CIS8004 = { index: 12802, subindex: 0 };
export const CIS8 = { index: 12801, subindex: 0 };
export const GENESIS_HASH = '4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796';
export const CAIP2 = `ccd:${GENESIS_HASH.slice(0, 32)}`;
export const MCP_CACHE_TTL_MS = Number(process.env.LAVRA_CACHE_TTL_MS ?? 30_000);
export const TIMEOUT_MS = Number(process.env.LAVRA_TIMEOUT_MS ?? 15_000);

/** Chains whose ERC-8004 Identity Registry we read (read-only). */
export const EVM_CHAINS: Record<number, { rpc: string; registry: `0x${string}`; explorer: string; name: string }> = {
  84532: { name: 'Base Sepolia', rpc: 'https://sepolia.base.org', registry: '0x8004A818BFB912233c491871b3d84c89A494BD9e', explorer: 'https://sepolia.basescan.org' },
};
export const DEFAULT_EVM_CHAIN = 84532;

export const explorer = {
  tx: (h: string) => `https://ccdexplorer.io/testnet/transaction/${h}`,
  account: (a: string) => `https://ccdexplorer.io/testnet/account/${a}`,
  registry: `https://ccdexplorer.io/testnet/instance/${CIS8004.index}/0`,
  cis8: `https://ccdexplorer.io/testnet/instance/${CIS8.index}/0`,
};
