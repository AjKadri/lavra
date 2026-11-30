import express from 'express';
import { pathToFileURL } from 'node:url';
import { checkAgent, type Deps, liveDeps } from './check.ts';
import { liveSecondOpinion } from './second-opinion-live.ts';
import { NETWORK } from './config.ts';
import { BadInput } from './errors.ts';

export function createApp(deps: Deps = liveDeps(), freshDeps: () => Deps = () => liveDeps({ fresh: true })) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/health', (_req, res) => { res.json({ ok: true, network: NETWORK }); });
  app.get('/check/:agentRef', async (req, res) => {
    const q = req.query;
    const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
    try {
      const options = { baseAgentId: text(q.baseAgent), chainId: q.chain ? Number(q.chain) : undefined, payTo: text(q.payTo), secondOpinion: q.secondOpinion === '1' };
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
  createApp({ ...liveDeps(), secondOpinion }, () => ({ ...liveDeps({ fresh: true }), secondOpinion })).listen(port, host, () => console.log(`lavra checker (${NETWORK}) on http://${host}:${port}${secondOpinion ? ', buying vet402 second opinions when asked' : ''}`));
}
