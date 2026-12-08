// Run one scan now:  node src/scan-cli.ts     (in the container: docker compose -p lavra exec lavra node src/scan-cli.ts)
import { liveDeps } from './check.ts';
import { openHistory } from './history-store.ts';
import { runScan, scanSummary } from './scan.ts';

const store = openHistory(`${process.env.LAVRA_DATA_DIR || 'data'}/lavra.sqlite`);
const limit = Number(process.env.LAVRA_SCAN_LIMIT ?? 0); // for a quick trial on the first N agents
const { listAgentIds } = await import('./scan.ts');
const t = Date.now();
await runScan(store.db, liveDeps(), limit ? { list: async () => (await listAgentIds()).slice(0, limit) } : {});
const s = scanSummary(store.db);
console.log(JSON.stringify({ seconds: Math.round((Date.now() - t) / 1000), verdicts: s.verdicts, reasons: s.reasons, changes: s.changes.length }, null, 2));
store.close();
