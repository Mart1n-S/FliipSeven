// @vitest-environment node
import type { IncomingMessage } from 'node:http'
import { describe, expect, it } from 'vitest'
import { clientIp } from './clientIp'
import { ConnectionCounter, TokenBucket, WindowLimiter } from './rateLimit'
import { parseCreate, parseCredentials, parseEmpty, parseJoin, parseKick } from './validate'

function request(remoteAddress: string, headers: Record<string, string> = {}): IncomingMessage {
  return { socket: { remoteAddress }, headers } as unknown as IncomingMessage
}

const PROXY = '192.0.2.10'

describe('clientIp', () => {
  it("reads the visitor's address from Cloudflare when the request comes from the proxy", () => {
    const req = request(`::ffff:${PROXY}`, { 'cf-connecting-ip': '203.0.113.7' })
    expect(clientIp(req, PROXY)).toBe('203.0.113.7')
  })

  it('ignores the header from anyone else, so it cannot be forged', () => {
    const req = request('198.51.100.9', { 'cf-connecting-ip': '203.0.113.7' })
    expect(clientIp(req, PROXY)).toBe('198.51.100.9')
    expect(clientIp(req, null)).toBe('198.51.100.9')
  })

  it('never uses X-Forwarded-For, which ends with a Cloudflare address', () => {
    const req = request(PROXY, { 'x-forwarded-for': '203.0.113.7, 172.64.198.123' })
    expect(clientIp(req, PROXY)).toBe(PROXY)
  })

  it('falls back to the connection address when the header is missing or not an address', () => {
    expect(clientIp(request(PROXY), PROXY)).toBe(PROXY)
    expect(clientIp(request(PROXY, { 'cf-connecting-ip': 'evil' }), PROXY)).toBe(PROXY)
  })

  it('counts an IPv6 visitor by their /64: every address of it is theirs', () => {
    const from = (ip: string) => clientIp(request(PROXY, { 'cf-connecting-ip': ip }), PROXY)
    expect(from('2001:db8:0:7:a1b2:c3d4:e5f6:1')).toBe('2001:db8:0:7::/64')
    expect(from('2001:DB8:0:7::abcd')).toBe('2001:db8:0:7::/64')
    expect(from('2001:0db8:0000:0007:ffff:ffff:ffff:ffff')).toBe('2001:db8:0:7::/64')
    expect(from('2001:db8:0:8::1')).toBe('2001:db8:0:8::/64')
    expect(from('2001:db8::1')).toBe('2001:db8:0:0::/64')
    expect(from('64:ff9b::192.0.2.1')).toBe('64:ff9b:0:0::/64')
    expect(from('::5:6:7:192.0.2.1')).toBe('0:0:0:5::/64')
    expect(clientIp(request('::1'), null)).toBe('0:0:0:0::/64')
    expect(clientIp(request('fe80::1%eth0'), null)).toBe('fe80:0:0:0::/64')
    // An IPv4 seen through an IPv6 socket stays an IPv4.
    expect(clientIp(request('::ffff:198.51.100.9'), null)).toBe('198.51.100.9')
  })
})

describe('rate limits', () => {
  it('allows a number of actions per window, then refuses until it slides', () => {
    let now = 0
    const limiter = new WindowLimiter(2, 1000, () => now)
    expect(limiter.tryHit('a')).toBe(true)
    expect(limiter.tryHit('a')).toBe(true)
    expect(limiter.tryHit('a')).toBe(false)
    expect(limiter.tryHit('b')).toBe(true)
    now = 1000
    expect(limiter.tryHit('a')).toBe(true)
  })

  it('lets a burst of messages through, then the sustained rate', () => {
    let now = 0
    const bucket = new TokenBucket(2, 3, () => now)
    expect([bucket.tryTake(), bucket.tryTake(), bucket.tryTake(), bucket.tryTake()]).toEqual([
      true,
      true,
      true,
      false,
    ])
    now = 500
    expect(bucket.tryTake()).toBe(true)
    expect(bucket.tryTake()).toBe(false)
  })

  it('caps simultaneous connections per address', () => {
    const counter = new ConnectionCounter(2)
    expect(counter.tryOpen('a')).toBe(true)
    expect(counter.tryOpen('a')).toBe(true)
    expect(counter.tryOpen('a')).toBe(false)
    counter.close('a')
    expect(counter.tryOpen('a')).toBe(true)
  })
})

describe('payload validation', () => {
  it('accepts well-formed requests', () => {
    expect(parseCreate({ pseudo: 'Léa' })).toEqual({ pseudo: 'Léa' })
    expect(parseJoin({ code: 'ABC234', pseudo: 'Tom' })).toEqual({ code: 'ABC234', pseudo: 'Tom' })
    expect(parseCredentials({ roomId: 'r', memberId: 'm', token: 't' })).toEqual({
      roomId: 'r',
      memberId: 'm',
      token: 't',
    })
    expect(parseKick({ memberId: 'm', changeCode: true })).toEqual({
      memberId: 'm',
      changeCode: true,
    })
    expect(parseEmpty({})).toEqual({})
    expect(parseEmpty(undefined)).toEqual({})
  })

  it('refuses wrong types, extra fields and oversized values', () => {
    expect(parseCreate('Léa')).toBeNull()
    expect(parseCreate({ pseudo: 42 })).toBeNull()
    expect(parseCreate({ pseudo: 'Léa', admin: true })).toBeNull()
    expect(parseCreate({ pseudo: 'x'.repeat(81) })).toBeNull()
    expect(parseJoin({ code: 'ABC234' })).toBeNull()
    expect(parseCredentials({ roomId: 'r', memberId: 'm', token: 't'.repeat(65) })).toBeNull()
    expect(parseKick({ memberId: 'm', changeCode: 'yes' })).toBeNull()
    expect(parseEmpty({ x: 1 })).toBeNull()
    expect(parseEmpty([])).toBeNull()
  })
})
