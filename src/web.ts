/** The public pages: a landing page, /app (paste any agent, get the full report) and /scan. Plain HTML, no build step. */
import type { ScanSummary } from './scan.ts';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const SITE = 'https://lavra.ajkadri.dev';
const DESC = 'Lavra: a trust check AI agents run before they pay each other. Pass, warnings, fail or unknown, with evidence for every check. Concordium testnet.';

const CSS = `
:root{--bg:#0b0b09;--panel:#14140f;--line:#3d3600;--line2:#2a2600;--fg:#f4f1dc;--muted:#aaa68c;--accent:#ffd400;--on-accent:#0b0b09;--pass:#4ade80;--warn:#ffa63d;--fail:#ff6b5e;--unk:#a5b4fc;--mono:ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.6 var(--mono);background-image:radial-gradient(60rem 30rem at 85% -10%,rgba(255,212,0,.07),transparent 70%)}
main{max-width:980px;margin:0 auto;padding:20px 20px 64px}
a{color:var(--accent);text-underline-offset:3px}a:hover{color:#fff}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:2px}
.skip{position:absolute;left:-999px;top:8px;background:var(--accent);color:var(--on-accent);padding:8px 12px;z-index:9}.skip:focus{left:8px}
nav{display:flex;flex-wrap:wrap;gap:6px 22px;align-items:center;background:var(--accent);color:var(--on-accent);padding:10px 16px;margin-bottom:36px;border-radius:2px;font-size:13px;text-transform:uppercase;letter-spacing:.04em}
nav a{color:var(--on-accent);text-decoration:none;padding:2px 0;border-bottom:2px solid transparent}nav a:hover,nav a[aria-current]{color:var(--on-accent);border-bottom-color:var(--on-accent)}
nav b{margin-right:auto;display:flex;align-items:center;gap:8px;font-size:14px}nav b:before{content:"";width:10px;height:10px;background:var(--on-accent)}
nav .cta{background:var(--on-accent);color:var(--accent);padding:5px 12px;border:1px solid var(--on-accent)}nav .cta:hover{color:#fff}
h1{font-size:clamp(28px,5.5vw,48px);line-height:1.08;margin:8px 0 16px;text-transform:uppercase;color:var(--accent);letter-spacing:-.01em;font-weight:600}
h2{font-size:13px;margin:44px 0 14px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);font-weight:500}h2:before{content:"/ "}
h3{font-size:15px;margin:0 0 6px;font-weight:600}p{margin:8px 0}
.lede{font-size:17px;color:var(--muted);max-width:660px}.muted{color:var(--muted)}.small{font-size:13px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}
.box{background:var(--panel);border:1px solid var(--line);border-radius:2px;padding:14px 16px}
code,.mono{font-family:var(--mono);font-size:13px;overflow-wrap:anywhere}code{color:var(--accent)}
form{display:flex;gap:8px;flex-wrap:wrap;margin:18px 0}
input{flex:1;min-width:220px;font:inherit;padding:12px 14px;border:1px solid var(--line);border-radius:2px;background:#000;color:var(--fg)}input::placeholder{color:#8b8770}input:focus{border-color:var(--accent)}
button,.btn{font:inherit;font-weight:600;text-transform:uppercase;letter-spacing:.04em;padding:12px 22px;border-radius:2px;border:1px solid var(--accent);background:var(--accent);color:var(--on-accent);cursor:pointer;text-decoration:none;display:inline-block}
button:hover,.btn:hover{background:#fff;border-color:#fff;color:var(--on-accent)}
.btn.ghost{background:transparent;color:var(--accent)}.btn.ghost:hover{background:var(--accent);color:var(--on-accent)}
.pass{color:var(--pass)}.pass-with-warnings,.warning,.warn{color:var(--warn)}.fail,.not_anchored{color:var(--fail)}.unknown,.unk{color:var(--unk)}.not_applicable{color:var(--muted)}
.v{display:inline-block;font-weight:700;padding:3px 12px;border:1px solid currentColor;font-size:13px;text-transform:uppercase;letter-spacing:.06em}
svg.i{width:1.2em;height:1.2em;fill:none;stroke:currentColor;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round;flex:none;vertical-align:-.2em}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.chips a{border:1px solid var(--line);padding:4px 10px;text-decoration:none;font-size:13px;background:var(--panel)}.chips a:hover{border-color:var(--accent)}
.verdict{display:flex;gap:18px;align-items:center;border:1px solid currentColor;background:var(--panel);padding:20px 22px;margin:22px 0 8px;border-radius:2px;border-left-width:8px}
.verdict .vi{width:46px;height:46px;flex:none;display:grid;place-items:center;border:2px solid currentColor;border-radius:50%}.verdict .vi svg{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}
.verdict .vt{color:var(--fg);font-size:17px;margin:6px 0 0}.verdict .vin{color:var(--muted);font-size:13px;word-break:break-all}
.meta{color:var(--muted);font-size:12.5px;margin:8px 0 0}
.rows{margin-top:18px;border:1px solid var(--line);background:var(--panel)}
.row{display:grid;grid-template-columns:190px 150px 1fr auto;gap:6px 16px;padding:12px 16px;border-top:1px solid var(--line2);align-items:start}.row:first-child{border-top:0}
.row .cn{text-transform:uppercase;font-size:12.5px;letter-spacing:.05em}.row .cr{display:flex;gap:8px;align-items:center;font-weight:700;font-size:13px;text-transform:uppercase}
.row .cw{font-size:13.5px;color:var(--fg);word-break:break-word}.row .ce a{font-size:13px;white-space:nowrap}
.state{display:flex;gap:12px;align-items:flex-start;border:1px solid currentColor;padding:14px 16px;margin:18px 0;background:var(--panel)}.state p{color:var(--fg);margin:2px 0}
.skel{height:92px;border:1px solid var(--line);background:linear-gradient(90deg,var(--panel),#1c1b12,var(--panel));background-size:200% 100%;animation:sh 1.4s linear infinite}
.tl{list-style:none;margin:0;padding:0 0 0 18px;border-left:1px solid var(--line)}.tl li{position:relative;padding:0 0 16px 18px}.tl li:before{content:"";position:absolute;left:-23px;top:7px;width:9px;height:9px;background:var(--accent)}
.tl .n{font-weight:700}.tl .t,.tl .d{color:var(--muted);font-size:12.5px;display:block;word-break:break-all}
.steps{counter-reset:s;display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}.steps .box{counter-increment:s}.steps h3:before{content:counter(s,decimal-leading-zero) " ";color:var(--accent)}
.ex3 .box{display:flex;flex-direction:column;gap:6px}.ex3 .v{align-self:flex-start}
.big{font-size:clamp(26px,5vw,40px);line-height:1.15;color:var(--accent);margin:0}
table{width:100%;border-collapse:collapse;font-size:13.5px}td,th{text-align:left;padding:9px 8px;border-top:1px solid var(--line2);vertical-align:top}th{color:var(--muted);font-weight:500;text-transform:uppercase;font-size:12px;letter-spacing:.05em}
.scroll{overflow-x:auto}
footer{margin-top:56px;padding-top:16px;border-top:1px solid var(--line2);color:var(--muted);font-size:13px}
.rise{animation:rise .5s ease-out both}.rise2{animation:rise .5s .08s ease-out both}.rise3{animation:rise .5s .16s ease-out both}
.reveal{animation:reveal .55s cubic-bezier(.2,.8,.2,1) both}
@keyframes rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes reveal{from{opacity:0;transform:scale(.97)}to{opacity:1;transform:none}}
@keyframes sh{to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){*,*:before{animation:none!important;transition:none!important}}
@media (max-width:700px){main{padding:12px 14px 48px}nav{gap:6px 14px;margin-bottom:24px}.row{grid-template-columns:1fr;gap:4px}.verdict{padding:16px;gap:14px}.verdict .vi{width:38px;height:38px}input,button{width:100%}}`;

const ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">';
const FAVICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#ffd400"/><path d="M9 6v15h10" fill="none" stroke="#0b0b09" stroke-width="4"/><path d="M20 10l3 3 5-6" fill="none" stroke="#0b0b09" stroke-width="3"/></svg>')}`;

const page = (title: string, body: string, script = '', opts: { path?: string; desc?: string; nav?: string } = {}) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<meta name="description" content="${esc(opts.desc ?? DESC)}"><meta name="theme-color" content="#ffd400">
<link rel="icon" href="${FAVICON}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Lavra"><meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(opts.desc ?? DESC)}"><meta property="og:url" content="${SITE}${opts.path ?? '/'}"><meta property="og:image" content="${SITE}/og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(opts.desc ?? DESC)}"><meta name="twitter:image" content="${SITE}/og.png">
<style>${CSS}</style></head><body><a class="skip" href="#main">Skip to content</a><main id="main">
<nav aria-label="Main"><b>Lavra</b><a href="/"${opts.nav === 'about' ? ' aria-current="page"' : ''}>About</a><a href="/scan"${opts.nav === 'scan' ? ' aria-current="page"' : ''}>Registry scan</a><a href="https://github.com/AjKadri/lavra">Code</a><a class="cta" href="/app">Check an agent</a></nav>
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
  ['0xe4c8e62215f68C0130671fD2b422fb4A9509C291?baseAgent=11158', 'Watchtower: a Base agent linked through CIS-8'],
];
const exampleHref = (ref: string) => { const [agent, query] = ref.split('?'); return `/app?agent=${encodeURIComponent(agent)}${query ? `&${query}` : ''}`; };
const short = (ref: string) => { const a = ref.split('?')[0]; return a.length > 12 ? a.slice(0, 10) + '…' : a; };
const exampleChips = () => `<div class="chips">${EXAMPLES.map(([ref, what]) => `<a href="${esc(exampleHref(ref))}" title="${esc(what)}">${esc(short(ref))}</a>`).join('')}</div>`;

/** Agents that serve a card that is missing, was never anchored, or changed since anchoring; counted from the scan's main-reason breakdown. */
export function integrityProblems(s: ScanSummary): number | null {
  if (!s.scan) return null;
  const re = /^(card missing|no card hash anchored|card changed since anchoring)/;
  return s.breakdown.filter((r) => re.test(r.reason)).reduce((n, r) => n + r.agents, 0);
}
const n = (x: number) => x.toLocaleString('en-US');

export function landingPage(s: ScanSummary): string {
  const bad = integrityProblems(s);
  const headline = s.scan && bad !== null
    ? `<div class="box rise3"><p class="big">${n(bad)} of ${n(s.scan.total)}</p><p>registered testnet agents serve a card that is missing, was never anchored on chain, or changed after it was anchored.</p>
       <p class="small muted">Scan ${s.scan.id}, finished ${esc(s.scan.finishedAt)}. Revoked agents are not counted as problems. ${s.verdicts.unknown ?? 0} could not be checked and are counted separately. <a href="/scan">Breakdown and observed changes</a></p></div>` : '';
  return page('Lavra: check an agent before you pay it', `
<section class="rise"><h1>A trust check AI agents run before they pay each other.</h1>
<p class="lede">Before your agent pays another agent, ask Lavra. One call returns <b>pass</b>, <b>pass with warnings</b>, <b>fail</b> or <b>unknown</b>, with the reason and the evidence behind every check.</p></section>
<form action="/app" class="rise2" role="search"><label for="q" class="muted small" style="flex-basis:100%">Check an agent</label>
<input id="q" name="agent" placeholder="Token id, token address, did:ccd:testnet:acc:…, account or 0x EVM address" autocomplete="off" required><button>Check an agent</button></form>
${exampleChips()}
<h2>How it works</h2>
<div class="steps">
<div class="box"><h3>Ask</h3><p class="small">Paste an agent here, or call <code>GET /check/&lt;agent&gt;</code> from your own agent just before it pays.</p></div>
<div class="box"><h3>Look</h3><p class="small">Lavra reads the registry, the badge, the served card and the chain, from outside, without the owner's help.</p></div>
<div class="box"><h3>Decide</h3><p class="small">You get a verdict and the evidence for each check. Pay on a pass, read the warnings, refuse on a fail or unknown.</p></div>
</div>
<h2>Live examples</h2>
<div class="grid ex3">
<div class="box"><span class="v pass">pass</span><h3>Agent 1566</h3><p class="small muted">A healthy agent: badge valid, active, card matches its anchored hash.</p><a href="/app?agent=1566">Run this check</a></div>
<div class="box"><span class="v fail">fail</span><h3>Agent 1486</h3><p class="small muted">Its card was edited after the hash was anchored on chain.</p><a href="/app?agent=1486">Run this check</a></div>
<div class="box"><span class="v fail">fail → pass</span><h3>Watchtower, Base agent 11158</h3><p class="small muted">Refused before its Base key was linked to a Concordium owner; passes after.</p>
<a href="/app?agent=0xe4c8e62215f68C0130671fD2b422fb4A9509C291&amp;baseAgent=11158">Live check (after)</a>
<a href="https://github.com/AjKadri/lavra/blob/main/watchtower/before.txt">Recorded output (before)</a></div>
</div>
<h2>What the registry scan found</h2>
${headline || '<p class="muted">The first registry scan has not finished yet.</p>'}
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
<h2>Who uses it</h2>
<p>Our own server-monitoring agent, Hermes, checks every agent with Lavra before buying from it, refuses the failing ones with their reasons, and pays a seller that passes over x402 under hard spending caps. Its payment code is public: <a href="https://github.com/AjKadri/lavra-hermes-pay">lavra-hermes-pay</a>.</p>
<h2>Use it from code</h2>
<p><code>GET ${SITE}/check/1566</code> returns JSON. Add <code>?payTo=&lt;account&gt;</code> before paying. Free, limited to 30 checks a minute per client.</p>`, '', { nav: 'about' });
}

export function appPage(): string {
  return page('Lavra: check an agent', `
<h1 class="rise">Check an agent</h1>
<form id="f" class="rise2"><label for="q" class="muted small" style="flex-basis:100%">Agent</label>
<input id="q" name="agent" placeholder="Token id, token address, did:ccd:testnet:acc:…, account or 0x EVM address" autocomplete="off" autofocus>
<label for="p" class="muted small" style="flex-basis:100%">Optional: the account you are about to pay</label>
<input id="p" name="payTo" placeholder="payTo account" autocomplete="off" style="flex-basis:100%"><button>Check</button></form>
<div class="small muted">Examples:</div>${exampleChips()}
<div id="out" aria-live="polite"><p class="muted small">Paste an agent above, or pick an example. You get a verdict and the evidence behind every check.</p></div>`, APP_JS, { path: '/app', desc: 'Paste any agent on the Concordium testnet registry and get a pass, warning, fail or unknown verdict with the evidence for each check.' });
}

const APP_JS = `
const $=(s)=>document.querySelector(s),out=$('#out');
const esc=(s)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const link=(u)=>u&&/^https:\\/\\//.test(u)?'<a href="'+esc(u)+'" rel="noopener">evidence</a>':'';
const ago=(t)=>{const s=(Date.now()-Date.parse(t))/1000;return s<3600?Math.round(s/60)+' min ago':s<86400?Math.round(s/3600)+' h ago':Math.round(s/86400)+' days ago'};
const label={'pass-with-warnings':'pass with warnings'};
const P={pass:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',warn:'<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.4v.2"/>',fail:'<path d="M6 6l12 12M18 6L6 18"/>',unk:'<path d="M9.5 9a2.5 2.5 0 115 0c0 1.8-2.5 2-2.5 4M12 17v.4"/>',na:'<path d="M6 12h12"/>'};
const KIND={pass:'pass',warn:'warn',fail:'fail',unk:'unk','pass-with-warnings':'warn',warning:'warn',fail:'fail',not_anchored:'fail',unknown:'unk',not_applicable:'na'};
const ic=(r)=>'<svg class="i" viewBox="0 0 24 24" aria-hidden="true">'+P[KIND[r]||'unk']+'</svg>';
const SAYS={pass:'All checks passed.','pass-with-warnings':'Passed, with warnings to read before you pay.',fail:'Do not pay: at least one check failed.',unknown:'Could not be checked. Treat it as not safe to pay.'};
const BUSY='Too many checks from your network right now. Try again in a minute.';
const REGISTRY_DOWN=/registry (MCP|indexer) unavailable|chain RPC failed|Too Many Requests/i;
const state=(cls,title,text,role)=>'<div class="state '+cls+' reveal" role="'+(role||'status')+'">'+ic(cls)+'<div><b>'+esc(title)+'</b><p class="small">'+esc(text)+'</p></div></div>';
function explain(c,r){const t=c.reason||'',id=r.agent?r.agent.tokenId:null;
  if(c.result==='unknown'&&REGISTRY_DOWN.test(t))return 'Concordium\\'s registry service is temporarily unavailable; try again shortly. Nothing was found wrong with the agent, but an unknown is never a pass.';
  if(c.id==='base_agent_ownership'&&/owns no agent/.test(t))return 'This key is linked to Concordium agent '+id+', but it owns no agent on Base Sepolia, and no Base agent id was given to confirm it controls one. Add the Base agent id to check that too.';
  if(c.id==='base_agent_ownership')return 'Lavra could not read the Base registry just now, so it cannot confirm this key controls the Base agent.';
  if(c.id==='resolution'&&/owns \\d+ agents/.test(t))return 'This account owns several agents. Check one of them by its token id.';
  if(c.id==='resolution')return 'Lavra could not reach a service it needs (the registry or its indexer). Nothing was found wrong with the agent; it simply could not be checked. Try again in a minute.';
  if(c.id==='card_integrity')return 'The agent\\'s card could not be fetched just now (slow or failing server), so Lavra cannot confirm it still matches what was anchored on chain.';
  if(c.id==='verified_owner')return /changed between/.test(t)?'The card changed while Lavra was checking it, so the badge result cannot be trusted. Try again.':'The badge could not be verified just now (the verifier or the card did not answer).';
  if(c.id==='active')return 'The registry did not give a clear status for this agent.';
  if(c.id==='payment_destination')return 'The account you are about to pay is not the wallet this agent registered. That may be how the seller works, or a sign of payment redirection. Confirm with the seller before paying large amounts.';
  if(c.id==='second_opinion'&&/no delivery history/.test(t))return 'vet402 has no record of this seller delivering what it was paid for, so there is no second opinion either way.';
  if(c.id==='second_opinion')return 'The second opinion from vet402 could not be obtained or did not check out.';
  return '';}
async function run(agent,payTo){
  out.innerHTML='<div class="skel" role="status" aria-label="Checking"></div><p class="muted small">Checking '+esc(agent)+' on Concordium testnet…</p>';
  const sp=new URLSearchParams();if(payTo)sp.set('payTo',payTo);const ba=new URL(location.href).searchParams.get('baseAgent');if(ba)sp.set('baseAgent',ba);const q=sp.toString()?'?'+sp:'';
  let r;try{const res=await fetch('/check/'+encodeURIComponent(agent)+q);if(res.status===429){out.innerHTML=state('warn','Slow down a moment',BUSY);return}r=await res.json().catch(()=>({}));if(!res.ok){out.innerHTML=state('fail','Lavra could not run this check',r.error||('Lavra answered HTTP '+res.status),'alert');return}}catch(e){out.innerHTML=state('unk','Lavra could not be reached','Check your connection and try again.','alert');return}
  const vk=r.verdict;
  let h='<section class="verdict reveal '+esc(vk)+'" aria-label="Verdict"><div class="vi">'+ic(vk).replace('class="i" ','')+'</div><div><span class="v '+esc(vk)+'">'+esc(label[vk]||vk)+'</span><p class="vt">'+esc(SAYS[vk]||'')+'</p><div class="vin">'+esc(r.input)+'</div></div></section>';
  h+='<p class="meta">Checked '+esc(r.checkedAt)+' · '+(r.registryBlock?'registry block height '+esc(Number(r.registryBlock.height).toLocaleString('en-US'))+', read '+esc(r.registryBlock.readAt):'registry block height unavailable')+'</p>';
  if(r.agent)h+='<p class="small muted">Agent '+esc(r.agent.tokenId)+' · <span class="mono">'+esc(r.agent.tokenAddress)+'</span> · owner <span class="mono">'+esc(r.agent.owner)+'</span></p>';
  if(r.crossChain)h+='<p class="small">Cross-chain match: <b>'+esc(r.crossChain.matchLevel)+'</b> for <span class="mono">'+esc(r.crossChain.evmAddress)+'</span></p>';
  if(r.reasonCode==='not_found')h+='<div class="state fail" role="status">'+ic('fail')+'<div><b>Not found</b><p class="small">No agent with this id on Concordium testnet; check for a typo.</p><p class="small muted">The verdict is still fail: do not pay an agent that does not exist.</p></div></div>';
  const notes=r.checks.filter(c=>c.result!=='pass'&&c.result!=='not_applicable').map(c=>explain(c,r)).filter(Boolean);
  const uniq=[...new Set(notes)];notes.length=0;notes.push(...uniq);
  if(notes.length&&r.verdict!=='fail')h+='<div class="box"><b>'+(r.verdict==='unknown'?'Why this is unknown':'What the warnings mean')+'</b>'+notes.map(n=>'<p class="small">'+esc(n)+'</p>').join('')+'<p class="small muted">Unknown is never treated as a pass: an agent that pays on Lavra\\'s word should not pay on an unknown.</p></div>';
  h+='<div class="rows" role="list">'+r.checks.map(c=>'<div class="row rise" role="listitem"><div class="cn">'+esc(c.id.replace(/_/g,' '))+'</div><div class="cr '+esc(c.result)+'">'+ic(c.result)+'<b>'+esc(c.result.replace('_',' '))+'</b></div><div class="cw">'+esc(c.reason)+'</div><div class="ce">'+link(c.evidence)+'</div></div>').join('')+'</div>';
  out.innerHTML=h+'<div id="hist"><p class="muted small">Loading history…</p></div>';
  if(!r.agent)return $('#hist').remove();
  const id=r.agent.tokenId;
  const get=(u)=>fetch(u).then(x=>x.status===429?{busy:true}:x.json()).catch(()=>null);const [ev,hi]=await Promise.all([get('/events/'+id),get('/history/'+id)]);
  let g='<h2>History</h2>';
  if(ev&&ev.events){const d=ev.events.filter(e=>e.name==='URIUpdated').pop();
    if(d)g+='<div class="state warn" role="status">'+ic('warn')+'<div><b>Declared change, '+esc(ago(d.timestamp))+'</b><p class="small">the owner re-anchored the card on chain at '+esc(d.timestamp)+'.</p></div></div>';
    g+='<h3 class="small muted">On chain (CIS-8004 events)</h3><ol class="tl">'+ev.events.slice().reverse().map(e=>'<li><span class="n">'+esc(e.name)+'</span><span class="t">'+esc(e.timestamp||'')+'</span><span class="d">'+esc(e.agentUri||e.reason||e.wallet||'')+'</span><a class="small" href="https://ccdexplorer.io/testnet/transaction/'+esc(e.txHash)+'">tx on CCDExplorer</a></li>').join('')+'</ol>'}
  else g+='<p class="unknown small">'+(ev&&ev.busy?BUSY:'On-chain history is unavailable right now.')+'</p>';
  if(hi&&hi.scans&&hi.scans.length)g+='<h3 class="small muted">Seen by Lavra\\'s registry scans</h3><ol class="tl">'+hi.scans.map(s=>'<li><span class="n '+esc(s.verdict)+'">'+esc(s.verdict)+'</span><span class="t">'+esc(s.checkedAt)+'</span><span class="d">card '+esc((s.cardSha256||'').slice(0,16))+' '+esc(s.reasons.join('; '))+'</span></li>').join('')+'</ol>';
  if(hi&&hi.checks&&hi.checks.length)g+='<p class="small muted">Checked '+hi.checks.length+' time(s) through Lavra recently; last '+esc(hi.checks[0].checkedAt)+'.</p>';
  $('#hist').innerHTML=g;
}
const u=new URL(location.href),a=u.searchParams.get('agent'),pt=u.searchParams.get('payTo');
if(a){$('#q').value=a;if(pt)$('#p').value=pt;run(a,pt)}
$('#f').addEventListener('submit',e=>{e.preventDefault();const a=$('#q').value.trim(),p=$('#p').value.trim();if(!a)return;const n=new URL('/app',location.href);n.searchParams.set('agent',a);if(p)n.searchParams.set('payTo',p);history.pushState(null,'',n);run(a,p)});
`;

export function scanPage(s: ScanSummary): string {
  if (!s.scan) return page('Lavra: registry scan', `<h1>Registry scan</h1><p>${s.running ? 'The first scan is running now. ' : ''}No finished scan yet.</p>`, '', { path: '/scan', nav: 'scan' });
  const v = (k: string) => s.verdicts[k] ?? 0;
  return page('Lavra: registry scan', `
<h1>Registry scan</h1>
<p class="lede">Every agent in the Concordium testnet registry, checked from outside. Scan ${s.scan.id}: started ${esc(s.scan.startedAt)}, finished ${esc(s.scan.finishedAt)}.${s.running ? ' A new scan is running.' : ''}</p>
<div class="grid"><div class="box"><h3>${s.scan.total}</h3><p class="small muted">agents</p></div>
<div class="box"><h3 class="pass">${v('pass') + v('pass-with-warnings')}</h3><p class="small muted">pass</p></div>
<div class="box"><h3 class="fail">${v('fail')}</h3><p class="small muted">fail at least one check</p></div>
<div class="box"><h3 class="unknown">${v('unknown')}</h3><p class="small muted">could not be checked (counted separately)</p></div></div>
<h2>Why agents fail</h2><p class="small muted">Each failing agent counted once, under its most basic problem (revoked first, then a missing card, a changed card, and so on). These add up to the ${v('fail')} failures.</p>
<div class="scroll"><table><tr><th>Main reason</th><th>Agents</th></tr>${s.breakdown.map((r) => `<tr><td>${esc(r.reason)}</td><td>${r.agents}</td></tr>`).join('')}</table></div>
<h2>Every problem found</h2><p class="small muted">An agent can have several problems, so these add up to more than the failures.</p>
<div class="scroll"><table><tr><th>Reason</th><th>Agents</th></tr>${s.reasons.map((r) => `<tr><td>${esc(r.reason)}</td><td>${r.agents}</td></tr>`).join('')}</table></div>
<h2>Observed changes</h2>
${s.previous ? `<p class="small muted">Between scan ${s.previous.id} (finished ${esc(s.previous.finishedAt)}) and scan ${s.scan.id}: the served card's hash or the on-chain status changed. Seen from outside, without the owner's help.</p>
${s.changes.length ? `<div class="scroll"><table><tr><th>Agent</th><th>What changed</th><th>Verdict before → after</th></tr>${s.changes.map((c) => `<tr><td><a href="/app?agent=${esc(c.tokenId)}">${esc(c.tokenId)}</a></td><td>${esc(c.what.join(', '))}</td><td><span class="${esc(c.before.verdict)}">${esc(c.before.verdict)}</span> → <span class="${esc(c.after.verdict)}">${esc(c.after.verdict)}</span></td></tr>`).join('')}</table></div>` : '<p>No changes between these two scans.</p>'}`
    : '<p>Observed changes appear after the second scan.</p>'}
<p class="small"><a href="/scan.json">This summary as JSON</a></p>`, '', { path: '/scan', nav: 'scan', desc: `Every agent in the Concordium testnet registry, checked from outside: ${s.scan.total} agents, why they fail, and what changed between scans.` });
}
