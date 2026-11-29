// Check 5, last step: point agent 1566 at the CIS-8 binding, then resolve the agent from the EVM key. Testnet only.
import { privateKeyToAccount } from 'viem/accounts';
import { call } from './mcp.mjs';
import { env, account, json } from './lib.mjs';
import { send } from './send.mjs';

const network = 'testnet';
const evm = privateKeyToAccount(env.EVM_THROWAWAY_PRIVATE_KEY);
// CIS-8 stores the key compressed (33 bytes), so reference that form; also try a lookup with the uncompressed form.
const compressed = (parseInt(evm.publicKey.slice(-1), 16) % 2 ? '03' : '02') + evm.publicKey.slice(4, 68);
const key = { namespace: 'eip155:84532', key_type: 'secp256k1-compressed', public_key_hex: compressed };
const uncompressed = { ...key, key_type: 'secp256k1-uncompressed', public_key_hex: evm.publicKey.slice(2) };
const external_reference = { contract_address: { index: 12801, subindex: 0 }, kind: 'Cis8', key };
console.log('before', json(await call('agent_by_external_reference', { external_reference, network })));
await send('CHECKER_OWNER', await call('build_set_external_reference', { token_id: 1566, external_reference, sender: account('CHECKER_OWNER').address, network }));
console.log('agent_by_external_reference (compressed key)', json(await call('agent_by_external_reference', { external_reference, network })));
try { console.log('agent_by_external_reference (uncompressed key)', json(await call('agent_by_external_reference', { external_reference: { ...external_reference, key: uncompressed }, network }))); }
catch (e) { console.log('uncompressed lookup error', e.message.slice(0, 300)); }
console.log('agent_of', json(await call('agent_of', { token_id: 1566, network })));
const r = await (await fetch('https://agent-registry-mcp.concordium.com/v1/check-badge/JyP9UTG8HBSkuwSCgsUGy')).json();
console.log('badge still valid:', r.badge_valid, JSON.stringify(r.issues));
