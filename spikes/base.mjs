import { createPublicClient, http, parseAbi } from 'viem';
import { baseSepolia } from 'viem/chains';
const c = createPublicClient({ chain: baseSepolia, transport: http('https://sepolia.base.org', { retryCount: 5, retryDelay: 800 }) });
const address = '0x8004A818BFB912233c491871b3d84c89A494BD9e';
const abi = parseAbi(['function ownerOf(uint256) view returns (address)', 'function tokenURI(uint256) view returns (string)', 'function name() view returns (string)', 'function getAgentWallet(uint256) view returns (address)']);
const read = (functionName, args = []) => c.readContract({ address, abi, functionName, args });
const exists = async (i) => { try { await read('ownerOf', [BigInt(i)]); return true; } catch { return false; } };
console.log('chainId', await c.getChainId(), 'block', await c.getBlockNumber(), 'bytecode', (await c.getCode({ address }))?.length, 'name', await read('name'));
let lo = 1, hi = 2; while (await exists(hi)) { lo = hi; hi *= 2; }
while (hi - lo > 1) { const m = (lo + hi) >> 1; (await exists(m)) ? (lo = m) : (hi = m); }
console.log('highest agentId (binary search):', lo);
let found = 0;
for (let id = lo; id > 0 && found < 5; id -= 7) {
  let uri, owner; try { uri = await read('tokenURI', [BigInt(id)]); owner = await read('ownerOf', [BigInt(id)]); } catch { continue; }
  if (!/^https:\/\//.test(uri)) continue;
  let status, name; try { const r = await fetch(uri, { signal: AbortSignal.timeout(10000) }); status = r.status; if (!r.ok) continue; name = JSON.parse(await r.text()).name; } catch { continue; }
  found++; console.log(JSON.stringify({ agentId: id, owner, uri, status, name }));
}
