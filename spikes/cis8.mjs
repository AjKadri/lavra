// Check 5: bind a throwaway EVM key to checker-owner in testnet CIS-8, per namespace, then resolve it.
// Each registration is simulated first; only accepted ones are submitted.
import { appendFileSync } from 'node:fs';
import { AccountAddress, ContractAddress, Parameter, ReceiveName } from '@concordium/web-sdk';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { call } from './mcp.mjs';
import { env, account, client, json } from './lib.mjs';
import { send } from './send.mjs';

const network = 'testnet';
const owner = account('CHECKER_OWNER').address;
let key = env.EVM_THROWAWAY_PRIVATE_KEY;
if (!key) { key = generatePrivateKey(); appendFileSync(new URL('../.env', import.meta.url), `EVM_THROWAWAY_PRIVATE_KEY=${key}\n`); }
const evm = privateKeyToAccount(key);
console.log('throwaway EVM address', evm.address);

for (const namespace of ['eip155:1', 'eip155:8453', 'eip155:84532']) {
  try {
    const external_key = { namespace, key_type: 'secp256k1-uncompressed', public_key_hex: evm.publicKey.slice(2) };
    const existing = await call('owner_of_key', { external_key, network });
    if (existing?.registration) { console.log(namespace, 'already registered', json(existing)); continue; }
    const c = await call('build_cis8_canonical_bytes', { concordium_account: owner, external_namespace: namespace, external_key_namespace: namespace,
      external_key_type: external_key.key_type, external_public_key_hex: external_key.public_key_hex, proof_scheme: 'ethereum-personal-sign', network });
    const signature = await evm.signMessage({ message: { raw: `0x${c.bytes_hex}` } });
    const built = await call('build_cis8_register', { external_key, proof: { scheme: 'ethereum-personal-sign', signature_hex: signature.slice(2) }, sender: owner, network });
    const sim = await client.invokeContract({ contract: ContractAddress.create(12801n, 0n), method: ReceiveName.fromString(built.receive_name),
      parameter: Parameter.fromHexString(built.parameter_hex), invoker: AccountAddress.fromBase58(owner) });
    if (sim.tag !== 'success') { console.log(namespace, 'REJECTED in simulation', json(sim.reason)); continue; }
    await send('CHECKER_OWNER', built);
    console.log(namespace, 'owner_of_key', json(await call('owner_of_key', { external_key, network })));
    console.log(namespace, 'agent_by_external_reference', json(await call('agent_by_external_reference', { network,
      external_reference: { contract_address: { index: 12801, subindex: 0 }, kind: 'Cis8', key: external_key } })));
  } catch (e) { console.log(namespace, 'ERROR', e.message.slice(0, 600)); }
}
console.log('Note: agent_by_external_reference stays null until the agent sets external_reference (setExternalReference).');
