import {
  normalizeRoomCode,
  PSEUDO_MAX_LENGTH,
  type Credentials,
  type PublicRoom,
  type RoomPhase,
} from './protocol'

export const SEAT_STORAGE_KEY = 'flip7:multiplayer-seat-v1'
export const PSEUDO_STORAGE_KEY = 'flip7:multiplayer-pseudo-v1'

/** Longest id or token the server hands out is 22 characters; anything far past that is junk. */
const MAX_FIELD_LENGTH = 64

type StorageSource = () => Storage

/** The room of the saved seat, as last seen: enough for the home screen to offer a way back. */
export interface SavedRoom {
  /** `null` when not known (seat saved before this was kept). */
  readonly code: string | null
  readonly phase: RoomPhase | null
}

/** What a phone remembers between visits to come back to its seat. */
export interface MultiplayerStorage {
  /** Only the three fields the server expects: it refuses any other. */
  loadSeat(): Credentials | null
  /** The room of the saved seat, as last seen. `null`: no seat. */
  loadSavedRoom(): SavedRoom | null
  /** Save the seat, with the room as it is now (saved again on every change). */
  saveSeat(seat: Credentials, room?: Pick<PublicRoom, 'code' | 'phase'>): void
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
      return (readEntry(session) ?? readEntry(local))?.seat ?? null
    },
    loadSavedRoom() {
      const entry = readEntry(session) ?? readEntry(local)
      return entry === null ? null : { code: entry.code, phase: entry.phase }
    },
    saveSeat(seat, room) {
      const { roomId, memberId, token } = seat
      const raw = JSON.stringify({ roomId, memberId, token, code: room?.code, phase: room?.phase })
      write(session, SEAT_STORAGE_KEY, raw)
      write(local, SEAT_STORAGE_KEY, raw)
    },
    forgetSeat(seat) {
      for (const storage of [session, local]) {
        // Another tab may have taken another seat since: leave that one.
        if (sameSeat(readEntry(storage)?.seat ?? null, seat)) remove(storage, SEAT_STORAGE_KEY)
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

interface SeatEntry extends SavedRoom {
  readonly seat: Credentials
}

function readEntry(storage: StorageSource): SeatEntry | null {
  const raw = read(storage, SEAT_STORAGE_KEY)
  if (raw === null) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return null
    const { roomId, memberId, token, code, phase } = value as Record<string, unknown>
    if (!isField(roomId) || !isField(memberId) || !isField(token)) return null
    return {
      seat: { roomId, memberId, token },
      code: typeof code === 'string' ? normalizeRoomCode(code) : null,
      phase: phase === 'lobby' || phase === 'playing' ? phase : null,
    }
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
