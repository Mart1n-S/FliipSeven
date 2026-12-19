import { isIP } from 'node:net'
import type { IncomingMessage } from 'node:http'

/**
 * Address used to limit how often a player may create or join rooms. For
 * IPv6, the /64 network rather than the address: a home or a phone gets a
 * whole /64 and may pick any address in it, so counting addresses one by
 * one would let a single visitor slip past every limit.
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
  if (trustedProxy === null || peer !== trustedProxy) return peer ? network(peer) : 'unknown'

  const header = req.headers['cf-connecting-ip']
  const forwarded = typeof header === 'string' ? header.trim() : ''
  return network(isIP(forwarded) !== 0 ? normalizeAddress(forwarded) : peer)
}

/** IPv4: the address itself. IPv6: its /64, e.g. `2001:db8:0:7::/64`. */
function network(address: string): string {
  if (isIP(address) !== 6) return address
  return `${ipv6Groups(address).slice(0, 4).join(':')}::/64`
}

/** The eight groups of an IPv6 address, `::` expanded, without leading zeros. */
function ipv6Groups(address: string): string[] {
  // A trailing IPv4 (64:ff9b::192.0.2.1) is the last two groups, never
  // part of the /64: it only has to count as two. A zone (fe80::1%eth0)
  // stays stuck to the last group, out of the /64 as well.
  const text = address.replace(/\d+\.\d+\.\d+\.\d+$/, '0:0')
  const [head = '', tail] = text.split('::')
  const left = head === '' ? [] : head.split(':')
  const right = tail === undefined || tail === '' ? [] : tail.split(':')
  const zeros = tail === undefined ? [] : Array<string>(8 - left.length - right.length).fill('0')
  return [...left, ...zeros, ...right].map((group) => parseInt(group, 16).toString(16))
}

/** `::ffff:192.0.2.10` (IPv4 seen through an IPv6 socket) → `192.0.2.10`. */
export function normalizeAddress(address: string): string {
  return address.startsWith('::ffff:') && isIP(address.slice(7)) === 4 ? address.slice(7) : address
}
