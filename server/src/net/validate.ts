import type {
  CreateRoomRequest,
  Credentials,
  JoinRoomRequest,
  KickRequest,
  ResolveRequest,
} from '@/infrastructure/multiplayer/protocol'
import { MAX_PLAYERS } from '@/domain/rules/game'

/**
 * Checks of every payload a phone sends. TypeScript types say nothing at
 * run time: a modified client can send anything, so each message is
 * checked field by field and refused when anything is off. Lengths are
 * bounded so no field can carry a large blob.
 */

type Fields = Record<string, unknown>

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function shortString(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max
}

/** Only these keys, so nothing unexpected slips through. */
function onlyKeys(value: Fields, keys: readonly string[]): boolean {
  return Object.keys(value).every((k) => keys.includes(k))
}

const ID_MAX = 64
// Pseudos are checked properly by the registry (normalizePseudo); this
// only stops absurd payloads before they reach it.
const RAW_PSEUDO_MAX = 80
const RAW_CODE_MAX = 16

export function parseCreate(raw: unknown): CreateRoomRequest | null {
  if (!isObject(raw) || !onlyKeys(raw, ['pseudo'])) return null
  return shortString(raw.pseudo, RAW_PSEUDO_MAX) ? { pseudo: raw.pseudo } : null
}

export function parseJoin(raw: unknown): JoinRoomRequest | null {
  if (!isObject(raw) || !onlyKeys(raw, ['code', 'pseudo'])) return null
  if (!shortString(raw.code, RAW_CODE_MAX) || !shortString(raw.pseudo, RAW_PSEUDO_MAX)) return null
  return { code: raw.code, pseudo: raw.pseudo }
}

export function parseCredentials(raw: unknown): Credentials | null {
  if (!isObject(raw) || !onlyKeys(raw, ['roomId', 'memberId', 'token'])) return null
  if (
    !shortString(raw.roomId, ID_MAX) ||
    !shortString(raw.memberId, ID_MAX) ||
    !shortString(raw.token, ID_MAX)
  ) {
    return null
  }
  return { roomId: raw.roomId, memberId: raw.memberId, token: raw.token }
}

export function parseKick(raw: unknown): KickRequest | null {
  if (!isObject(raw) || !onlyKeys(raw, ['memberId', 'changeCode'])) return null
  if (!shortString(raw.memberId, ID_MAX) || typeof raw.changeCode !== 'boolean') return null
  return { memberId: raw.memberId, changeCode: raw.changeCode }
}

/** Messages that carry nothing: an empty object (or nothing at all). */
export function parseResolve(raw: unknown): ResolveRequest | null {
  if (!isObject(raw) || !onlyKeys(raw, ['target'])) return null
  const target = raw.target
  if (typeof target !== 'number' || !Number.isInteger(target)) return null
  return target >= 0 && target < MAX_PLAYERS ? { target } : null
}

export function parseEmpty(raw: unknown): Record<string, never> | null {
  if (raw === undefined || raw === null) return {}
  return isObject(raw) && Object.keys(raw).length === 0 ? {} : null
}
