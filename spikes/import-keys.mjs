// Reads keys/{payer,sponsor,checker-owner,operator}.export (browser wallet account exports),
// checks each against testnet, and writes ../.env. Never prints a private key.
import { readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { ConcordiumGRPCNodeClient, credentials } from '@concordium/web-sdk/nodejs';
import { AccountAddress, buildBasicAccountSigner } from '@concordium/web-sdk';

const root = new URL('..', import.meta.url);
const client = new ConcordiumGRPCNodeClient('grpc.testnet.concordium.com', 20000, credentials.createSsl());
const roles = ['payer', 'sponsor', 'checker-owner', 'operator'];
const lines = [];
const seen = new Set();
for (const role of roles) {
  let file;
  try { file = JSON.parse(readFileSync(new URL(`keys/${role}.export`, root), 'utf8')); }
  catch (e) { console.log(`${role}: cannot read keys/${role}.export (${e.code ?? 'not valid JSON'})`); process.exitCode = 1; continue; }
  const v = file.value ?? file;
  const address = v.address;
  const key = v.accountKeys?.keys?.['0']?.keys?.['0'];
  if (!address || !key?.signKey) { console.log(`${role}: unexpected export format; top fields: ${Object.keys(file)}; value fields: ${Object.keys(v)}`); process.exitCode = 1; continue; }
  if (file.environment && file.environment !== 'testnet') { console.log(`${role}: REFUSED, export is for ${file.environment}, not testnet`); process.exitCode = 1; continue; }
  if (seen.has(address)) { console.log(`${role}: same address as another role`); process.exitCode = 1; continue; }
  seen.add(address);
  const info = await client.getAccountInfo(AccountAddress.fromBase58(address));
  const onChain = info.accountCredentials[0].value.contents.credentialPublicKeys.keys[0].verifyKey;
  buildBasicAccountSigner(key.signKey);
  if (key.verifyKey && key.verifyKey !== onChain) { console.log(`${role}: key does not match the on-chain account`); process.exitCode = 1; continue; }
  const prefix = role.toUpperCase().replace('-', '_');
  lines.push(`${prefix}_ADDRESS=${address}`, `${prefix}_PRIVATE_KEY=${key.signKey}`);
  console.log(`${role}: ok ${address} balance ${Number(info.accountAmount.microCcdAmount) / 1e6} CCD  https://ccdexplorer.io/testnet/account/${address}`);
}
if (!process.exitCode) {
  const env = new URL('.env', root);
  writeFileSync(env, lines.join('\n') + '\n', { mode: 0o600 }); chmodSync(env, 0o600);
  console.log('wrote .env (4 accounts). You can now delete the keys/ folder.');
}
