/** Sign locally and submit a registry payload returned by an MCP `build_*` tool. Testnet only. */
import { AccountAddress, buildBasicAccountSigner, CcdAmount, ContractAddress, Energy, Parameter, ReceiveName, Transaction, TransactionHash } from '@concordium/web-sdk';
import { ConcordiumGRPCNodeClient, credentials } from '@concordium/web-sdk/nodejs';
import { CIS8, CIS8004, explorer, GRPC, NETWORK } from './config.ts';

export async function submit(built: any, account: { address: string; privateKey: string }) {
  const c = built.contract_address;
  const known = [CIS8004, CIS8].some((k) => c.index === k.index && c.subindex === k.subindex);
  if (built.network !== NETWORK || !known) {
    throw new Error(`refusing payload for ${built.network} <${c.index},${c.subindex}>`);
  }
  const client = new ConcordiumGRPCNodeClient(GRPC.host, GRPC.port, credentials.createSsl());
  const sender = AccountAddress.fromBase58(account.address);
  const { nonce } = await client.getNextAccountNonce(sender);
  const tx = Transaction.updateContract({
    amount: CcdAmount.zero(),
    address: ContractAddress.create(BigInt(c.index), BigInt(c.subindex)),
    receiveName: ReceiveName.fromString(built.receive_name),
    message: Parameter.fromHexString(built.parameter_hex),
  }, Energy.create(BigInt(built.suggested_energy ?? 30000))).addMetadata({ sender, nonce }).build();
  const hash = String(await client.sendTransaction(await Transaction.signAndFinalize(tx, buildBasicAccountSigner(account.privateKey))));
  console.log(`${built.receive_name} submitted: ${explorer.tx(hash)}`);
  await client.waitForTransactionFinalization(TransactionHash.fromHexString(hash), 90_000);
  const status: any = await client.getBlockItemStatus(TransactionHash.fromHexString(hash));
  const summary = status.outcome.summary;
  if (summary.transactionType === 'failed' || summary.rejectReason) throw new Error(`transaction rejected on chain: ${explorer.tx(hash)}`);
  console.log(`${built.receive_name} finalized`);
  return hash;
}
