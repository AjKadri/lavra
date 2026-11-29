// Shared helpers. Loads ../.env without ever printing values.
import { readFileSync } from 'node:fs';
import { ConcordiumGRPCNodeClient, credentials } from '@concordium/web-sdk/nodejs';
import { AccountAddress, TransactionHash, buildBasicAccountSigner } from '@concordium/web-sdk';
export const env = Object.fromEntries(readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
export const client = new ConcordiumGRPCNodeClient('grpc.testnet.concordium.com', 20000, credentials.createSsl());
export const ROLES = ['PAYER', 'SPONSOR', 'CHECKER_OWNER', 'OPERATOR'];
export const account = (role) => ({ address: env[`${role}_ADDRESS`], accountAddress: AccountAddress.fromBase58(env[`${role}_ADDRESS`]), signer: buildBasicAccountSigner(env[`${role}_PRIVATE_KEY`]) });
export const balance = async (address) => Number((await client.getAccountInfo(AccountAddress.fromBase58(address))).accountAmount.microCcdAmount) / 1e6;
export const txLink = (h) => `https://ccdexplorer.io/testnet/transaction/${h}`;
export async function finalized(hash) {
  const h = typeof hash === 'string' ? TransactionHash.fromHexString(hash) : hash;
  await client.waitForTransactionFinalization(h, 90000);
  return client.getBlockItemStatus(h);
}
export const json = (v) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x), 2);
