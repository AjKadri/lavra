// Runs the /app page script against a stub page and reads what it renders. No browser needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appPage } from '../src/web.ts';

/** Renders /app?agent=… for the given /check reply and returns the HTML the script wrote to #out. */
async function render(report: unknown, status = 200): Promise<string> {
  const js = appPage().split('<script>')[1].split('</script>')[0];
  const els: Record<string, { innerHTML: string; value: string; addEventListener(): void; remove(): void }> = {};
  const document = { querySelector: (sel: string) => (els[sel] ??= { innerHTML: '', value: '', addEventListener() {}, remove() {} }) };
  const location = { href: 'https://lavra.example/app?agent=7' };
  const fetchStub = async (url: string) => (url.startsWith('/check/')
    ? { status, ok: status === 200, json: async () => report }
    : { status: 200, ok: true, json: async () => ({}) });
  new Function('document', 'location', 'fetch', 'history', js)(document, location, fetchStub, { pushState() {} });
  await new Promise((r) => setTimeout(r, 30));
  return els['#out'].innerHTML;
}

const base = { network: 'testnet', input: '7', checkedAt: '2026-12-09T09:00:00.000Z' };
const check = (id: string, result: string, reason: string) => ({ id, result, reason, evidence: null });
const agent = { tokenId: '7', tokenAddress: 'AAAAAAAAAAAAAAAAAAAAA', owner: 'owner', wallet: null, cardSha256: 'aa' };

test('a not_applicable payment check is shown as not applicable, not as a payment warning', async () => {
  const html = await render({ ...base, verdict: 'pass', agent, checks: [
    check('verified_owner', 'pass', 'ok'), check('active', 'pass', 'ok'), check('card_integrity', 'pass', 'ok'),
    check('payment_destination', 'not_applicable', 'no payTo given; pass ?payTo=<account> to compare it with the registered wallet'),
  ] });
  assert.match(html, /payment destination/);
  assert.match(html, /not applicable/);
  assert.match(html, /no payTo given; pass \?payTo=&lt;account&gt; to compare it with the registered wallet/);
  assert.doesNotMatch(html, /payment redirection|What the warnings mean|not the wallet this agent registered/);
});

test('the page shows the registry block height and when it was read, next to the check time', async () => {
  const html = await render({ ...base, verdict: 'pass', agent, registryBlock: { height: 51873729, readAt: '2026-12-09T09:00:01.250Z' }, checks: [check('active', 'pass', 'ok')] });
  assert.match(html, /Checked 2026-12-09T09:00:00\.000Z/);
  assert.match(html, /registry block height 51,873,729, read 2026-12-09T09:00:01\.250Z/);
});

test('an old reply without a block height still renders, and says the height is unavailable', async () => {
  assert.match(await render({ ...base, verdict: 'pass', agent, checks: [check('active', 'pass', 'ok')] }), /registry block height unavailable/);
  assert.match(await render({ ...base, verdict: 'pass', agent, registryBlock: null, checks: [check('active', 'pass', 'ok')] }), /registry block height unavailable/);
});

test('not found: the page says so plainly and the verdict stays fail', async () => {
  const html = await render({ ...base, input: '99999', verdict: 'fail', reasonCode: 'not_found', registryBlock: null,
    checks: [{ id: 'agent_exists', result: 'fail', reasonCode: 'not_found', reason: 'no agent with token id 99999 in the testnet CIS-8004 registry', evidence: null }] });
  assert.match(html, /No agent with this id on Concordium testnet; check for a typo\./);
  assert.match(html, /class="v fail">fail/);
});

test('an agent that exists never shows the not-found message', async () => {
  const html = await render({ ...base, verdict: 'fail', agent, checks: [check('active', 'fail', 'on-chain status is Revoked')] });
  assert.doesNotMatch(html, /check for a typo/);
});

const verdictCases: [string, RegExp, RegExp][] = [
  ['pass', /All checks passed\./, /class="v pass">pass</],
  ['pass-with-warnings', /Passed, with warnings to read/, /class="v pass-with-warnings">pass with warnings</],
  ['fail', /Do not pay: at least one check failed\./, /class="v fail">fail</],
  ['unknown', /Treat it as not safe to pay\./, /class="v unknown">unknown</],
];
for (const [verdict, says, badge] of verdictCases) {
  test(`verdict state: ${verdict} gets its own banner, icon and plain sentence`, async () => {
    const html = await render({ ...base, verdict, agent, registryBlock: { height: 1, readAt: '2026-12-09T09:00:01.250Z' }, checks: [check('active', verdict === 'fail' ? 'fail' : 'pass', 'x')] });
    assert.match(html, new RegExp(`class="verdict reveal ${verdict}"`));
    assert.match(html, /<svg class="i"|<svg class=""|<svg viewBox/);
    assert.match(html, says);
    assert.match(html, badge);
  });
}

test('each check is a row with a result icon and an evidence link only when it is https', async () => {
  const html = await render({ ...base, verdict: 'pass', agent, checks: [
    { id: 'active', result: 'pass', reason: 'ok', evidence: 'https://example.org/e' },
    { id: 'card_integrity', result: 'pass', reason: 'ok', evidence: 'javascript:alert(1)' }] });
  assert.equal((html.match(/class="row /g) ?? []).length, 2);
  assert.match(html, /<a href="https:\/\/example\.org\/e" rel="noopener">evidence<\/a>/);
  assert.doesNotMatch(html, /javascript:/);
});

test('error states: 429 is a calm warning, a server error and an unreachable service are said plainly', async () => {
  assert.match(await render({}, 429), /Slow down a moment[\s\S]*Too many checks from your network/);
  assert.match(await render({ error: 'bad input' }, 400), /Lavra could not run this check[\s\S]*bad input/);
  assert.match(await render({ error: 'x' }, 500), /Lavra could not run this check/);
});

test('registry unavailable: unknown explains that nothing was found wrong and never reads as a pass', async () => {
  const html = await render({ ...base, verdict: 'unknown', agent: undefined, checks: [check('resolution', 'unknown', 'registry MCP unavailable: agent_of: fetch failed')] });
  assert.match(html, /registry service is temporarily unavailable/);
  assert.match(html, /class="v unknown">unknown</);
  assert.doesNotMatch(html, /All checks passed/);
});

test('a declared change is drawn with the warning triangle, not the unknown question mark', async () => {
  const js = appPage().split('<script>')[1].split('</script>')[0];
  const els: Record<string, { innerHTML: string; value: string; addEventListener(): void; remove(): void }> = {};
  const document = { querySelector: (sel: string) => (els[sel] ??= { innerHTML: '', value: '', addEventListener() {}, remove() {} }) };
  const fetchStub = async (url: string) => ({ status: 200, ok: true, json: async () =>
    url.startsWith('/check/') ? { ...base, verdict: 'pass', agent, checks: [check('active', 'pass', 'ok')] }
      : url.startsWith('/events/') ? { events: [{ name: 'URIUpdated', timestamp: '2026-11-29T13:31:37.830Z', txHash: 'ab' }] } : {} });
  new Function('document', 'location', 'fetch', 'history', js)(document, { href: 'https://lavra.example/app?agent=7' }, fetchStub, { pushState() {} });
  await new Promise((r) => setTimeout(r, 60));
  const m = els['#hist'].innerHTML.match(/Declared change[\s\S]*/)!;
  const box = els['#hist'].innerHTML.split('Declared change')[0];
  assert.match(box, /M12 4l9 16H3z/);
  assert.doesNotMatch(box, /M9\.5 9a2\.5/);
  assert.ok(m);
});
