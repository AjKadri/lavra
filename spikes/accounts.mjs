import { ROLES, account, env, balance, client } from './lib.mjs';
import { ed25519 } from './verify-key.mjs';
for (const role of ROLES) {
  const a = account(role);
  const info = await client.getAccountInfo(a.accountAddress);
  const onChain = info.accountCredentials[0].value.contents.credentialPublicKeys.keys[0].verifyKey;
  console.log(role, a.address, await balance(a.address), 'CCD', 'keyMatches=', ed25519(env[`${role}_PRIVATE_KEY`]) === onChain, `https://ccdexplorer.io/testnet/account/${a.address}`);
}
