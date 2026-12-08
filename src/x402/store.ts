import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * `in-flight` we started settling and do not yet know the outcome
 * `pending`   submitted on chain, finalization not confirmed
 * `paid`      settled; `body` is what the buyer is owed
 */
export interface PaymentRecord {
  state: 'in-flight' | 'pending' | 'paid';
  resource: string;
  payer: string;
  idempotencyKey: string | null;
  transaction: string | null;
  paymentResponse: string | null;
  body: string | null;
}

/** Keyed by the fingerprint of the signed transaction. Persisted so a restart cannot cause a second charge. */
export function createStore(file: string | null) {
  const records = new Map<string, PaymentRecord>(file && existsSync(file) ? Object.entries(JSON.parse(readFileSync(file, 'utf8'))) : []);
  function save() {
    if (!file) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(records), null, 2), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  }
  return {
    get: (id: string) => records.get(id),
    findByKey: (resource: string, key: string) => [...records].find(([, r]) => r.idempotencyKey === key && r.resource === resource),
    set(id: string, record: PaymentRecord) { records.set(id, record); save(); },
    delete(id: string) { records.delete(id); save(); },
    /** Payments settled or being settled; each one cost the sponsor a network fee. */
    count: () => records.size,
  };
}
export type Store = ReturnType<typeof createStore>;
