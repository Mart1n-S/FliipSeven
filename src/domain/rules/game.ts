import type { Card } from '@/domain/entities/Card'
import type { GameState } from '@/domain/entities/GameState'
import { createPlayer, type Player } from '@/domain/entities/Player'
import { createPlayerId } from '@/domain/value-objects/PlayerId'

/** Points threshold that triggers end-of-game evaluation. */
export const WIN_THRESHOLD = 200

/** Minimum number of players supported by the V1 (one deck). */
export const MIN_PLAYERS = 2

/** Maximum number of players supported by the V1 (one deck). */
export const MAX_PLAYERS = 18

function normalizePseudo(pseudo: string): string {
  return pseudo.trim()
}

function validatePseudos(pseudos: readonly string[]): readonly string[] {
  if (pseudos.length < MIN_PLAYERS || pseudos.length > MAX_PLAYERS) {
    throw new Error(
      `Player count must be between ${MIN_PLAYERS} and ${MAX_PLAYERS} (got ${pseudos.length}).`,
    )
  }

  const cleaned = pseudos.map(normalizePseudo)

  for (const pseudo of cleaned) {
    if (pseudo.length === 0) {
      throw new Error('Player pseudos cannot be empty.')
    }
  }

  const seen = new Set<string>()
  for (const pseudo of cleaned) {
    const key = pseudo.toLocaleLowerCase()
    if (seen.has(key)) {
      throw new Error(`Duplicate pseudo: "${pseudo}".`)
    }
    seen.add(key)
  }

  return cleaned
}

/**
 * Build a fresh GameState from a list of pseudos and a (typically
 * shuffled) deck. The dealer defaults to the first seat - the
 * `startGame` use-case then draws the first dealer at random, as the
 * rules require. The phase starts at `setup` - call `startRound` to
 * actually start playing.
 */
export function createGame(pseudos: readonly string[], deck: readonly Card[]): GameState {
  const cleanedPseudos = validatePseudos(pseudos)

  const players: Player[] = cleanedPseudos.map((pseudo, index) =>
    createPlayer(createPlayerId(`p${index + 1}`), pseudo),
  )

  return {
    players,
    dealerIndex: 0,
    deck: [...deck],
    discard: [],
    round: null,
    phase: 'setup',
    roundNumber: 0,
    pendingAction: null,
    forcedDraws: null,
    actionQueue: [],
    dealQueue: null,
  }
}

export function isGameOver(game: Pick<GameState, 'phase'>): boolean {
  return game.phase === 'finished'
}

/**
 * Official end-of-game rule, evaluated at the end of every round:
 * "si au moins un joueur a atteint ou dépassé 200 points, la partie prend
 * fin [...]. Il ne peut y avoir qu'un seul vainqueur. En cas d'égalité,
 * jouez une nouvelle manche pour départager tous les joueurs."
 *
 * Returns `true` only when the top total is >= {@link WIN_THRESHOLD}
 * AND held by a single player. A tie at the top (even above 200) means
 * the game goes on with a tie-break round involving every player.
 */
export function hasSingleWinner(players: readonly Player[]): boolean {
  const leaders = getLeaders(players)
  const top = leaders[0]
  return top !== undefined && top.totalScore >= WIN_THRESHOLD && leaders.length === 1
}

/**
 * `true` while the game is still running although at least one player
 * reached {@link WIN_THRESHOLD}: the leaders are tied, so the current /
 * next round is a tie-break round ("manche de départage").
 */
export function isTieBreakRound(game: Pick<GameState, 'phase' | 'players'>): boolean {
  if (game.phase === 'finished' || game.phase === 'setup') return false
  return game.players.some((p) => p.totalScore >= WIN_THRESHOLD)
}

/** Every player sharing the highest total score (empty when no player). */
export function getLeaders(players: readonly Player[]): readonly Player[] {
  if (players.length === 0) return []
  const top = Math.max(...players.map((p) => p.totalScore))
  return players.filter((p) => p.totalScore === top)
}

/** Players sorted by total score descending. Ties keep insertion order (stable sort). */
export function getStandings(game: Pick<GameState, 'players'>): readonly Player[] {
  return [...game.players].sort((a, b) => b.totalScore - a.totalScore)
}

/**
 * The winner once the game is finished, `null` while it is still running.
 * Thanks to the tie-break rule (see {@link hasSingleWinner}) a finished
 * game always has exactly one player holding the top score.
 */
export function getWinner(game: Pick<GameState, 'phase' | 'players'>): Player | null {
  if (!isGameOver(game)) return null
  return getStandings(game)[0] ?? null
}
