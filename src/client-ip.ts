/**
 * Who is asking, for the rate limit.
 *
 * Behind the host's Caddy, every request reaches the container from the Docker gateway, and Hermes's direct
 * requests (http://127.0.0.1:8787 on the host) do too. So the source address alone says nothing. The rule:
 * - X-Forwarded-For is believed only when the socket peer is loopback, the Docker gateway, or a configured proxy.
 * - From such a peer, a request WITHOUT X-Forwarded-For is local (Hermes on the host): not limited.
 *   Caddy always sets the header, so a public client cannot get that exemption.
 * - With the header, the client is its rightmost entry: the one our proxy added, not one the client sent.
 * - From any other peer the header is ignored and the peer itself is the client.
 */
import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';

export type Caller = { local: true } | { local: false; key: string };

const plain = (ip: string) => ip.replace(/^::ffff:/i, '');
const loopback = (ip: string) => ip === '::1' || /^127\./.test(ip);

/** The container's default gateway, from the kernel route table (Linux). Null elsewhere. */
export function dockerGateway(routeTable = '/proc/net/route'): string | null {
  try {
    for (const line of readFileSync(routeTable, 'utf8').split('\n').slice(1)) {
      const [, destination, gateway] = line.trim().split(/\s+/);
      if (destination === '00000000' && gateway && gateway !== '00000000') {
        return (gateway.match(/../g) ?? []).reverse().map((h) => parseInt(h, 16)).join('.'); // little-endian hex
      }
    }
  } catch { /* not Linux, or no route table */ }
  return null;
}

export function trustedPeers(extra = process.env.LAVRA_TRUSTED_PROXIES ?? '', gateway = dockerGateway()): (peer: string) => boolean {
  const set = new Set([gateway, ...extra.split(',').map((s) => s.trim())].filter((s): s is string => Boolean(s)).map(plain));
  return (peer) => loopback(peer) || set.has(peer);
}

export function callerOf(peerAddress: string | undefined, forwardedFor: string | string[] | undefined, trusted: (peer: string) => boolean): Caller {
  const peer = plain(peerAddress ?? '');
  if (!trusted(peer)) return { local: false, key: peer || 'unknown' };
  const header = Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor;
  if (header === undefined) return { local: true };
  const rightmost = plain(header.split(',').map((s) => s.trim()).filter(Boolean).pop() ?? '');
  // An empty or garbled header from a trusted peer is still a forwarded request: limit it under one shared key.
  return { local: false, key: isIP(rightmost) ? rightmost : 'malformed-forwarded-for' };
}
