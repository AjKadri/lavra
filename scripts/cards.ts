/** Publishes immutable, hash-named files to the public AjKadri/lavra-cards repo (GitHub Pages) and waits until served. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createCardFetcher } from '../src/card.ts';

const REPO = process.env.CARDS_REPO ?? 'lavra-cards';
const run = (cmd: string, args: string[], cwd?: string) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

export function cardsBase(): string {
  const login = run('gh', ['api', 'user', '-q', '.login']);
  return `https://${login.toLowerCase()}.github.io/${REPO}`;
}

/** files: path inside the repo -> exact content. Returns the URL of each. Nothing is overwritten that already has other content. */
export async function publish(files: Record<string, string>, message: string): Promise<Record<string, string>> {
  const login = run('gh', ['api', 'user', '-q', '.login']);
  const dir = mkdtempSync(join(tmpdir(), 'cards-'));
  run('gh', ['repo', 'clone', `${login}/${REPO}`, dir]);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  run('git', ['add', '-A'], dir);
  if (run('git', ['status', '--porcelain'], dir)) {
    run('git', ['commit', '-m', message], dir);
    run('git', ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'push', 'origin', 'HEAD'], dir);
  }
  const base = cardsBase();
  const urls = Object.fromEntries(Object.keys(files).map((p) => [p, `${base}/${p}`]));
  const fetchCard = createCardFetcher();
  for (const [path, url] of Object.entries(urls)) {
    process.stdout.write(`waiting for ${url} `);
    for (let i = 0; ; i++) {
      const got = await fetchCard(url);
      if (got.kind === 'ok' && got.sha256 === sha256(files[path])) { console.log(' served'); break; }
      if (i > 60) throw new Error('GitHub Pages did not serve the file within 10 minutes; re-run later');
      process.stdout.write('.');
      await new Promise((r) => setTimeout(r, 10_000));
    }
  }
  return urls;
}
