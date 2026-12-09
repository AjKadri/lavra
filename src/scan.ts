/**
 * The scanner: one pass over every registered testnet agent, at most 4 checks at a time, each with timeouts
 * (the card fetcher's own limit of 4 applies too). Results go to SQLite; two finished scans give "observed changes":
 * agents whose card or on-chain status changed between them, seen from outside without the owner's help.
 */
import type { DatabaseSync } from 'node:sqlite';
import { checkAgent, type Deps } from './check.ts';
import { INDEXER_URL, NETWORK, TIMEOUT_MS } from './config.ts';
import type { Check, Report } from './types.ts';

export const SCAN_CONCURRENCY = 4;
/** The hosted registry MCP starts failing ("chain RPC failed") above roughly 15 calls a second: start at most one agent per this many ms. */
export const SCAN_SPACING_MS = Number(process.env.LAVRA_SCAN_SPACING_MS ?? 400);
const RETRY_WAITS_MS = [10_000, 30_000, 60_000];
/** Unknown because a dependency failed (not because the agent is broken): worth asking again later. */
const dependencyFailed = (r: Report) => r.verdict === 'unknown' && r.checks.some((c) => c.result === 'unknown' && /unavailable|RPC|timed out|HTTP 5\d\d|HTTP 429/i.test(c.reason));

export function initScanTables(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS scans (
      id INTEGER PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT, total INTEGER NOT NULL DEFAULT 0, error TEXT);
    CREATE TABLE IF NOT EXISTS scan_results (
      scan_id INTEGER NOT NULL, token_id TEXT NOT NULL, verdict TEXT NOT NULL, status TEXT, card_sha256 TEXT,
      reasons TEXT NOT NULL, checked_at TEXT NOT NULL, PRIMARY KEY (scan_id, token_id));`);
  // Added 8 Dec: the raw checks that did not pass, so labels can be recomputed and errors reported verbatim.
  if (!(db.prepare('PRAGMA table_info(scan_results)').all() as any[]).some((c) => c.name === 'checks')) db.exec('ALTER TABLE scan_results ADD COLUMN checks TEXT');
}

/**
 * Many legacy badges carry this agent's own token address in the short form where the registry expects the full
 * CAIP-19 form, and the registry reports that as "does not match". If every address the registry says it found is
 * this agent's own (read from the check-badge evidence URL), the badge names the right agent in an old format.
 */
export function namesOwnAddress(c: Check): boolean {
  const own = /\/check-badge\/([1-9A-HJ-NP-Za-km-z]+)/.exec(c.evidence ?? '')?.[1];
  if (!own) return false;
  const found = [...c.reason.matchAll(/\(found ([^)\s]+)\)/g)].map((m) => m[1].replace(/^ccd:[0-9a-f]+\/cis-2:/, ''));
  return found.length > 0 && found.every((a) => a === own);
}

/** One short label per thing that is wrong, so counts across 1,500 agents are readable. */
export function reasonsOf(checks: Check[]): string[] {
  const out: string[] = [];
  for (const c of checks) {
    if (c.result === 'pass' || c.result === 'not_applicable') continue;
    const r = c.reason;
    let label = `${c.id}: ${c.result}`;
    if (c.id === 'card_integrity') {
      label = c.result === 'not_anchored' ? 'no card hash anchored on chain'
        : /mismatch/.test(r) ? 'card changed since anchoring (hash mismatch)'
        : /HTTP 4\d\d|not a URL|scheme|non-public/.test(r) ? 'card missing or not public'
        : /no agent_uri/.test(r) ? 'no card URL on chain'
        : c.result === 'unknown' ? 'card unreachable (unknown)' : label;
    } else if (c.id === 'verified_owner') {
      // Order matters: a badge missing required fields also fails the address match, so it is legacy/incomplete, not copied.
      // A badge naming another token address may be copied (agent 1454) or built before minting: we do not claim which.
      // One naming this agent's own address in the old short form is legacy, not a different address (agent 88).
      label = /no badge can be read|no agent_uri on chain/.test(r) ? 'no badge (card not readable)'
        : /missing required field/.test(r) ? 'legacy or incomplete badge'
        : /does not match the on-chain token address/.test(r) ? (namesOwnAddress(c) ? 'legacy or incomplete badge' : 'badge names a different token address')
        : /no Concordium badge|badge_present/.test(r) ? 'no Concordium badge'
        : c.result === 'unknown' ? 'badge not verifiable (unknown)' : 'badge invalid';
    } else if (c.id === 'active') label = c.result === 'fail' ? 'revoked' : 'status unknown';
    else if (c.id === 'agent_exists') label = 'not in the registry';
    else if (c.id === 'resolution') label = 'could not be checked (dependency down)';
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

export async function listAgentIds(fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const ids = new Set<string>();
  for (let offset = 0; offset < 50_000; offset += 500) {
    const res = await fetchImpl(`${INDEXER_URL}/agents?network=${NETWORK}&limit=500&offset=${offset}`, { signal: AbortSignal.timeout(TIMEOUT_MS * 2) });
    if (!res.ok) throw new Error(`indexer answered HTTP ${res.status}`);
    const body: any = await res.json();
    if (body.network !== NETWORK) throw new Error(`indexer answered for ${body.network}`);
    for (const a of body.agents) ids.add(String(a.token_id));
    if (body.agents.length < 500) break;
  }
  return [...ids].sort((a, b) => Number(a) - Number(b));
}

export interface ScanOptions {
  list?: () => Promise<string[]>;
  check?: (id: string) => Promise<Report>;
  concurrency?: number;
  spacingMs?: number;
  retryWaitsMs?: number[];
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

let running = false;
export const scanRunning = () => running;

export async function runScan(db: DatabaseSync, deps: Deps, opts: ScanOptions = {}): Promise<number> {
  if (running) throw new Error('a scan is already running');
  running = true;
  initScanTables(db);
  const started = new Date().toISOString();
  const scanId = Number(db.prepare('INSERT INTO scans (started_at) VALUES (?)').run(started).lastInsertRowid);
  const log = opts.log ?? ((l) => console.log(l));
  try {
    const ids = await (opts.list ?? listAgentIds)();
    log(`scan ${scanId}: ${ids.length} agents, ${opts.concurrency ?? SCAN_CONCURRENCY} at a time`);
    const check = opts.check ?? ((id: string) => checkAgent(id, deps));
    const insert = db.prepare('INSERT OR REPLACE INTO scan_results (scan_id, token_id, verdict, status, card_sha256, reasons, checked_at, checks) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const spacing = opts.spacingMs ?? SCAN_SPACING_MS;
    let next = 0, done = 0, gate = Promise.resolve();
    const paced = () => { const turn = gate; gate = turn.then(() => sleep(spacing)); return turn; };
    const once = async (id: string): Promise<Report> => {
      await paced();
      try { return await check(id); }
      catch (e) { return { verdict: 'unknown', checks: [{ id: 'resolution', result: 'unknown', reason: `unavailable: ${(e as Error).message}`, evidence: null }], checkedAt: new Date().toISOString(), network: 'testnet', input: id }; }
    };
    const worker = async () => {
      while (next < ids.length) {
        const id = ids[next++];
        let report = await once(id);
        for (const wait of opts.retryWaitsMs ?? RETRY_WAITS_MS) {
          if (!dependencyFailed(report)) break;
          await sleep(wait);
          report = await once(id);
        }
        const status = report.checks.find((c) => c.id === 'active')?.reason.replace('on-chain status is ', '') ?? null;
        insert.run(scanId, id, report.verdict, status, report.agent?.cardSha256 ?? null, JSON.stringify(reasonsOf(report.checks)), report.checkedAt, JSON.stringify(report.checks.filter((c) => c.result !== 'pass' && c.result !== 'not_applicable')));
        if (++done % 100 === 0) log(`scan ${scanId}: ${done}/${ids.length}`);
      }
    };
    await Promise.all(Array.from({ length: opts.concurrency ?? SCAN_CONCURRENCY }, worker));
    db.prepare('UPDATE scans SET finished_at = ?, total = ? WHERE id = ?').run(new Date().toISOString(), ids.length, scanId);
    log(`scan ${scanId}: finished, ${ids.length} agents`);
    return scanId;
  } catch (e) {
    db.prepare('UPDATE scans SET error = ? WHERE id = ?').run((e as Error).message, scanId);
    throw e;
  } finally { running = false; }
}

/** A scan where more than this share of agents could not be checked says more about our dependencies than the registry. */
export const MAX_UNKNOWN_SHARE = 0.2;

/** Finished scans that are complete enough to report, newest first. */
function usableScans(db: DatabaseSync, limit: number): any[] {
  return (db.prepare(`SELECT s.id, s.started_at AS startedAt, s.finished_at AS finishedAt, s.total,
      (SELECT COUNT(*) FROM scan_results r WHERE r.scan_id = s.id AND r.verdict = 'unknown') AS unknowns
    FROM scans s WHERE s.finished_at IS NOT NULL ORDER BY s.id DESC`).all() as any[])
    .filter((s) => s.total > 0 && s.unknowns / s.total <= MAX_UNKNOWN_SHARE).slice(0, limit);
}

/** When the last usable scan finished; null if there is none (then a new scan is due). */
export const lastUsableScanAt = (db: DatabaseSync): string | null => { initScanTables(db); return usableScans(db, 1)[0]?.finishedAt ?? null; };

/** For public numbers: each failing agent counted once, under its most basic problem. */
export const PRIMARY_ORDER = ['revoked', 'card missing or not public', 'no card URL on chain', 'card changed since anchoring (hash mismatch)',
  'no card hash anchored on chain', 'no badge (card not readable)', 'no Concordium badge', 'legacy or incomplete badge', 'badge names a different token address', 'badge invalid', 'not in the registry'];
export function primaryReason(labels: string[]): string {
  return PRIMARY_ORDER.find((r) => labels.includes(r)) ?? labels.find((l) => !/unknown|could not/.test(l)) ?? 'other';
}

export interface ScanSummary {
  network: 'testnet';
  scan: { id: number; startedAt: string; finishedAt: string; total: number } | null;
  running: boolean;
  verdicts: Record<string, number>;
  reasons: { reason: string; agents: number }[];
  /** Failing agents, each counted once under its primary reason: sums to verdicts.fail. */
  breakdown: { reason: string; agents: number }[];
  previous: { id: number; finishedAt: string } | null;
  changes: { tokenId: string; what: string[]; before: { verdict: string; status: string | null; card: string | null }; after: { verdict: string; status: string | null; card: string | null } }[];
}

export function scanSummary(db: DatabaseSync): ScanSummary {
  initScanTables(db);
  const finished = usableScans(db, 2);
  const [last, prev] = finished;
  const empty: ScanSummary = { network: 'testnet', scan: null, running, verdicts: {}, reasons: [], breakdown: [], previous: null, changes: [] };
  if (!last) return empty;
  const verdicts = Object.fromEntries((db.prepare('SELECT verdict, COUNT(*) AS n FROM scan_results WHERE scan_id = ? GROUP BY verdict').all(last.id) as any[]).map((r) => [r.verdict, r.n]));
  const counts = new Map<string, number>();
  const primary = new Map<string, number>();
  for (const r of db.prepare('SELECT verdict, reasons, checks FROM scan_results WHERE scan_id = ?').all(last.id) as any[]) {
    const labels: string[] = r.checks ? reasonsOf(JSON.parse(r.checks)) : JSON.parse(r.reasons);
    for (const reason of labels) counts.set(reason, (counts.get(reason) ?? 0) + 1);
    if (r.verdict === 'fail') { const p = primaryReason(labels); primary.set(p, (primary.get(p) ?? 0) + 1); }
  }
  const changes: ScanSummary['changes'] = [];
  if (prev) {
    // Only what the outside world can see: the served card's hash and the on-chain status. A card we could not
    // fetch in one of the scans is not a change.
    const rows = db.prepare(`SELECT a.token_id AS tokenId, a.verdict AS va, a.status AS sa, a.card_sha256 AS ca, b.verdict AS vb, b.status AS sb, b.card_sha256 AS cb
      FROM scan_results a JOIN scan_results b ON a.token_id = b.token_id AND b.scan_id = ? WHERE a.scan_id = ?`).all(last.id, prev.id) as any[];
    for (const r of rows) {
      const what: string[] = [];
      if (r.ca && r.cb && r.ca !== r.cb) what.push('card changed');
      if (r.sa && r.sb && r.sa !== r.sb && r.sa !== 'unknown' && r.sb !== 'unknown') what.push(`status ${r.sa} -> ${r.sb}`);
      if (what.length) changes.push({ tokenId: r.tokenId, what, before: { verdict: r.va, status: r.sa, card: r.ca }, after: { verdict: r.vb, status: r.sb, card: r.cb } });
    }
    const added = db.prepare('SELECT token_id AS tokenId, verdict, status, card_sha256 AS card FROM scan_results WHERE scan_id = ? AND token_id NOT IN (SELECT token_id FROM scan_results WHERE scan_id = ?)').all(last.id, prev.id) as any[];
    for (const a of added) changes.push({ tokenId: a.tokenId, what: ['newly registered'], before: { verdict: '-', status: null, card: null }, after: { verdict: a.verdict, status: a.status, card: a.card } });
  }
  return {
    network: 'testnet', running,
    scan: { id: last.id, startedAt: last.startedAt, finishedAt: last.finishedAt, total: last.total },
    verdicts,
    reasons: [...counts].map(([reason, agents]) => ({ reason, agents })).sort((a, b) => b.agents - a.agents),
    breakdown: [...primary].map(([reason, agents]) => ({ reason, agents })).sort((a, b) => b.agents - a.agents),
    previous: prev ? { id: prev.id, finishedAt: prev.finishedAt } : null,
    changes: changes.sort((a, b) => Number(a.tokenId) - Number(b.tokenId)),
  };
}

/** Last time each agent was seen by a scan, newest first. */
export function scanHistory(db: DatabaseSync, tokenId: string) {
  initScanTables(db);
  return db.prepare(`SELECT s.id AS scanId, r.checked_at AS checkedAt, r.verdict, r.status, r.card_sha256 AS cardSha256, r.reasons
    FROM scan_results r JOIN scans s ON s.id = r.scan_id WHERE r.token_id = ? ORDER BY s.id DESC LIMIT 20`).all(tokenId)
    .map((r: any) => ({ ...r, reasons: JSON.parse(r.reasons) }));
}
