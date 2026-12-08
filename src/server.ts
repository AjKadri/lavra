import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import { pathToFileURL } from 'node:url';
import { checkAgent, type Deps, liveDeps } from './check.ts';
import { liveSecondOpinion } from './second-opinion-live.ts';
import { NETWORK } from './config.ts';
import { BadInput } from './errors.ts';
import { callerOf, trustedPeers } from './client-ip.ts';
import { type HistoryStore, openHistory } from './history-store.ts';
import { readSecret } from './secrets.ts';
import { agentHistory } from './indexer.ts';
import { runScan, scanHistory, scanRunning, scanSummary } from './scan.ts';
import { appPage, landingPage, scanPage } from './web.ts';

export interface ServerOptions {
  /** Callers presenting this bearer token may make the checker spend on a paid second opinion. */
  buyToken?: string;
  /** Requests per minute per public client; 0 turns the limit off. Local requests are never limited. */
  perMinute?: number;
  /** Peers whose X-Forwarded-For is believed (see client-ip.ts). */
  trustedPeer?: (peer: string) => boolean;
  history?: HistoryStore;
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function createApp(deps: Deps = liveDeps(), freshDeps: () => Deps = () => liveDeps({ fresh: true }),
  { buyToken, perMinute = 30, trustedPeer = trustedPeers(), history }: ServerOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  const hits = new Map<string, number>();
  let window = 0;
  const limited = (key: string) => {
    const minute = Math.floor(Date.now() / 60_000);
    if (minute !== window) { window = minute; hits.clear(); }
    const n = (hits.get(key) ?? 0) + 1;
    hits.set(key, n);
    return n > perMinute;
  };
  app.get('/health', (_req, res) => { res.json({ ok: true, network: NETWORK }); });
  const html = (res: express.Response, body: string) => res.set('cache-control', 'no-cache').type('html').send(body);
  const emptySummary = () => ({ network: 'testnet' as const, scan: null, running: scanRunning(), verdicts: {}, reasons: [], previous: null, changes: [] });
  const summary = () => (history ? scanSummary(history.db) : emptySummary());
  app.get('/', (_req, res) => html(res, landingPage(summary())));
  app.get('/app', (_req, res) => html(res, appPage()));
  app.get('/scan', (_req, res) => html(res, scanPage(summary())));
  app.get('/scan.json', (_req, res) => { res.json(summary()); });
  const gate = (req: express.Request, res: express.Response) => {
    const caller = callerOf(req.socket.remoteAddress, req.headers['x-forwarded-for'], trustedPeer);
    if (perMinute > 0 && !caller.local && limited(caller.key)) {
      res.status(429).set('retry-after', '60').json({ error: 'too many requests; try again in a minute', network: NETWORK });
      return false;
    }
    return true;
  };
  app.get('/events/:tokenId', async (req, res) => {
    if (!/^\d{1,18}$/.test(req.params.tokenId)) { res.status(400).json({ error: 'token id must be a number', network: NETWORK }); return; }
    if (!gate(req, res)) return;
    try { res.json({ network: NETWORK, tokenId: req.params.tokenId, events: await agentHistory(req.params.tokenId) }); }
    catch (e) { res.status(503).json({ network: NETWORK, error: (e as Error).message }); }
  });
  app.get('/check/:agentRef', async (req, res) => {
    const header = req.get('authorization');
    if (header !== undefined && !(buyToken && same(header, `Bearer ${buyToken}`))) {
      res.status(401).json({ error: 'invalid token: paid second opinions need the checker token; free checks need no header', network: NETWORK });
      return;
    }
    const authorised = header !== undefined;
    const caller = callerOf(req.socket.remoteAddress, req.headers['x-forwarded-for'], trustedPeer);
    if (perMinute > 0 && !authorised && !caller.local && limited(caller.key)) {
      res.status(429).set('retry-after', '60').json({ error: 'too many checks; try again in a minute', network: NETWORK });
      return;
    }
    const q = req.query;
    const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
    try {
      const options = { baseAgentId: text(q.baseAgent), chainId: q.chain ? Number(q.chain) : undefined, payTo: text(q.payTo), secondOpinion: q.secondOpinion === '1', mayBuy: authorised };
      const report = await checkAgent(req.params.agentRef, q.fresh === '1' ? freshDeps() : deps, options);
      try { history?.record(report); } catch (e) { console.error('history not recorded:', (e as Error).message); }
      res.json(report);
    } catch (e) {
      if (e instanceof BadInput) { res.status(400).json({ error: e.message, network: NETWORK }); return; }
      console.error(e);
      res.status(500).json({ verdict: 'unknown', error: 'internal error', network: NETWORK });
    }
  });
  app.get('/history/:tokenId', (req, res) => {
    if (!/^\d{1,18}$/.test(req.params.tokenId)) { res.status(400).json({ error: 'token id must be a number', network: NETWORK }); return; }
    res.json({ network: NETWORK, tokenId: req.params.tokenId, checks: history?.recent(req.params.tokenId) ?? [], scans: history ? scanHistory(history.db, req.params.tokenId) : [] });
  });
  return app;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? '127.0.0.1';
  const dataDir = process.env.LAVRA_DATA_DIR || 'data';
  const key = readSecret('checker_key');
  const buyToken = readSecret('lavra_token');
  const secondOpinion = liveSecondOpinion({ address: process.env.CHECKER_OWNER_ADDRESS, key, ledgerDir: `${dataDir}/second-opinion` });
  const history = openHistory(`${dataDir}/lavra.sqlite`);
  const spends = Boolean(buyToken && key && process.env.CHECKER_OWNER_ADDRESS);
  createApp({ ...liveDeps(), secondOpinion }, () => ({ ...liveDeps({ fresh: true }), secondOpinion }),
    { buyToken, perMinute: Number(process.env.LAVRA_RATE_PER_MINUTE ?? 30), history })
    .listen(port, host, () => console.log(`lavra checker (${NETWORK}) on http://${host}:${port}; data in ${dataDir}; ${spends ? 'may buy vet402 verdicts for token holders' : 'never spends'}`));
  // Background registry scan: never on a request path. Starts a minute after boot if the last one is older than the interval.
  const everyHours = Number(process.env.LAVRA_SCAN_EVERY_HOURS ?? 24);
  if (everyHours > 0) {
    const due = () => {
      const last = scanSummary(history.db).scan?.finishedAt;
      if (scanRunning() || (last && Date.now() - Date.parse(last) < everyHours * 3_600_000)) return;
      runScan(history.db, liveDeps()).catch((e) => console.error('scan failed:', (e as Error).message));
    };
    setTimeout(due, 60_000).unref();
    setInterval(due, 3_600_000).unref();
  }
}
