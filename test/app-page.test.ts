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
