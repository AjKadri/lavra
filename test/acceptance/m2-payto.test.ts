// Live testnet: payTo values are the ones these sellers put in their 402 replies on 29-30 Nov 2026.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkAgent, liveDeps } from '../../src/check.ts';

const deps = liveDeps();
const sellers = [
  ['APIX Verifier', '1480', '34hyqL9dYjS1rnLfacRKVFPTZouPACo2waETtVqiVjFuRDpFJc'],
  ['vet402', '1268', '3ZXiUAM8TYs1c9RfocVN6fude9vUnETLVGg3Tdk5vgSQhFi63D'],
] as const;

for (const [name, id, payTo] of sellers) {
  test(`${name} (${id}) is pass-with-warnings and cites payTo and wallet`, async (t) => {
    const r = await checkAgent(id, deps, { payTo });
    const c = r.checks.find((x) => x.id === 'payment_destination')!;
    t.diagnostic(`${r.verdict}: ${c?.reason}`);
    assert.equal(r.verdict, 'pass-with-warnings');
    assert.ok(c.reason.includes(payTo) && /registered wallet [1-9A-HJ-NP-Za-km-z]{50}/.test(c.reason));
  });
}

for (const id of ['1560', '1566']) {
  test(`${id} is unaffected`, async (t) => {
    const r = await checkAgent(id, deps);
    t.diagnostic(`${r.verdict}: ${r.checks.map((c) => c.id).join(', ')}`);
    assert.equal(r.verdict, 'pass');
    assert.equal(r.checks.length, 4);
    assert.equal(r.checks.find((c) => c.id === 'payment_destination')?.result, 'not_applicable');
  });
}
