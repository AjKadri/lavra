/** Read-only view of an ERC-8004 Identity Registry on an EVM chain. */
import { BaseError, ContractFunctionRevertedError, createPublicClient, http, parseAbi, zeroAddress } from 'viem';
import { EVM_CHAINS, TIMEOUT_MS } from './config.ts';
import { Unavailable } from './errors.ts';

const abi = parseAbi([
  'function ownerOf(uint256) view returns (address)',
  'function getAgentWallet(uint256) view returns (address)',
  'function balanceOf(address) view returns (uint256)',
]);

export interface EvmRegistry {
  agent(chainId: number, agentId: string): Promise<{ owner: string; wallet: string | null } | null>;
  balanceOf(chainId: number, address: `0x${string}`): Promise<bigint>;
}

export function createEvmRegistry({ timeoutMs = TIMEOUT_MS } = {}): EvmRegistry {
  const clients = new Map<number, ReturnType<typeof createPublicClient>>();
  async function client(chainId: number) {
    let c = clients.get(chainId);
    if (!c) {
      c = createPublicClient({ transport: http(EVM_CHAINS[chainId].rpc, { timeout: timeoutMs, retryCount: 2 }) });
      const actual = await c.getChainId();
      if (actual !== chainId) throw new Error(`RPC is chain ${actual}, expected ${chainId}`);
      clients.set(chainId, c);
    }
    return c;
  }
  const reverted = (e: unknown) => e instanceof BaseError && e.walk((x) => x instanceof ContractFunctionRevertedError) !== null;
  const unavailable = (chainId: number, e: unknown) => new Unavailable(`${EVM_CHAINS[chainId].name} RPC`, (e as Error).message.split('\n')[0]);

  return {
    async agent(chainId, agentId) {
      const args = [BigInt(agentId)] as const;
      const address = EVM_CHAINS[chainId].registry;
      try {
        const c = await client(chainId);
        const owner = await c.readContract({ address, abi, functionName: 'ownerOf', args });
        const wallet = await c.readContract({ address, abi, functionName: 'getAgentWallet', args });
        return { owner, wallet: wallet === zeroAddress ? null : wallet };
      } catch (e) {
        if (reverted(e)) return null; // no such agent
        throw unavailable(chainId, e);
      }
    },
    async balanceOf(chainId, holder) {
      try {
        const c = await client(chainId);
        return await c.readContract({ address: EVM_CHAINS[chainId].registry, abi, functionName: 'balanceOf', args: [holder] });
      } catch (e) { throw unavailable(chainId, e); }
    },
  };
}
