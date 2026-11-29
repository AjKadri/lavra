import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeView, evmAddressOf } from '../src/cis8.ts';

// Real testnet `CIS-8.view` return value, captured 29 Nov 2026.
const view = readFileSync(new URL('./fixtures/cis8-view.bin', import.meta.url));

test('decodes the real CIS-8 view and finds the throwaway key by its EVM address', () => {
  const all = decodeView(view);
  assert.equal(all.length, 488);
  const mine = all.filter((r) => evmAddressOf(r.key) === '0xc432253393c5DD8DE7912B91a91F1538b0b2a86a');
  assert.deepEqual(mine.map((r) => r.key.namespace).sort(), ['eip155:1', 'eip155:8453', 'eip155:84532']);
  assert.ok(mine.every((r) => r.status === 'Active' && r.owner === '36kPRW68sAnUx9HV949dTWNydj3dZSnMeE3aFZgFw54LQGGRUh'));
});

test('rejects a truncated view or one from another chain', () => {
  assert.throws(() => decodeView(view.subarray(0, view.length - 1)));
  const other = Buffer.from(view);
  other[other.length - 60] ^= 1;
  assert.throws(() => decodeView(other), /another chain/);
});
