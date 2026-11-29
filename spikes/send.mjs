// Sign locally and submit a payload returned by an MCP build_* tool.
// Testnet only (the gRPC endpoint is fixed in lib.mjs). Private keys never leave this machine.
import { AccountAddress, CcdAmount, ContractAddress, Energy, Parameter, ReceiveName, Transaction } from '@concordium/web-sdk';
import { client, account, finalized, txLink, json } from './lib.mjs';

export async function send(role, built) {
  const a = account(role);
  const c = built.contract_address;
  if (![12802, 12801].includes(c.index) || built.network !== 'testnet') throw new Error(`refusing payload for ${built.network} <${c.index},${c.subindex}>`);
  const { nonce } = await client.getNextAccountNonce(a.accountAddress);
  const tx = Transaction.updateContract({
    amount: CcdAmount.zero(),
    address: ContractAddress.create(BigInt(c.index), BigInt(c.subindex)),
    receiveName: ReceiveName.fromString(built.receive_name),
    message: Parameter.fromHexString(built.parameter_hex),
  }, Energy.create(BigInt(built.suggested_energy ?? 30000)))
    .addMetadata({ sender: AccountAddress.fromBase58(a.address), nonce })
    .build();
  const hash = String(await client.sendTransaction(await Transaction.signAndFinalize(tx, a.signer)));
  const status = await finalized(hash);
  const summary = status.outcome.summary;
  console.log(built.receive_name, txLink(hash), summary.transactionType ?? summary.type);
  if (json(summary).includes('rejectReason')) throw new Error(`rejected: ${json(summary)}`);
  return { hash, summary };
}
