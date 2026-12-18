import { isIP } from 'node:net'
import type { IncomingMessage } from 'node:http'

/**
 * Address used to limit how often a player may create or join rooms.
 *
 * Behind Cloudflare and a reverse proxy, the connection comes from the
 * proxy, and the last address of `X-Forwarded-For` may be a Cloudflare edge
 * shared by many visitors. Cloudflare gives the visitor's own address in
 * `CF-Connecting-IP`, trusted only when the connection comes from the
 * configured proxy (`trustedProxy`).
 *
 * ONLY for rate limiting. Never use it to grant or refuse anything else
 * (host role, kicks, trust): an address can be shared by a whole family
 * or a whole school, and the header is only as reliable as the network
 * in front of the server.
 */
export function clientIp(req: IncomingMessage, trustedProxy: string | null): string {
  const peer = normalizeAddress(req.socket.remoteAddress ?? '')
  if (trustedProxy === null || peer !== trustedProxy) return peer || 'unknown'

  const header = req.headers['cf-connecting-ip']
  const forwarded = typeof header === 'string' ? header.trim() : ''
  return isIP(forwarded) !== 0 ? normalizeAddress(forwarded) : peer
}

/** `::ffff:192.0.2.10` (IPv4 seen through an IPv6 socket) → `192.0.2.10`. */
export function normalizeAddress(address: string): string {
  return address.startsWith('::ffff:') && isIP(address.slice(7)) === 4 ? address.slice(7) : address
}
