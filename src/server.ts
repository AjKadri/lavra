import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import { pathToFileURL } from 'node:url';
import { checkAgent, type Deps, liveDeps } from './check.ts';
import { liveSecondOpinion } from './second-opinion-live.ts';
import { NETWORK } from './config.ts';
import { BadInput } from './errors.ts';

export interface ServerOptions {
  /** Callers presenting this bearer token may make the checker spend on a paid second opinion. */
  buyToken?: string;
  /** Requests per minute per address; 0 turns the limit off. */
  perMinute?: number;
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** A public address is limited; a loopback one serves only this machine, which checks many agents at once. */
export const defaultPerMinute = (host: string, configured?: string) =>
  configured !== undefined ? Number(configured) : ['127.0.0.1', 'localhost', '::1'].includes(host) ? 0 : 30;

export function createApp(deps: Deps = liveDeps(), freshDeps: () => Deps = () => liveDeps({ fresh: true }), { buyToken, perMinute = 0 }: ServerOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // one hosting proxy in front: use the caller's address for the limit
  const hits = new Map<string, number>();
  let window = 0;
  const trusted = (header: string | undefined) => Boolean(buyToken && header && same(header, `Bearer ${buyToken}`));
  app.get('/health', (_req, res) => { res.json({ ok: true, network: NETWORK }); });
  app.get('/check/:agentRef', async (req, res) => {
    const authorised = trusted(req.get('authorization'));
    if (perMinute > 0 && !authorised) {
      const minute = Math.floor(Date.now() / 60_000);
      if (minute !== window) { window = minute; hits.clear(); }
      const n = (hits.get(req.ip ?? '') ?? 0) + 1;
      hits.set(req.ip ?? '', n);
      if (n > perMinute) { res.status(429).set('retry-after', '60').json({ error: 'too many checks; try again in a minute', network: NETWORK }); return; }
    }
    const q = req.query;
    const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
    try {
      const options = { baseAgentId: text(q.baseAgent), chainId: q.chain ? Number(q.chain) : undefined, payTo: text(q.payTo), secondOpinion: q.secondOpinion === '1', mayBuy: authorised };
      res.json(await checkAgent(req.params.agentRef, q.fresh === '1' ? freshDeps() : deps, options));
    } catch (e) {
      if (e instanceof BadInput) { res.status(400).json({ error: e.message, network: NETWORK }); return; }
      console.error(e);
      res.status(500).json({ verdict: 'unknown', error: 'internal error', network: NETWORK });
    }
  });
  return app;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? '127.0.0.1';
  const secondOpinion = liveSecondOpinion();
  const buyToken = process.env.LAVRA_BUY_TOKEN || undefined;
  createApp({ ...liveDeps(), secondOpinion }, () => ({ ...liveDeps({ fresh: true }), secondOpinion }), { buyToken, perMinute: defaultPerMinute(host, process.env.LAVRA_RATE_PER_MINUTE) })
    .listen(port, host, () => console.log(`lavra checker (${NETWORK}) on http://${host}:${port}${buyToken && process.env.CHECKER_OWNER_PRIVATE_KEY ? ', may buy vet402 verdicts for token holders' : ', never spends'}`));
}
