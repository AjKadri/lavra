// Usage: node mcp.mjs <tool> '<json args>'
const url = 'https://agent-registry-mcp.concordium.com/mcp';
export async function call(name, args = {}) {
  const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(60000),
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  const j = await r.json();
  if (j.error) throw new Error(JSON.stringify(j.error));
  const text = j.result.content?.[0]?.text;
  if (j.result.isError) throw new Error(text);
  try { return JSON.parse(text); } catch { return text; }
}
if (process.argv[1]?.endsWith('mcp.mjs')) {
  const [, , name, args] = process.argv;
  console.log(JSON.stringify(await call(name, args ? JSON.parse(args) : {}), null, 2));
}
