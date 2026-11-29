import { MCP_CACHE_TTL_MS, MCP_URL, NETWORK, TIMEOUT_MS } from './config.ts';
import { Unavailable } from './errors.ts';

/** Pure off-chain encoding tools that take no network argument. Every other tool must be given one. */
const NETWORK_FREE = new Set(['parse_token_address', 'token_address']);

export type McpCall = (tool: string, args: Record<string, unknown>) => Promise<any>;

export function createMcp({ url = MCP_URL, ttlMs = MCP_CACHE_TTL_MS, timeoutMs = TIMEOUT_MS, fetchImpl = fetch, now = Date.now } = {}): McpCall {
  const cache = new Map<string, { at: number; value: Promise<unknown> }>();

  async function request(tool: string, args: Record<string, unknown>) {
    let body: any;
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      body = await res.json();
    } catch (e) {
      throw new Unavailable('registry MCP', `${tool}: ${(e as Error).message}`);
    }
    const text = body?.result?.content?.[0]?.text;
    if (body?.error || body?.result?.isError || typeof text !== 'string') {
      throw new Unavailable('registry MCP', `${tool}: ${JSON.stringify(body?.error ?? text ?? body).slice(0, 200)}`);
    }
    let value: any;
    try { value = JSON.parse(text); } catch { throw new Unavailable('registry MCP', `${tool}: reply is not JSON`); }
    if (value && typeof value === 'object' && 'network' in value && value.network !== NETWORK) {
      throw new Unavailable('registry MCP', `${tool}: answered for ${value.network}, not ${NETWORK}`);
    }
    return value;
  }

  return async (tool, args) => {
    if (!NETWORK_FREE.has(tool) && args.network !== NETWORK) {
      throw new Error(`refusing MCP call ${tool}: network "${NETWORK}" must be passed explicitly (got ${JSON.stringify(args.network)})`);
    }
    const key = `${tool}:${JSON.stringify(args)}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < ttlMs) return hit.value;
    const value = request(tool, args);
    cache.set(key, { at: now(), value });
    value.catch(() => cache.delete(key)); // never cache failures
    if (cache.size > 1000) cache.delete(cache.keys().next().value!);
    return value;
  };
}
