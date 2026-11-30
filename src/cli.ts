import { parseArgs } from 'node:util';
import { checkAgent, liveDeps } from './check.ts';
import { BadInput } from './errors.ts';

const usage = 'usage: lavra check <agentRef> [--pay-to <account>] [--base-agent <id>] [--chain <id>] [--json]\nexit codes: 0 pass, 1 fail, 2 unknown, 3 pass with warnings, 64 bad input';
try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { 'base-agent': { type: 'string' }, chain: { type: 'string' }, 'pay-to': { type: 'string' }, json: { type: 'boolean' } } });
  const [command, ref] = positionals;
  if (command !== 'check' || !ref || positionals.length > 2) throw new BadInput(usage);
  const report = await checkAgent(ref, liveDeps(), { baseAgentId: values['base-agent'], chainId: values.chain ? Number(values.chain) : undefined, payTo: values['pay-to'] });
  if (values.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`${report.verdict.toUpperCase()}  ${report.input}  (${report.network}, ${report.checkedAt})`);
    if (report.agent) console.log(`agent ${report.agent.tokenId}  ${report.agent.tokenAddress}`);
    if (report.crossChain) console.log(`cross-chain match: ${report.crossChain.matchLevel}`);
    for (const c of report.checks) console.log(`  ${c.result.padEnd(12)} ${c.id.padEnd(20)} ${c.reason}${c.evidence ? `\n${' '.repeat(36)}${c.evidence}` : ''}`);
  }
  process.exitCode = { pass: 0, fail: 1, unknown: 2, 'pass-with-warnings': 3 }[report.verdict];
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = e instanceof BadInput ? 64 : 2;
}
