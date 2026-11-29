/** Pays an x402 endpoint once. Retries reuse the SAME signed payment, so a retry cannot charge twice. */
import { x402Client } from '@x402/core/client';
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from '@x402/core/http';
import { CONCORDIUM_TESTNET_CAIP2 as network } from '@x402/concordium';
import { ExactConcordiumScheme } from '@x402/concordium/exact/client';
import type { AccountAddress, AccountSigner } from '@concordium/web-sdk';

export async function preparePayment(url: string, payer: { accountAddress: AccountAddress.Type; signer: AccountSigner }, maxAmount: string) {
  const first = await fetch(url);
  const header = first.headers.get('payment-required');
  if (first.status !== 402 || !header) throw new Error(`expected 402 with PAYMENT-REQUIRED, got ${first.status}`);
  const required = decodePaymentRequiredHeader(header);
  const client = new x402Client().register(network, new ExactConcordiumScheme(payer));
  // Spend controls reject native CCD unless listed (see notes/bugs.md #12). Testnet only, capped.
  client.setSpendControls({ allowedAssets: [{ network, asset: 'CCD', maxAmountPerPayment: maxAmount }] });
  const payload = await client.createPaymentPayload(required);
  return { status: first.status, required, payload, signature: encodePaymentSignatureHeader(payload) };
}

export async function sendPayment(url: string, signature: string, idempotencyKey: string) {
  return fetch(url, { headers: { 'PAYMENT-SIGNATURE': signature, 'Idempotency-Key': idempotencyKey }, signal: AbortSignal.timeout(120_000) });
}
