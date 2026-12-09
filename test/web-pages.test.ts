import { test } from 'node:test';
import assert from 'node:assert/strict';
import { integrityProblems, landingPage, appPage, scanPage } from '../src/web.ts';
import type { ScanSummary } from '../src/scan.ts';

const summary: ScanSummary = {
  network: 'testnet', running: false, verdicts: { pass: 801, fail: 1239, unknown: 62 }, reasons: [],
  breakdown: [
    { reason: 'revoked', agents: 407 }, { reason: 'legacy or incomplete badge', agents: 304 },
    { reason: 'card missing or not public', agents: 187 }, { reason: 'no card hash anchored on chain', agents: 178 },
    { reason: 'card changed since anchoring (hash mismatch)', agents: 34 }, { reason: 'badge names a different token address', agents: 4 },
  ],
  scan: { id: 5, startedAt: '2026-12-09T08:48:06.479Z', finishedAt: '2026-12-09T09:04:48.499Z', total: 2102 }, previous: null, changes: [],
} as unknown as ScanSummary;

test('the landing headline counts only missing, unanchored and changed cards, from the scan itself', () => {
  assert.equal(integrityProblems(summary), 399);
  const html = landingPage(summary);
  assert.match(html, /399 of 2,102/);
  assert.match(html, /Revoked agents are not counted as problems/);
});

test('without a finished scan the landing page invents no number', () => {
  const html = landingPage({ ...summary, scan: null } as ScanSummary);
  assert.doesNotMatch(html, /\d+ of \d/);
});

test('every page has a title, a favicon, link-preview meta and a skip link', () => {
  for (const html of [landingPage(summary), appPage(), scanPage(summary)]) {
    assert.match(html, /<title>Lavra: [^<]+<\/title>/);
    assert.match(html, /rel="icon"/);
    assert.match(html, /property="og:image" content="https:\/\/lavra\.ajkadri\.dev\/og\.png"/);
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
    assert.match(html, /class="skip"/);
    assert.match(html, /prefers-reduced-motion:reduce/);
  }
});

test('the landing hero input goes straight to /app', () => {
  assert.match(landingPage(summary), /<form action="\/app"[^>]*>[\s\S]*name="agent"/);
});
