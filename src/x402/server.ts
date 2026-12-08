/** An Express route behind x402 `exact` (Concordium testnet, sponsored), with our own in-process facilitator. */
import { createHash } from 'node:crypto';
import { decodePaymentSignatureHeader } from '@x402/core/http';
import { x402ResourceServer, type FacilitatorClient } from '@x402/core/server';
import { paymentMiddleware } from '@x402/express';
import { CONCORDIUM_TESTNET_CAIP2 as network } from '@x402/concordium';
import { ExactConcordiumScheme } from '@x402/concordium/exact/server';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { Store } from './store.ts';

export interface PaidAppOptions {
  facilitator: FacilitatorClient;
  payTo: string;
  amount: string; // microCCD
  store: Store;
  /** For payments whose finalization we did not see. */
  txStatus: (hash: string) => Promise<'paid' | 'failed' | 'unknown'>;
  /** The paid route. Default: the M0 test ping. */
  route?: PaidRoute;
}

export interface PaidRoute {
  /** Express path, e.g. /check/:agentRef/signed */
  path: string;
  description: string;
  /** Runs before the paywall: may refuse (rate limit, daily cap) without asking for payment. */
  before?: express.RequestHandler;
  handler: express.RequestHandler;
}

export const PAID_PATH = '/paid/ping';
const PING: PaidRoute = {
  path: PAID_PATH, description: 'Lavra x402 ping',
  handler: (_req, res) => { res.json({ ok: true, message: 'paid content from the Lavra x402 test endpoint', network: 'testnet' }); },
};

export const fingerprint = (paymentPayload: any) => createHash('sha256').update(JSON.stringify(paymentPayload?.payload?.signedTransaction ?? paymentPayload)).digest('hex');

export function createPaidApp({ facilitator, payTo, amount, store, txStatus, route = PING }: PaidAppOptions) {
  // Record what happens at settlement, because that is the moment money moves.
  const recording: FacilitatorClient = {
    getSupported: () => facilitator.getSupported(),
    verify: (p, r) => facilitator.verify(p, r),
    async settle(p, r) {
      const id = fingerprint(p);
      const result = await facilitator.settle(p, r); // a throw leaves the record in-flight: outcome unknown
      const record = store.get(id);
      if (record) {
        if (result.success) store.set(id, { ...record, state: 'pending', transaction: result.transaction, payer: result.payer ?? record.payer });
        else if (result.transaction) store.set(id, { ...record, state: 'pending', transaction: result.transaction });
        else store.delete(id); // never submitted: safe to try again
      }
      return result;
    },
  };

  const requirements = { scheme: 'exact', network, payTo, price: { asset: 'CCD', amount }, maxTimeoutSeconds: 300 } as const;
  const resourceServer = new x402ResourceServer(recording).register(network, new ExactConcordiumScheme());
  const paywall = paymentMiddleware({ [`GET ${route.path}`]: { accepts: requirements, description: route.description, mimeType: 'application/json' } }, resourceServer);

  const deliver = (res: Response, record: PaymentRecord) => {
    res.set('x-idempotent-replay', 'true').set('content-type', 'application/json; charset=utf-8');
    if (record.paymentResponse) res.set('PAYMENT-RESPONSE', record.paymentResponse);
    res.status(200).send(record.body ?? JSON.stringify({ ok: true, paid: record.transaction }));
  };
  type PaymentRecord = NonNullable<ReturnType<Store['get']>>;

  async function idempotency(req: Request, res: Response, next: NextFunction) {
    const header = req.get('payment-signature');
    if (!header) return paywall(req, res, next);
    let payload: any;
    try { payload = decodePaymentSignatureHeader(header); } catch { return paywall(req, res, next); }
    const id = fingerprint(payload);
    const resource = `${req.method} ${req.originalUrl}`;
    const key = req.get('idempotency-key') ?? null;

    const same = store.get(id);
    const byKey = !same && key ? store.findByKey(resource, key) : undefined;
    const existing = same ? ([id, same] as const) : byKey;
    if (existing) {
      const [existingId, record] = existing;
      if (record.resource !== resource) return res.status(409).json({ error: 'this payment was already used for another resource' });
      if (existingId !== id) {
        // A newly signed payment under an old key: do not settle it. Only the original payer may collect.
        const check = await facilitator.verify(payload, payload.accepted);
        if (!check.isValid || check.payer !== record.payer) return res.status(409).json({ error: 'idempotency key belongs to another payment' });
      }
      if (record.state === 'paid') return deliver(res, record);
      if (record.state === 'pending' && record.transaction) {
        const status = await txStatus(record.transaction);
        if (status === 'paid') { store.set(existingId, { ...record, state: 'paid' }); return deliver(res, { ...record, state: 'paid' }); }
        if (status === 'failed') { store.delete(existingId); return res.status(402).json({ error: 'the earlier payment failed on chain; request payment terms again', transaction: record.transaction }); }
      }
      return res.status(409).set('retry-after', '10').json({ error: 'payment is being settled or its outcome is unknown; do not pay again', transaction: record.transaction });
    }

    // Claim synchronously, so two concurrent copies cannot both settle.
    store.set(id, { state: 'in-flight', resource, payer: String(payload?.payload?.sender ?? ''), idempotencyKey: key, transaction: null, paymentResponse: null, body: null });

    let body = '';
    const end = res.end.bind(res);
    res.end = ((chunk?: any, ...rest: any[]) => {
      if (chunk && typeof chunk !== 'function') body += chunk.toString();
      return (end as any)(chunk, ...rest);
    }) as typeof res.end;
    res.on('finish', () => {
      const record = store.get(id);
      if (!record) return;
      const paymentResponse = res.getHeader('payment-response');
      if (res.statusCode === 200 && paymentResponse) store.set(id, { ...record, state: 'paid', body, paymentResponse: String(paymentResponse) });
      else if (record.state === 'in-flight' && res.statusCode === 402) store.delete(id); // rejected before settlement
    });
    return paywall(req, res, next);
  }

  const app = express();
  app.disable('x-powered-by');
  app.get(route.path, route.before ?? ((_q, _s, next) => next()), (req, res, next) => { idempotency(req, res, next).catch(next); }, route.handler);
  return app;
}
