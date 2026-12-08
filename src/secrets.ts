/** Secrets come from files (Compose mounts them under /run/secrets), never from environment variables. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SECRETS_DIR = process.env.LAVRA_SECRETS_DIR || '/run/secrets';

/** The file's content, trimmed; undefined when the file does not exist. Any other read error stops the server. */
export function readSecret(name: string, dir = SECRETS_DIR): string | undefined {
  try {
    return readFileSync(join(dir, name), 'utf8').trim() || undefined;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new Error(`secret ${name} exists but cannot be read: ${(e as Error).message}`);
  }
}
