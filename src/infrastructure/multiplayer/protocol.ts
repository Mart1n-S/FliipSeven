import type { GameEvent, RoundEndSummary } from '@/application/session/GameSession'
import type { HistoryEntry } from '@/application/session/journal'
import type { VisibleGame } from '@/domain/entities/GameState'
import type { CardId } from '@/domain/value-objects/CardId'

/**
 * What the phones and the multiplayer server say to each other.
 *
 * Shared by both sides: the server imports it through the `@/` alias, so
 * a change here is checked against both ends at once. Everything that
 * travels is plain JSON. The server never trusts a payload: it validates
 * each one before use (see `server/src/net/validate.ts`).
 */

/** Room codes avoid 0/O and 1/I so they can be read out loud and typed without doubt. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const ROOM_CODE_LENGTH = 6
/** Longest pseudo, in characters (not bytes). */
export const PSEUDO_MAX_LENGTH = 20

const ROOM_CODE_PATTERN = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`)

/**
 * Clean what a player typed as a room code: upper case, spaces and dashes
 * removed. Returns `null` when it cannot be a valid code.
 */
export function normalizeRoomCode(raw: string): string | null {
  const code = raw.toUpperCase().replace(/[\s-]/g, '')
  return ROOM_CODE_PATTERN.test(code) ? code : null
}

/**
 * Clean a pseudo: Unicode-normalized, invisible and control characters
 * removed, inner spaces collapsed, trimmed. Returns `null` when nothing is
 * left or when it is longer than {@link PSEUDO_MAX_LENGTH} characters.
 */
export function normalizePseudo(raw: string): string | null {
  const pseudo = raw
    .normalize('NFC')
    // Control characters, zero-width and bidi overrides: invisible, or
    // able to scramble how the other names are displayed.
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
  const length = [...pseudo].length
  return length === 0 || length > PSEUDO_MAX_LENGTH ? null : pseudo
}

/** Two pseudos are the same if they only differ by case. */
export function samePseudo(a: string, b: string): boolean {
  return a.toLocaleLowerCase('fr') === b.toLocaleLowerCase('fr')
}

export type RoomPhase = 'lobby' | 'playing'

export interface PublicMember {
  readonly id: string
  readonly pseudo: string
  readonly connected: boolean
}

/** A room as every member sees it. Never contains a token. */
export interface PublicRoom {
  readonly id: string
  /** Code to join. Shown to every member so anyone can invite. */
  readonly code: string
  readonly hostId: string
  readonly phase: RoomPhase
  /** In join order, which is also the seating order once the game starts. */
  readonly members: readonly PublicMember[]
  readonly maxPlayers: number
}

/**
 * What a phone keeps to come back to its seat (reload, network drop).
 * The token is secret: it is the only proof of who the player is.
 */
export interface Credentials {
  readonly roomId: string
  readonly memberId: string
  readonly token: string
}

export interface JoinResult {
  readonly credentials: Credentials
  readonly room: PublicRoom
}

export type ErrorCode =
  | 'INVALID_REQUEST'
  | 'RATE_LIMITED'
  | 'SERVER_DRAINING'
  | 'TOO_MANY_ROOMS'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'GAME_STARTED'
  | 'PSEUDO_INVALID'
  | 'PSEUDO_TAKEN'
  | 'NOT_IN_ROOM'
  | 'NOT_HOST'
  | 'NOT_ENOUGH_PLAYERS'
  | 'PLAYER_DISCONNECTED'
  | 'UNKNOWN_MEMBER'
  /** Someone else must play now. */
  | 'NOT_YOUR_TURN'
  /** The table does not allow this move (anymore): a card was drawn meanwhile... */
  | 'MOVE_NOT_ALLOWED'
  /** The animation of a big moment is still playing on the phones. */
  | 'TOO_EARLY'

export type Ack<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: ErrorCode }

export interface CreateRoomRequest {
  readonly pseudo: string
}

export interface JoinRoomRequest {
  readonly code: string
  readonly pseudo: string
}

export interface KickRequest {
  readonly memberId: string
  /** Also replace the room code, so the kicked player cannot come back with it. */
  readonly changeCode: boolean
}

/**
 * A game as every phone sees it. The order of the deck never leaves the
 * server: only how many cards are left.
 */
export interface PublicGame {
  readonly table: VisibleGame
  readonly deckSize: number
  readonly discardSize: number
  readonly lastEvent: GameEvent | null
  readonly lastDrawnCardId: CardId | null
  /** Points of each seat in the round that just ended. */
  readonly lastRoundScores: readonly number[] | null
  readonly lastRoundEnd: RoundEndSummary | null
  /**
   * The member at each seat of `table.players`. `null` for a player who
   * left once the game was over (the results keep their name).
   */
  readonly seats: readonly (string | null)[]
  /** Between rounds: the members ready for the next round. */
  readonly ready: readonly string[]
  /**
   * The time left to whoever the game waits for: the player who draws or
   * stops, the one who gives a special card, or, between rounds once
   * someone is ready, everyone else. `null`: no clock runs.
   */
  readonly clock: TurnClock | null
}

/**
 * A countdown, in durations rather than dates: the phones' clocks do not
 * agree with the server's. A phone counts down from the moment it
 * receives the state.
 */
export interface TurnClock {
  /** The whole time given (ms): 30 s to draw or stop, 20 s to choose... */
  readonly totalMs: number
  /**
   * What is left when the state was sent (ms). More than `totalMs` while
   * the animation of a big moment plays: the countdown starts after it.
   */
  readonly leftMs: number
}

/**
 * A new state of the game, with the journal entries written since the
 * previous one: `entries` continue the journal from entry number `from`
 * (`0`: the whole journal).
 */
export interface GameUpdate {
  readonly game: PublicGame
  readonly from: number
  readonly entries: readonly HistoryEntry[]
}

export interface ResolveRequest {
  /** Seat of the player who receives the card. */
  readonly target: number
}

/** Messages a phone sends. Each one is answered through the acknowledgement callback. */
export interface ClientToServerEvents {
  'room:create': (req: CreateRoomRequest, ack: (res: Ack<JoinResult>) => void) => void
  'room:join': (req: JoinRoomRequest, ack: (res: Ack<JoinResult>) => void) => void
  'room:resume': (req: Credentials, ack: (res: Ack<JoinResult>) => void) => void
  'room:kick': (req: KickRequest, ack: (res: Ack<null>) => void) => void
  'room:new-code': (req: Record<string, never>, ack: (res: Ack<null>) => void) => void
  'room:start': (req: Record<string, never>, ack: (res: Ack<null>) => void) => void
  'room:leave': (req: Record<string, never>, ack: (res: Ack<null>) => void) => void
  /**
   * Give the seat up for good, even during a game (the player and their
   * score leave it). Sent with the seat's credentials, so it works from
   * any connection, including one that holds no seat yet.
   */
  'room:quit': (req: Credentials, ack: (res: Ack<null>) => void) => void
  /** On their turn: draw a card. */
  'game:draw': (req: Record<string, never>, ack: (res: Ack<null>) => void) => void
  /** On their turn: stop and keep the points. */
  'game:stay': (req: Record<string, never>, ack: (res: Ack<null>) => void) => void
  /** Give the special card just drawn to one of the possible players. */
  'game:resolve': (req: ResolveRequest, ack: (res: Ack<null>) => void) => void
  /** Between rounds: ready for the next one. It starts once everyone connected is. */
  'game:ready': (req: Record<string, never>, ack: (res: Ack<null>) => void) => void
  /** The host, once the game is over: everyone goes back to the waiting room. */
  'game:replay': (req: Record<string, never>, ack: (res: Ack<null>) => void) => void
  /** The whole game again, journal included (the phone missed an update). */
  'game:sync': (req: Record<string, never>, ack: (res: Ack<GameUpdate>) => void) => void
}

export type ClosedReason =
  /** The host excluded this player. */
  | 'kicked'
  /** The same seat was opened on another tab or phone. */
  | 'replaced'
  /** Nobody was left connected for too long. */
  | 'expired'
  /** The player gave their seat up from another tab or phone. */
  | 'quit'

/** Messages the server pushes. */
export interface ServerToClientEvents {
  /** The room changed (someone joined, left, the code changed, the game started...). */
  'room:state': (room: PublicRoom) => void
  /** This phone is no longer in the room. */
  'room:closed': (reason: ClosedReason) => void
  /** The game changed (a card, a turn, a round...). */
  'game:state': (update: GameUpdate) => void
  /** The server is being updated: no new room or game until it is back. */
  'server:draining': () => void
}

/** Path of the Socket.IO endpoint, the same in development and in production. */
export const SOCKET_PATH = '/socket.io/'

/**
 * How long the animation of a big moment (elimination, Flip 7, Stop,
 * Seconde Chance, Trois à la suite) plays online, the same on every phone
 * (ms). The server holds the game that long: no card comes, no move is
 * accepted, so nobody misses what happens next.
 */
export const HIGHLIGHT_MS = 4000
