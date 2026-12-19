import { isIP } from 'node:net'
import { MAX_PLAYERS, MIN_PLAYERS } from '@/domain/rules/game'
import type { LogLevel } from './log'

export interface ServerConfig {
  readonly port: number
  /**
   * The only origin allowed to open a connection, e.g.
   * `https://flip7.example.org`. `null` in development: any origin.
   */
  readonly publicOrigin: string | null
  /**
   * Address of the reverse proxy in front of the server. Only requests
   * coming from it may tell the visitor's address (see `clientIp`).
   */
  readonly trustProxy: string | null
  readonly logLevel: LogLevel
  readonly maxRooms: number
  readonly maxPlayersPerRoom: number
  /**
   * On shutdown, how long games may go on before the server stops anyway.
   * Kept below the platform's grace period (600 s) so it ends cleanly.
   */
  readonly drainTimeoutMs: number
  /**
   * Folder of the built page (`vite build --mode multi`), served by this
   * server. `null`: no page (in development, Vite serves it).
   */
  readonly staticDir: string | null
}

const LOG_LEVELS: readonly LogLevel[] = ['debug', 'info', 'warn', 'error']

/**
 * Read the configuration from the environment. Throws with a clear
 * message on any invalid value: better to refuse to start than to run
 * with a setting that silently does something else.
 */
export function loadConfig(env: Record<string, string | undefined>): ServerConfig {
  return {
    port: integer(env, 'PORT', 3000, 1, 65_535),
    publicOrigin: origin(env.PUBLIC_ORIGIN),
    trustProxy: address(env.TRUST_PROXY),
    logLevel: logLevel(env.LOG_LEVEL),
    maxRooms: integer(env, 'MAX_ROOMS', 50, 1, 1000),
    maxPlayersPerRoom: integer(env, 'MAX_PLAYERS_PER_ROOM', MAX_PLAYERS, MIN_PLAYERS, MAX_PLAYERS),
    drainTimeoutMs: integer(env, 'DRAIN_TIMEOUT_MS', 570_000, 0, 3_600_000),
    staticDir: optional(env.STATIC_DIR),
  }
}

function integer(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[name]
  if (raw === undefined || raw.trim() === '') return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max} (got "${raw}").`)
  }
  return value
}

function origin(raw: string | undefined): string | null {
  if (raw === undefined || raw.trim() === '') return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error(`PUBLIC_ORIGIN must be a URL such as https://flip7.example.org (got "${raw}").`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`PUBLIC_ORIGIN must use http or https (got "${raw}").`)
  }
  return url.origin
}

function optional(raw: string | undefined): string | null {
  return raw === undefined || raw.trim() === '' ? null : raw.trim()
}

function address(raw: string | undefined): string | null {
  if (raw === undefined || raw.trim() === '') return null
  if (isIP(raw.trim()) === 0) throw new Error(`TRUST_PROXY must be an IP address (got "${raw}").`)
  return raw.trim()
}

function logLevel(raw: string | undefined): LogLevel {
  if (raw === undefined || raw.trim() === '') return 'info'
  const level = raw.trim().toLowerCase() as LogLevel
  if (!LOG_LEVELS.includes(level)) {
    throw new Error(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')} (got "${raw}").`)
  }
  return level
}
