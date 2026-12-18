import { PSEUDO_MAX_LENGTH, type Credentials } from './protocol'

export const SEAT_STORAGE_KEY = 'flip7:multiplayer-seat-v1'
export const PSEUDO_STORAGE_KEY = 'flip7:multiplayer-pseudo-v1'

/** Longest id or token the server hands out is 22 characters; anything far past that is junk. */
const MAX_FIELD_LENGTH = 64

type StorageSource = () => Storage

/** What a phone remembers between visits to come back to its seat. */
export interface MultiplayerStorage {
  loadSeat(): Credentials | null
  saveSeat(seat: Credentials): void
  /** Forget this seat (left, excluded, room closed). */
  forgetSeat(seat: Credentials): void
  /** Last pseudo typed, to fill the field next time. */
  loadPseudo(): string
  savePseudo(pseudo: string): void
}

/**
 * Keep the seat in two places:
 *  - the tab (`sessionStorage`): a reload finds this tab's own seat, even
 *    with other tabs of the same browser seated elsewhere;
 *  - the browser (`localStorage`): reopening the link in a new tab, from a
 *    chat app for instance, finds the last seat taken.
 */
export function browserMultiplayerStorage(
  local: StorageSource = () => window.localStorage,
  session: StorageSource = () => window.sessionStorage,
): MultiplayerStorage {
  return {
    loadSeat() {
      return readSeat(session) ?? readSeat(local)
    },
    saveSeat(seat) {
      const raw = JSON.stringify(seat)
      write(session, SEAT_STORAGE_KEY, raw)
      write(local, SEAT_STORAGE_KEY, raw)
    },
    forgetSeat(seat) {
      for (const storage of [session, local]) {
        // Another tab may have taken another seat since: leave that one.
        if (sameSeat(readSeat(storage), seat)) remove(storage, SEAT_STORAGE_KEY)
      }
    },
    loadPseudo() {
      const raw = read(local, PSEUDO_STORAGE_KEY) ?? ''
      return [...raw].slice(0, PSEUDO_MAX_LENGTH).join('')
    },
    savePseudo(pseudo) {
      write(local, PSEUDO_STORAGE_KEY, pseudo)
    },
  }
}

function readSeat(storage: StorageSource): Credentials | null {
  const raw = read(storage, SEAT_STORAGE_KEY)
  if (raw === null) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return null
    const { roomId, memberId, token } = value as Record<string, unknown>
    if (!isField(roomId) || !isField(memberId) || !isField(token)) return null
    return { roomId, memberId, token }
  } catch {
    return null
  }
}

function isField(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_FIELD_LENGTH
}

function sameSeat(a: Credentials | null, b: Credentials): boolean {
  return a !== null && a.roomId === b.roomId && a.memberId === b.memberId
}

// Storage can throw, even just reaching it (private browsing, quota,
// disabled): multiplayer still works, the phone just won't find its seat
// after a reload.
function read(storage: StorageSource, key: string): string | null {
  try {
    return storage().getItem(key)
  } catch {
    return null
  }
}

function write(storage: StorageSource, key: string, value: string): void {
  try {
    storage().setItem(key, value)
  } catch {
    // See above.
  }
}

function remove(storage: StorageSource, key: string): void {
  try {
    storage().removeItem(key)
  } catch {
    // See above.
  }
}
