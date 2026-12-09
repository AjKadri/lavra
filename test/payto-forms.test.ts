import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paymentCheck } from '../src/checks.ts';
import { bareAccount } from '../src/refs.ts';
import { checkAgent, liveDeps } from '../src/check.ts';
import { CAIP2 } from '../src/config.ts';

const wallet = '36kPRW68sAnUx9HV949dTWNydj3dZSnMeE3aFZgFw54LQGGRUh';
const agent = { agent_wallet: wallet } as Parameters<typeof paymentCheck>[0];

test('payTo is accepted bare or in testnet CAIP form, and nothing else', () => {
  assert.equal(bareAccount(wallet), wallet);
  assert.equal(bareAccount(`${CAIP2}:${wallet}`), wallet);
  assert.equal(bareAccount(`ccd:9dd9ca4d19e9393877d2c44b70f89acb:${wallet}`), null); // mainnet
  assert.equal(bareAccount(`eip155:84532:${wallet}`), null);
  assert.equal(bareAccount(`${CAIP2}:nonsense`), null);
});

test('both forms match, and the reason names the compared field', () => {
  for (const form of [wallet, `${CAIP2}:${wallet}`]) {
    const c = paymentCheck(agent, bareAccount(form)!);
    assert.equal(c.result, 'pass');
    assert.match(c.reason, /matches the agent's registered wallet \(agentWallet\)/);
  }
  assert.equal(paymentCheck({ agent_wallet: `${CAIP2}:${wallet}` } as typeof agent, wallet).result, 'pass');
});

test('a payTo on another chain is refused as bad input', async () => {
  await assert.rejects(checkAgent('1', liveDeps(), { payTo: `ccd:9dd9ca4d19e9393877d2c44b70f89acb:${wallet}` }), /testnet account address/);
});
