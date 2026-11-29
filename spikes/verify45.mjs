// Read-only: confirm check 4/5 transactions and simulate CIS-8 edge cases. Uses no wallet key.
import { AccountAddress, ContractAddress, Parameter, ReceiveName, TransactionHash } from '@concordium/web-sdk';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { call } from './mcp.mjs';
import { client, json } from './lib.mjs';
const network = 'testnet', owner = '36kPRW68sAnUx9HV949dTWNydj3dZSnMeE3aFZgFw54LQGGRUh';
for (const h of ['2a4513ea49c2674e740163db2a55ece14c73cd11689b0cbb53567661429ed086', 'ce64ebcaa96d9ac45aacf3f3f7399323d61fbfd43afdfc5cd0af2cc2f586a1ac', '3704593ced8a2adabe15be88715fa3c478eadea75448662ad15c3d45700feb66', '8c1ae2ef355344908d2ff4d53676c6b756ce717be01f296f903e2a15b1ebdfd5']) {
  const s = await client.getBlockItemStatus(TransactionHash.fromHexString(h)); const m = s.outcome.summary;
  console.log(h.slice(0, 8), s.status, m.type, m.transactionType, 'sender', m.sender.address, 'sponsor', m.sponsor ? json(m.sponsor) : '-', 'cost', String(m.cost?.microCcdAmount ?? m.cost), m.transfer ? `to ${m.transfer.to.address} ${m.transfer.amount.microCcdAmount}` : '');
}
const a = privateKeyToAccount(generatePrivateKey()), other = privateKeyToAccount(generatePrivateKey());
async function sim(label, namespace, { signer = a, signedNamespace = namespace, claimant = owner } = {}) {
  const key = { namespace, key_type: 'secp256k1-uncompressed', public_key_hex: a.publicKey.slice(2) };
  try {
    const c = await call('build_cis8_canonical_bytes', { concordium_account: claimant, external_namespace: signedNamespace, external_key_namespace: signedNamespace, external_key_type: key.key_type, external_public_key_hex: key.public_key_hex, proof_scheme: 'ethereum-personal-sign', network });
    const signature = await signer.signMessage({ message: { raw: `0x${c.bytes_hex}` } });
    const b = await call('build_cis8_register', { external_key: key, proof: { scheme: 'ethereum-personal-sign', signature_hex: signature.slice(2) }, sender: owner, network });
    const r = await client.invokeContract({ contract: ContractAddress.create(12801n, 0n), method: ReceiveName.fromString(b.receive_name), parameter: Parameter.fromHexString(b.parameter_hex), invoker: AccountAddress.fromBase58(owner) });
    console.log(label, '->', r.tag, r.tag === 'success' ? '' : json(r.reason));
  } catch (e) { console.log(label, '-> builder error', e.message.slice(0, 200)); }
}
await sim('valid proof, eip155:84532      ', 'eip155:84532');
await sim('signed by a different EVM key  ', 'eip155:84532', { signer: other });
await sim('signed for another namespace   ', 'eip155:8453', { signedNamespace: 'eip155:1' });
await sim('signed for another CCD account ', 'eip155:84532', { claimant: '3tm7e83tCuQ3c3hKgGKe5aiinS93DwSaxwnEM3iiK65yoa2fr4' });
await sim('namespace eip155:999999999     ', 'eip155:999999999');
await sim('namespace "banana"             ', 'banana');
