import { INDEXER_URL, NETWORK, TIMEOUT_MS } from './config.ts';
import { Unavailable } from './errors.ts';
import { decodeEvent, type RegistryEvent } from './history.ts';

export type IndexerGet = (path: string, params: Record<string, string | number>) => Promise<any>;
export type HistoryEntry = RegistryEvent & { txHash: string; blockHeight: number; eventIndex: number };

export function createIndexer({ base = INDEXER_URL, timeoutMs = TIMEOUT_MS, fetchImpl = fetch } = {}): IndexerGet {
  return async (path, params) => {
    if (params.network !== NETWORK) {
      throw new Error(`refusing indexer call ${path}: network=${NETWORK} must be passed explicitly (got ${JSON.stringify(params.network)})`);
    }
    const url = new URL(path, base);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    let body: any;
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      body = await res.json();
    } catch (e) {
      throw new Unavailable('registry indexer', (e as Error).message);
    }
    if (body?.network !== NETWORK) throw new Unavailable('registry indexer', `answered for ${body?.network}, not ${NETWORK}`);
    return body;
  };
}

/** Decoded CIS-8004 history for one agent, oldest first. */
export async function agentHistory(tokenId: string, get: IndexerGet = createIndexer()): Promise<HistoryEntry[]> {
  const body = await get(`/agents/${encodeURIComponent(tokenId)}/history`, { network: NETWORK, limit: 500 });
  if (!Array.isArray(body.events)) throw new Unavailable('registry indexer', 'history reply has no events');
  return body.events.map((e: any) => {
    const decoded = decodeEvent(e.payload.raw_hex);
    return { ...decoded, txHash: e.tx_hash, blockHeight: e.block_height, eventIndex: e.event_index };
  });
}
