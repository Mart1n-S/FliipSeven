/**
 * Counts actions per key (an address) over a sliding window, e.g. "at most
 * 6 rooms created per address every 10 minutes".
 *
 * This is the server's main defence against flooding: the protections in
 * front of it only see the WebSocket handshake, never the messages that
 * follow on an open connection.
 */
export class WindowLimiter {
  private readonly hits = new Map<string, number[]>()
  private readonly limit: number
  private readonly windowMs: number
  private readonly now: () => number

  constructor(limit: number, windowMs: number, now: () => number = Date.now) {
    this.limit = limit
    this.windowMs = windowMs
    this.now = now
  }

  /** Record one action; `false` when the key is over its limit (nothing is recorded then). */
  tryHit(key: string): boolean {
    const now = this.now()
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs)
    if (recent.length >= this.limit) {
      this.hits.set(key, recent)
      return false
    }
    recent.push(now)
    this.hits.set(key, recent)
    return true
  }

  /** Forget keys with no recent action, so the map does not grow forever. */
  prune(): void {
    const now = this.now()
    for (const [key, times] of this.hits) {
      if (times.every((t) => now - t >= this.windowMs)) this.hits.delete(key)
    }
  }
}

/**
 * Smooths the messages of one connection: up to `burst` at once, then
 * `perSecond` on average. A phone playing normally sends a few messages
 * per minute; a script flooding the room hits the ceiling at once.
 */
export class TokenBucket {
  private tokens: number
  private last: number
  private readonly perSecond: number
  private readonly burst: number
  private readonly now: () => number

  constructor(perSecond: number, burst: number, now: () => number = Date.now) {
    this.perSecond = perSecond
    this.burst = burst
    this.now = now
    this.tokens = burst
    this.last = now()
  }

  tryTake(): boolean {
    const now = this.now()
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.last) / 1000) * this.perSecond)
    this.last = now
    if (this.tokens < 1) return false
    this.tokens -= 1
    return true
  }
}

/** Counts open connections per address. */
export class ConnectionCounter {
  private readonly open = new Map<string, number>()
  private readonly limit: number

  constructor(limit: number) {
    this.limit = limit
  }

  /** `false` when this address already has too many connections. */
  tryOpen(key: string): boolean {
    const count = this.open.get(key) ?? 0
    if (count >= this.limit) return false
    this.open.set(key, count + 1)
    return true
  }

  close(key: string): void {
    const count = (this.open.get(key) ?? 0) - 1
    if (count <= 0) this.open.delete(key)
    else this.open.set(key, count)
  }
}
