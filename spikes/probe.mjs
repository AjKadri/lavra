import { call } from './mcp.mjs';
const network = 'testnet';
const total = (await call('list_agents', { network, limit: 1 })).total;
const recent = (await call('list_agents', { network, limit: 20, offset: total - 20 })).agents;
const early = (await call('list_agents', { network, limit: 20, offset: 12 })).agents;
console.log('total', total);
for (const a of [...early.slice(0, 5), ...recent.slice(-14)]) {
  const ta = (await call('token_address', { contract_index: 12802, contract_subindex: 0, token_id: a.token_id }));
  const addr = ta.token_address ?? ta;
  let v; try { v = await call('check_badge', { id: addr, network }); } catch (e) { v = { error: e.message.slice(0, 200) }; }
  let rest; try { const r = await fetch(`https://agent-registry-mcp.concordium.com/v1/check-badge/${addr}`, { signal: AbortSignal.timeout(30000) }); rest = r.status + ' ' + (await r.text()).slice(0, 120); } catch (e) { rest = e.message; }
  console.log(JSON.stringify({ id: a.token_id, addr, status: a.status, uri: a.agent_uri?.slice(0, 90), badge_valid: v.badge_valid ?? v.valid, issues: v.issues ?? v.error, rest: rest.slice(0, 60) }));
}
