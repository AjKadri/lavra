/** The registry node's latest block height, read through the registry MCP, so a result says how fresh the registry view was. */
import { NETWORK } from './config.ts';
import { Unavailable } from './errors.ts';
import type { McpCall } from './mcp.ts';
import type { RegistryBlock } from './types.ts';

export type ReadRegistryBlock = () => Promise<RegistryBlock>;

/**
 * Reads `network_status` (always with network "testnet"). A read younger than `maxAgeMs` is reused with its own
 * `readAt`, so a registry scan of 2,000 agents does not make 2,000 extra calls. Failures are never cached.
 */
export function createRegistryBlockReader(mcp: McpCall, { maxAgeMs = 10_000, now = Date.now } = {}): ReadRegistryBlock {
  let last: { at: number; value: Promise<RegistryBlock> } | null = null;
  return () => {
    if (last && now() - last.at < maxAgeMs) return last.value;
    const value = (async (): Promise<RegistryBlock> => {
      const status = await mcp('network_status', { network: NETWORK });
      const height = status?.latest_block_height;
      if (!Number.isSafeInteger(height) || height <= 0) throw new Unavailable('registry MCP', 'network_status returned no block height');
      return { height, readAt: new Date(now()).toISOString() };
    })();
    const entry = { at: now(), value };
    last = entry;
    value.catch(() => { if (last === entry) last = null; });
    return value;
  };
}
