import { ConcordiumGRPCNodeClient, credentials } from '@concordium/web-sdk/nodejs';
import { ContractAddress } from '@concordium/web-sdk';
const c = new ConcordiumGRPCNodeClient('grpc.testnet.concordium.com', 20000, credentials.createSsl());
for (const i of [12802n, 12801n]) {
  const info = await c.getInstanceInfo(ContractAddress.create(i, 0n));
  console.log(`<${i},0>`, info.name.value ?? info.name, 'module', info.sourceModule.toString?.() ?? info.sourceModule.moduleRef, 'owner', info.owner.address ?? String(info.owner), 'entrypoints', info.methods.map((m) => m.value ?? m).join(','));
}
