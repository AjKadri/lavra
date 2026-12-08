/** Every check served is kept in SQLite on the data volume, so history survives restarts. */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Report } from './types.ts';

export interface HistoryStore {
  record(report: Report): void;
  recent(tokenId: string, limit?: number): { checkedAt: string; verdict: string; cardSha256: string | null }[];
  close(): void;
  db: DatabaseSync;
}

export function openHistory(file: string, keepDays = 30): HistoryStore {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 10000;
    CREATE TABLE IF NOT EXISTS checks (
      id INTEGER PRIMARY KEY, checked_at TEXT NOT NULL, input TEXT NOT NULL, token_id TEXT,
      verdict TEXT NOT NULL, card_sha256 TEXT, report TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS checks_token ON checks (token_id, checked_at);`);
  db.prepare(`DELETE FROM checks WHERE checked_at < ?`).run(new Date(Date.now() - keepDays * 86_400_000).toISOString());
  const insert = db.prepare(`INSERT INTO checks (checked_at, input, token_id, verdict, card_sha256, report) VALUES (?, ?, ?, ?, ?, ?)`);
  const select = db.prepare(`SELECT checked_at AS checkedAt, verdict, card_sha256 AS cardSha256 FROM checks WHERE token_id = ? ORDER BY id DESC LIMIT ?`);
  return {
    record: (r) => { insert.run(r.checkedAt, r.input, r.agent?.tokenId ?? null, r.verdict, r.agent?.cardSha256 ?? null, JSON.stringify(r)); },
    recent: (tokenId, limit = 20) => select.all(tokenId, limit) as any,
    close: () => db.close(),
    db,
  };
}
