import { createServer, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Server } from 'socket.io'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { SOCKET_PATH } from '@/infrastructure/multiplayer/protocol'
import { CryptoRandomProvider } from '@/infrastructure/random/CryptoRandomProvider'
import type { ServerConfig } from './config'
import { createHttpHandler } from './http'
import { silentLogger, type Logger } from './log'
import { guardedParser } from './net/guardedParser'
import type { Pacing } from './game/table'
import { attachRoomSockets, type Flip7Io, type Limits } from './net/roomSockets'
import { RoomRegistry, type RegistryOptions } from './rooms/RoomRegistry'
import { loadSite } from './site'

export interface Flip7Server {
  readonly httpServer: HttpServer
  readonly io: Flip7Io
  readonly registry: RoomRegistry
  /** Start listening; resolves with the port actually used (0 picks a free one). */
  listen(port?: number): Promise<number>
  /**
   * Graceful shutdown: refuse new players at once (readiness goes to 503),
   * let the games in progress finish, then stop. Never longer than
   * `drainTimeoutMs`.
   */
  drain(): Promise<void>
  /** Stop now. */
  close(): Promise<void>
}

export interface ServerDeps {
  readonly logger?: Logger
  readonly random?: RandomProvider
  readonly limits?: Partial<Limits>
  /** How fast the server plays its own steps (the deal...). */
  readonly pacing?: Partial<Pacing>
  /** How late the server acts on a countdown that ran out (ms). */
  readonly clockGraceMs?: number
  readonly registry?: Partial<
    Pick<RegistryOptions, 'now' | 'ids' | 'emptyRoomTtlMs' | 'hostGraceMs' | 'clocks'>
  >
  /** How often expired rooms are cleaned up. */
  readonly sweepIntervalMs?: number
  /** How often a draining server checks whether the games are over. */
  readonly drainPollMs?: number
}

// Socket.IO heartbeat: well under the idle timeouts of the proxies in
// front (60 s and 100 s), so a quiet connection is never cut.
const PING_INTERVAL_MS = 25_000
const PING_TIMEOUT_MS = 20_000
// The largest legitimate message is a few hundred bytes.
const MAX_MESSAGE_BYTES = 16 * 1024

/**
 * Connections the server takes at once: every seat of every room, twice.
 * After a network cut, a phone's old connection stays open until its
 * heartbeat times out (up to 45 s) while the new one comes in: a whole
 * server of players coming back at once must all get in, since Socket.IO
 * does not retry a refused connection by itself. Memory follows the
 * connections (about 35 KB each, measured), so this is what keeps the
 * server under the memory limit of its container.
 *
 * Known limit: this covers one generation of such leftover connections.
 * Two cuts within 45 s on a full server leave two, and the phones refused
 * stay offline until they reload the page once those have timed out. A
 * restart of the server cannot cause it: the new one starts empty. Left
 * as is on purpose: a cap raised without a measurement is arbitrary again.
 */
export function connectionCap(maxRooms: number, maxPlayersPerRoom: number): number {
  return maxRooms * maxPlayersPerRoom * 2
}

export function createFlip7Server(config: ServerConfig, deps: ServerDeps = {}): Flip7Server {
  const logger = deps.logger ?? silentLogger
  let draining = false

  const registry = new RoomRegistry({
    maxRooms: config.maxRooms,
    maxPlayersPerRoom: config.maxPlayersPerRoom,
    ...deps.registry,
  })

  const site =
    config.staticDir === null
      ? null
      : loadSite(config.staticDir, { publicOrigin: config.publicOrigin })
  if (site !== null) logger.info('page loaded', { files: site.fileCount })

  const httpServer = createServer(createHttpHandler({ isDraining: () => draining, site }))

  const io: Flip7Io = new Server(httpServer, {
    path: SOCKET_PATH,
    // WebSocket only: no HTTP long-polling, which would need every request
    // of a player to reach the same server (two run side by side during
    // an update).
    transports: ['websocket'],
    serveClient: false,
    maxHttpBufferSize: MAX_MESSAGE_BYTES,
    // Nesting checked and binary refused before any JSON.parse.
    parser: guardedParser,
    pingInterval: PING_INTERVAL_MS,
    pingTimeout: PING_TIMEOUT_MS,
    // Only pages of our own site may connect (stops another site from
    // opening a connection on a visitor's behalf).
    allowRequest: (req, callback) =>
      callback(null, originAllowed(req.headers.origin, config.publicOrigin)),
  })

  const rooms = attachRoomSockets(io, {
    registry,
    logger,
    random: deps.random ?? new CryptoRandomProvider(),
    trustProxy: config.trustProxy,
    isDraining: () => draining,
    limits: {
      maxConnections: connectionCap(config.maxRooms, config.maxPlayersPerRoom),
      ...deps.limits,
    },
    pacing: deps.pacing,
    clockGraceMs: deps.clockGraceMs,
  })

  const sweepTimer = setInterval(() => rooms.sweep(), deps.sweepIntervalMs ?? 60_000)
  sweepTimer.unref()

  function close(): Promise<void> {
    clearInterval(sweepTimer)
    rooms.stop()
    return new Promise((resolve) => {
      // Closes every connection, then the HTTP server underneath.
      void io.close(() => resolve())
    })
  }

  return {
    httpServer,
    io,
    registry,
    listen(port = config.port) {
      return new Promise((resolve, reject) => {
        httpServer.once('error', reject)
        httpServer.listen(port, () => {
          httpServer.off('error', reject)
          resolve((httpServer.address() as AddressInfo).port)
        })
      })
    },
    async drain() {
      if (!draining) {
        draining = true
        rooms.announceDraining()
        logger.info('draining', { games: registry.activeGamesCount })
      }
      const deadline = Date.now() + config.drainTimeoutMs
      const pollMs = deps.drainPollMs ?? 2000
      while (registry.activeGamesCount > 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, pollMs))
      }
      logger.info('stopping', { games: registry.activeGamesCount })
      await close()
    },
    close,
  }
}

/** `null` public origin (development): any origin. Otherwise an exact match. */
export function originAllowed(origin: string | undefined, publicOrigin: string | null): boolean {
  if (publicOrigin === null) return true
  return origin === publicOrigin
}
