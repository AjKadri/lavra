/** The public pages: a landing page, /app (paste any agent, get the full report) and /scan. Plain HTML, no build step. */
import type { ScanSummary } from './scan.ts';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const CSS = `
:root{--bg:#fbfaf7;--fg:#1d1d1b;--muted:#6b6a65;--line:#e4e1d8;--card:#fff;--pass:#1f7a4d;--warn:#9a6a00;--fail:#b3261e;--unk:#5f5f6b;--accent:#2b4c7e}
@media (prefers-color-scheme:dark){:root{--bg:#141413;--fg:#ecebe6;--muted:#a3a29b;--line:#2c2b28;--card:#1c1c1a;--pass:#5cc48f;--warn:#e0b24f;--fail:#f08a80;--unk:#b2b2bd;--accent:#8fb1e6}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:860px;margin:0 auto;padding:32px 20px 64px}a{color:var(--accent)}
nav{display:flex;gap:18px;align-items:baseline;margin-bottom:28px}nav b{font-size:19px;margin-right:auto}
h1{font-size:34px;line-height:1.2;margin:8px 0 12px}h2{font-size:20px;margin:36px 0 10px}p{margin:8px 0}
.lede{font-size:19px;color:var(--muted);max-width:640px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}
.box{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px}
.box h3{margin:0 0 4px;font-size:16px}.muted{color:var(--muted)}.small{font-size:14px}
code,.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;word-break:break-all}
form{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0}input{flex:1;min-width:240px;font:inherit;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--fg)}
button{font:inherit;padding:10px 18px;border-radius:8px;border:0;background:var(--accent);color:#fff;cursor:pointer}
.v{display:inline-block;font-weight:600;padding:2px 10px;border-radius:99px;border:1px solid currentColor;font-size:14px}
.pass{color:var(--pass)}.pass-with-warnings,.warning{color:var(--warn)}.fail,.not_anchored{color:var(--fail)}.unknown{color:var(--unk)}.not_applicable{color:var(--muted)}
table{width:100%;border-collapse:collapse;font-size:14px}td,th{text-align:left;padding:8px 6px;border-top:1px solid var(--line);vertical-align:top}th{color:var(--muted);font-weight:500}
.ex a{margin-right:14px;white-space:nowrap}footer{margin-top:48px;color:var(--muted);font-size:14px}`;

const page = (title: string, body: string, script = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<meta name="description" content="Lavra: a trust check AI agents run before they pay each other. Concordium testnet.">
<style>${CSS}</style></head><body><main>
<nav><b>Lavra</b><a href="/">About</a><a href="/app">Check an agent</a><a href="/scan">Registry scan</a><a href="https://github.com/AjKadri/lavra">Code</a></nav>
${body}
<footer>Concordium <b>testnet</b> only. Lavra reads public surfaces (registry, badge, card); it cannot see inside an agent.
A pass is a statement about now. Built by AJ Sidemen for the Concordium Trusted Agents Hackathon.</footer>
</main>${script ? `<script>${script}</script>` : ''}</body></html>`;

export const EXAMPLES: [string, string][] = [
  ['1566', 'healthy: pass'],
  ['1486', 'card edited after anchoring: fail'],
  ['1515', 'revoked: fail'],
  ['1454', "carries another agent's badge: fail"],
  ['1480?payTo=34hyqL9dYjS1rnLfacRKVFPTZouPACo2waETtVqiVjFuRDpFJc', 'pays to another account: pass with warnings'],
  ['0xc432253393c5DD8DE7912B91a91F1538b0b2a86a', 'an EVM key linked through CIS-8'],
];
const exampleLinks = () => EXAMPLES.map(([ref, what]) => {
  const [agent, query] = ref.split('?');
  return `<a href="/app?agent=${encodeURIComponent(agent)}${query ? `&${query}` : ''}">${esc(agent.length > 12 ? agent.slice(0, 10) + '…' : agent)}</a><span class="muted small">${esc(what)}</span>`;
}).map((l) => `<div>${l}</div>`).join('');

export function landingPage(s: ScanSummary): string {
  const total = s.scan?.total ?? 0;
  const failing = s.verdicts.fail ?? 0;
  const headline = s.scan
    ? `<div class="box"><h3>${failing} of ${total} registered testnet agents fail at least one check</h3>
       <p class="small muted">Scan of the whole registry, finished ${esc(s.scan.finishedAt)}. ${s.verdicts.unknown ?? 0} could not be checked and are counted separately. <a href="/scan">Breakdown and observed changes</a></p></div>` : '';
  return page('Lavra: check an agent before you pay it', `
<h1>A trust check AI agents run before they pay each other.</h1>
<p class="lede">Before your agent pays another agent, ask Lavra. One call returns <b>pass</b>, <b>pass with warnings</b>, <b>fail</b> or <b>unknown</b>, with the reason and the evidence behind every check.</p>
<form action="/app"><input name="agent" placeholder="Token id, token address, did:ccd:testnet:acc:…, account or 0x EVM address" aria-label="Agent"><button>Check</button></form>
${headline}
<h2>The problem</h2>
<p>Agents now pay each other over x402. A registered agent can later be revoked, its card can be edited after its hash was anchored on chain, it can carry someone else's badge, or ask to be paid at an account that is not its own. A paying agent sees none of that unless it checks, every time, right before it pays.</p>
<h2>What Lavra checks</h2>
<div class="grid">
<div class="box"><h3>Verified owner</h3><p class="small">The card carries a valid Concordium Badge for this agent, not a copied one.</p></div>
<div class="box"><h3>Not revoked</h3><p class="small">The agent is Active in the CIS-8004 registry.</p></div>
<div class="box"><h3>Card integrity</h3><p class="small">The card served now hashes to what was anchored on chain. "No hash anchored" is reported separately.</p></div>
<div class="box"><h3>Payment destination</h3><p class="small">The account you are about to pay is the agent's registered wallet. A mismatch is a warning. Without <code>payTo</code> it is reported as not applicable.</p></div>
<div class="box"><h3>Cross-chain</h3><p class="small">An EVM key resolves through CIS-8 to a Concordium owner, and must control the Base agent.</p></div>
<div class="box"><h3>Second opinion</h3><p class="small">What vet402 knows about the seller's past deliveries, credited to vet402.</p></div>
</div>
<p class="small muted">Anything that is down or too slow gives <b>unknown</b>, never pass.</p>
<h2>Try it on real agents</h2>
<div class="ex box">${exampleLinks()}</div>
<h2>Who uses it</h2>
<p>Our own server-monitoring agent, Hermes, checks every agent with Lavra before buying from it, refuses the failing ones with their reasons, and pays the rest over x402 under hard spending caps. Its payment code is public: <a href="https://github.com/AjKadri/lavra-hermes-pay">lavra-hermes-pay</a>.</p>
<h2>Use it from code</h2>
<p><code>GET https://lavra.ajkadri.dev/check/1566</code> returns JSON. Add <code>?payTo=&lt;account&gt;</code> before paying. Free, limited to 30 checks a minute per client.</p>`);
}

export function appPage(): string {
  return page('Lavra: check an agent', `
<h1>Check an agent</h1>
<form id="f"><input id="q" name="agent" placeholder="Token id, token address, did:ccd:testnet:acc:…, account or 0x EVM address" aria-label="Agent" autofocus>
<input id="p" name="payTo" placeholder="Optional: account you are about to pay" aria-label="Pay to" style="flex-basis:100%"><button>Check</button></form>
<div class="ex small">Examples: ${EXAMPLES.map(([ref]) => { const [a, q] = ref.split('?'); return `<a href="/app?agent=${encodeURIComponent(a)}${q ? `&${q}` : ''}">${esc(a.length > 12 ? a.slice(0, 10) + '…' : a)}</a>`; }).join('')}</div>
<div id="out"></div>`, APP_JS);
}

const APP_JS = `
const $=(s)=>document.querySelector(s),out=$('#out');
const esc=(s)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const link=(u)=>u&&/^https:\\/\\//.test(u)?'<a href="'+esc(u)+'" rel="noopener">evidence</a>':'';
const ago=(t)=>{const s=(Date.now()-Date.parse(t))/1000;return s<3600?Math.round(s/60)+' min ago':s<86400?Math.round(s/3600)+' h ago':Math.round(s/86400)+' days ago'};
const label={'pass-with-warnings':'pass with warnings'};
const BUSY='Too many checks from your network right now. Try again in a minute.';
const REGISTRY_DOWN=/registry (MCP|indexer) unavailable|chain RPC failed|Too Many Requests/i;
function explain(c,r){const t=c.reason||'',id=r.agent?r.agent.tokenId:null;
  if(c.result==='unknown'&&REGISTRY_DOWN.test(t))return 'Concordium\\'s registry service is temporarily unavailable; try again shortly. Nothing was found wrong with the agent, but an unknown is never a pass.';
  if(c.id==='base_agent_ownership'&&/owns no agent/.test(t))return 'This key is linked to Concordium agent '+id+', but it owns no agent on Base Sepolia, and no Base agent id was given to confirm it controls one. Add the Base agent id to check that too.';
  if(c.id==='base_agent_ownership')return 'Lavra could not read the Base registry just now, so it cannot confirm this key controls the Base agent.';
  if(c.id==='resolution'&&/owns \d+ agents/.test(t))return 'This account owns several agents. Check one of them by its token id.';
  if(c.id==='resolution')return 'Lavra could not reach a service it needs (the registry or its indexer). Nothing was found wrong with the agent; it simply could not be checked. Try again in a minute.';
  if(c.id==='card_integrity')return 'The agent\\'s card could not be fetched just now (slow or failing server), so Lavra cannot confirm it still matches what was anchored on chain.';
  if(c.id==='verified_owner')return /changed between/.test(t)?'The card changed while Lavra was checking it, so the badge result cannot be trusted. Try again.':'The badge could not be verified just now (the verifier or the card did not answer).';
  if(c.id==='active')return 'The registry did not give a clear status for this agent.';
  if(c.id==='payment_destination')return 'The account you are about to pay is not the wallet this agent registered. That may be how the seller works, or a sign of payment redirection. Confirm with the seller before paying large amounts.';
  if(c.id==='second_opinion'&&/no delivery history/.test(t))return 'vet402 has no record of this seller delivering what it was paid for, so there is no second opinion either way.';
  if(c.id==='second_opinion')return 'The second opinion from vet402 could not be obtained or did not check out.';
  return '';}
async function run(agent,payTo){
  out.innerHTML='<p class="muted">Checking '+esc(agent)+' on Concordium testnet…</p>';
  const sp=new URLSearchParams();if(payTo)sp.set('payTo',payTo);const ba=new URL(location.href).searchParams.get('baseAgent');if(ba)sp.set('baseAgent',ba);const q=sp.toString()?'?'+sp:'';
  let r;try{const res=await fetch('/check/'+encodeURIComponent(agent)+q);if(res.status===429){out.innerHTML='<p class="warning">'+BUSY+'</p>';return}r=await res.json().catch(()=>({}));if(!res.ok){out.innerHTML='<p class="fail">'+esc(r.error||('Lavra answered HTTP '+res.status))+'</p>';return}}catch(e){out.innerHTML='<p class="unknown">Lavra could not be reached. Check your connection and try again.</p>';return}
  let h='<h2><span class="v '+r.verdict+'">'+esc(label[r.verdict]||r.verdict)+'</span> '+esc(r.input)+'</h2>';
  if(r.agent)h+='<p class="small muted">Agent '+esc(r.agent.tokenId)+' · <span class="mono">'+esc(r.agent.tokenAddress)+'</span> · owner <span class="mono">'+esc(r.agent.owner)+'</span></p>';
  h+='<p class="small muted">Checked '+esc(r.checkedAt)+' · '+(r.registryBlock?'registry block height '+esc(Number(r.registryBlock.height).toLocaleString('en-US'))+', read '+esc(r.registryBlock.readAt):'registry block height unavailable')+'</p>';
  if(r.crossChain)h+='<p class="small">Cross-chain match: <b>'+esc(r.crossChain.matchLevel)+'</b> for <span class="mono">'+esc(r.crossChain.evmAddress)+'</span></p>';
  if(r.reasonCode==='not_found')h+='<div class="box"><b>Not found</b><p class="small">No agent with this id on Concordium testnet; check for a typo.</p><p class="small muted">The verdict is still fail: do not pay an agent that does not exist.</p></div>';
  const notes=r.checks.filter(c=>c.result!=='pass'&&c.result!=='not_applicable').map(c=>explain(c,r)).filter(Boolean);
  const uniq=[...new Set(notes)];notes.length=0;notes.push(...uniq);
  if(notes.length&&r.verdict!=='fail')h+='<div class="box"><b>'+(r.verdict==='unknown'?'Why this is unknown':'What the warnings mean')+'</b>'+notes.map(n=>'<p class="small">'+esc(n)+'</p>').join('')+'<p class="small muted">Unknown is never treated as a pass: an agent that pays on Lavra\\'s word should not pay on an unknown.</p></div>';
  h+='<table><tr><th>Check</th><th>Result</th><th>Reason</th><th></th></tr>'+r.checks.map(c=>'<tr><td>'+esc(c.id.replace(/_/g,' '))+'</td><td class="'+c.result+'"><b>'+esc(c.result.replace('_',' '))+'</b></td><td>'+esc(c.reason)+'</td><td>'+link(c.evidence)+'</td></tr>').join('')+'</table>';
  out.innerHTML=h+'<div id="hist"><p class="muted small">Loading history…</p></div>';
  if(!r.agent)return $('#hist').remove();
  const id=r.agent.tokenId;
  const get=(u)=>fetch(u).then(x=>x.status===429?{busy:true}:x.json()).catch(()=>null);const [ev,hi]=await Promise.all([get('/events/'+id),get('/history/'+id)]);
  let g='<h2>History</h2>';
  if(ev&&ev.events){const d=ev.events.filter(e=>e.name==='URIUpdated').pop();
    if(d)g+='<p><b>Declared change, '+esc(ago(d.timestamp))+'</b>: the owner re-anchored the card on chain at '+esc(d.timestamp)+'.</p>';
    g+='<h3 class="small muted">On chain (CIS-8004 events)</h3><table>'+ev.events.slice().reverse().map(e=>'<tr><td>'+esc(e.name)+'</td><td>'+esc(e.timestamp||'')+'</td><td class="small">'+esc(e.agentUri||e.reason||e.wallet||'')+'</td><td><a href="https://ccdexplorer.io/testnet/transaction/'+esc(e.txHash)+'">tx</a></td></tr>').join('')+'</table>'}
  else g+='<p class="unknown small">'+(ev&&ev.busy?BUSY:'On-chain history is unavailable right now.')+'</p>';
  if(hi&&hi.scans&&hi.scans.length)g+='<h3 class="small muted">Seen by Lavra\\'s registry scans</h3><table>'+hi.scans.map(s=>'<tr><td>'+esc(s.checkedAt)+'</td><td class="'+s.verdict+'">'+esc(s.verdict)+'</td><td class="mono">'+esc((s.cardSha256||'').slice(0,16))+'</td><td class="small">'+esc(s.reasons.join('; '))+'</td></tr>').join('')+'</table>';
  if(hi&&hi.checks&&hi.checks.length)g+='<p class="small muted">Checked '+hi.checks.length+' time(s) through Lavra recently; last '+esc(hi.checks[0].checkedAt)+'.</p>';
  $('#hist').innerHTML=g;
}
const u=new URL(location.href),a=u.searchParams.get('agent'),pt=u.searchParams.get('payTo');
if(a){$('#q').value=a;if(pt)$('#p').value=pt;run(a,pt)}
$('#f').addEventListener('submit',e=>{e.preventDefault();const a=$('#q').value.trim(),p=$('#p').value.trim();if(!a)return;const n=new URL('/app',location.href);n.searchParams.set('agent',a);if(p)n.searchParams.set('payTo',p);history.pushState(null,'',n);run(a,p)});
`;

export function scanPage(s: ScanSummary): string {
  if (!s.scan) return page('Lavra: registry scan', `<h1>Registry scan</h1><p>${s.running ? 'The first scan is running now. ' : ''}No finished scan yet.</p>`);
  const v = (k: string) => s.verdicts[k] ?? 0;
  return page('Lavra: registry scan', `
<h1>Registry scan</h1>
<p class="lede">Every agent in the Concordium testnet registry, checked from outside. Scan ${s.scan.id}: started ${esc(s.scan.startedAt)}, finished ${esc(s.scan.finishedAt)}.${s.running ? ' A new scan is running.' : ''}</p>
<div class="grid"><div class="box"><h3>${s.scan.total}</h3><p class="small muted">agents</p></div>
<div class="box"><h3 class="pass">${v('pass') + v('pass-with-warnings')}</h3><p class="small muted">pass</p></div>
<div class="box"><h3 class="fail">${v('fail')}</h3><p class="small muted">fail at least one check</p></div>
<div class="box"><h3 class="unknown">${v('unknown')}</h3><p class="small muted">could not be checked (counted separately)</p></div></div>
<h2>Why agents fail</h2><p class="small muted">Each failing agent counted once, under its most basic problem (revoked first, then a missing card, a changed card, and so on). These add up to the ${v('fail')} failures.</p>
<table><tr><th>Main reason</th><th>Agents</th></tr>${s.breakdown.map((r) => `<tr><td>${esc(r.reason)}</td><td>${r.agents}</td></tr>`).join('')}</table>
<h2>Every problem found</h2><p class="small muted">An agent can have several problems, so these add up to more than the failures.</p>
<table><tr><th>Reason</th><th>Agents</th></tr>${s.reasons.map((r) => `<tr><td>${esc(r.reason)}</td><td>${r.agents}</td></tr>`).join('')}</table>
<h2>Observed changes</h2>
${s.previous ? `<p class="small muted">Between scan ${s.previous.id} (finished ${esc(s.previous.finishedAt)}) and scan ${s.scan.id}: the served card's hash or the on-chain status changed. Seen from outside, without the owner's help.</p>
${s.changes.length ? `<table><tr><th>Agent</th><th>What changed</th><th>Verdict before → after</th></tr>${s.changes.map((c) => `<tr><td><a href="/app?agent=${esc(c.tokenId)}">${esc(c.tokenId)}</a></td><td>${esc(c.what.join(', '))}</td><td><span class="${esc(c.before.verdict)}">${esc(c.before.verdict)}</span> → <span class="${esc(c.after.verdict)}">${esc(c.after.verdict)}</span></td></tr>`).join('')}</table>` : '<p>No changes between these two scans.</p>'}`
    : '<p>Observed changes appear after the second scan.</p>'}
<p class="small"><a href="/scan.json">This summary as JSON</a></p>`);
}
