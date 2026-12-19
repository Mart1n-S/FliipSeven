/**
 * The examples of the "Comment jouer" section of the home screen. Each one
 * is a tiny round: a starting table, then steps (a card drawn, a card given
 * to someone, the outcome) turned into frames that the scene plays one
 * after the other.
 */

/** Face of a mini card: a number, a bonus, or an action card. */
export type Face = number | '×2' | `+${number}` | 'sc' | 'stop' | 'three'

/** `dup`: the duplicate number (shown in red). `gone`: discarded (crossed out). */
export type Mark = 'dup' | 'gone'

export interface MiniCard {
  readonly key: string
  readonly face: Face
  readonly mark: Mark | null
  /** 1, 2 or 3 on the cards dealt by a Trois à la suite. */
  readonly badge: number | null
}

export type RowStatus = 'idle' | 'turn' | 'stayed' | 'frozen' | 'busted' | 'flip7' | 'winner'

export interface MiniRow {
  /** Only on the examples with several players. */
  readonly name: string | null
  /** Seat color of the player. */
  readonly seat: number
  readonly cards: readonly MiniCard[]
  readonly status: RowStatus
  /** End-of-game example only: the game total of the player. */
  readonly total: number | null
}

export type Tone = 'good' | 'bad' | 'gold' | 'second' | 'frozen'

export interface Outcome {
  readonly text: string
  readonly tone: Tone
}

export interface Frame {
  readonly rows: readonly MiniRow[]
  readonly outcome: Outcome | null
  /** How long the previous frame stays on screen before this one (ms). */
  readonly delay: number
}

export interface Scene {
  readonly id: string
  readonly title: string
  readonly caption: string
  /** What the example shows, in words: the animation is hidden from screen readers. */
  readonly summary: string
  /** `cards`: rows of cards. `totals`: game totals racing to 200. */
  readonly kind: 'cards' | 'totals'
  readonly frames: readonly Frame[]
}

/** Pause before the first card, between two cards, and before an outcome. */
export const FIRST_MS = 900
export const CARD_MS = 700
export const BEAT_MS = 1000

const FLIP7_BONUS = 15

/** Score shown on a row: what it would bring if the round ended now. */
export function rowScore(row: MiniRow): number {
  if (row.total !== null) return row.total
  if (row.status === 'busted') return 0
  // A duplicate never adds anything: it eliminates, or the Seconde Chance
  // discards it.
  const numbers = new Set<number>()
  let factor = 1
  let bonus = 0
  for (const card of row.cards) {
    if (card.mark === 'gone') continue
    if (typeof card.face === 'number') numbers.add(card.face)
    else if (card.face === '×2') factor = 2
    else if (card.face.startsWith('+')) bonus += Number(card.face.slice(1))
  }
  const sum = [...numbers].reduce((total, value) => total + value, 0)
  return sum * factor + bonus + (row.status === 'flip7' ? FLIP7_BONUS : 0)
}

// --- Building the frames -------------------------------------------------

type Stage = Omit<Frame, 'delay'>
type Change = (stage: Stage) => Stage

function changeRow(stage: Stage, index: number, change: (row: MiniRow) => MiniRow): Stage {
  return { ...stage, rows: stage.rows.map((row, i) => (i === index ? change(row) : row)) }
}

function card(face: Face, key: string, extra: { mark?: Mark; badge?: number } = {}): MiniCard {
  return { key, face, mark: extra.mark ?? null, badge: extra.badge ?? null }
}

/** A player with these cards already in front of them. */
function row(
  seat: number,
  faces: readonly Face[],
  status: RowStatus,
  name: string | null = null,
): MiniRow {
  return {
    name,
    seat,
    status,
    total: null,
    cards: faces.map((face, i) => card(face, `${seat}-start-${i}`)),
  }
}

/** A player of the end-of-game example, with their game total. */
function totalRow(seat: number, name: string, total: number): MiniRow {
  return { name, seat, status: 'idle', total, cards: [] }
}

/** The player of row `at` draws a card. */
const draw =
  (at: number, face: Face, extra: { mark?: Mark; badge?: number } = {}): Change =>
  (stage) =>
    changeRow(stage, at, (r) => ({
      ...r,
      cards: [...r.cards, card(face, `${at}-draw-${r.cards.length}`, extra)],
    }))

/** Mark (or unmark) the card at `position` on row `at`. */
const mark =
  (at: number, position: number, value: Mark | null): Change =>
  (stage) =>
    changeRow(stage, at, (r) => ({
      ...r,
      cards: r.cards.map((c, i) => (i === position ? { ...c, mark: value } : c)),
    }))

/** The last card of row `from` is given to the player of row `to`. */
const give =
  (from: number, to: number): Change =>
  (stage) => {
    const moved = stage.rows[from]?.cards.at(-1)
    if (moved === undefined) return stage
    const taken = changeRow(stage, from, (r) => ({ ...r, cards: r.cards.slice(0, -1) }))
    return changeRow(taken, to, (r) => ({ ...r, cards: [...r.cards, moved] }))
  }

const status =
  (at: number, value: RowStatus): Change =>
  (stage) =>
    changeRow(stage, at, (r) => ({ ...r, status: value }))

const addPoints =
  (at: number, points: number): Change =>
  (stage) =>
    changeRow(stage, at, (r) => ({ ...r, total: (r.total ?? 0) + points }))

const say =
  (text: string, tone: Tone): Change =>
  (stage) => ({ ...stage, outcome: { text, tone } })

/** Play the steps from the starting table: one frame per step. */
function frames(
  rows: readonly MiniRow[],
  steps: readonly (readonly [delay: number, ...changes: Change[]])[],
): Frame[] {
  const all: Frame[] = [{ rows, outcome: null, delay: 0 }]
  let stage: Stage = { rows, outcome: null }
  for (const [delay, ...changes] of steps) {
    stage = changes.reduce((current, change) => change(current), stage)
    all.push({ ...stage, delay })
  }
  return all
}

// --- The examples ----------------------------------------------------------

export const HOW_TO_PLAY_SCENES: readonly Scene[] = [
  {
    id: 'draw',
    title: 'Piocher ou s’arrêter',
    caption:
      'Chaque carte rapporte sa valeur. On pioche tant qu’on veut, puis on s’arrête pour garder ses points.',
    summary: 'Exemple : le joueur pioche 5, 9 puis 2, s’arrête et garde 16 points.',
    kind: 'cards',
    frames: frames(
      [row(0, [], 'turn')],
      [
        [FIRST_MS, draw(0, 5)],
        [CARD_MS, draw(0, 9)],
        [CARD_MS, draw(0, 2)],
        [BEAT_MS, status(0, 'stayed'), say('Points gardés : 16', 'good')],
      ],
    ),
  },
  {
    id: 'bust',
    title: 'Doublon',
    caption: 'Un numéro qu’on a déjà devant soi : éliminé, la manche ne rapporte rien.',
    summary:
      'Exemple : avec 5, 9 et 2 devant lui, le joueur pioche un deuxième 9. Il est éliminé et marque 0 point.',
    kind: 'cards',
    frames: frames(
      [row(1, [5, 9, 2], 'turn')],
      [
        [FIRST_MS, draw(0, 9, { mark: 'dup' }), mark(0, 1, 'dup')],
        [BEAT_MS, status(0, 'busted'), say('Éliminé : 0 point', 'bad')],
      ],
    ),
  },
  {
    id: 'flip7',
    title: 'Flip 7',
    caption:
      'Sept numéros différents : la manche s’arrête aussitôt et rapporte 15 points de bonus.',
    summary:
      'Exemple : 5, 9, 2, 11, 0, 7 et 3 font sept numéros différents, soit 37 points plus 15 de bonus : 52.',
    kind: 'cards',
    frames: frames(
      [row(2, [5, 9, 2], 'turn')],
      [
        [FIRST_MS, draw(0, 11)],
        [CARD_MS, draw(0, 0)],
        [CARD_MS, draw(0, 7)],
        [CARD_MS, draw(0, 3)],
        [BEAT_MS, status(0, 'flip7'), say('Flip 7 : 37 + 15 = 52', 'gold')],
      ],
    ),
  },
  {
    id: 'bonus',
    title: 'Cartes bonus',
    caption:
      'Le ×2 double la somme des numéros, puis les +2 à +10 s’ajoutent. Un bonus ne fait jamais de doublon.',
    summary:
      'Exemple : 5, 9 et 2 font 16, doublés par le ×2, plus 4 : le joueur s’arrête avec 36 points.',
    kind: 'cards',
    frames: frames(
      [row(3, [5, 9], 'turn')],
      [
        [FIRST_MS, draw(0, '×2')],
        [CARD_MS, draw(0, 2)],
        [CARD_MS, draw(0, '+4')],
        [BEAT_MS, status(0, 'stayed'), say('Points gardés : 16 × 2 + 4 = 36', 'good')],
      ],
    ),
  },
  {
    id: 'second-chance',
    title: 'Seconde Chance',
    caption:
      'Elle annule un doublon : le numéro en double et la Seconde Chance partent à la défausse, et on continue.',
    summary:
      'Exemple : avec 5, 9 et une Seconde Chance, le joueur pioche un deuxième 9. Ce 9 et la Seconde Chance sont défaussés : il reste en jeu avec 14 points.',
    kind: 'cards',
    frames: frames(
      [row(4, [5, 9], 'turn')],
      [
        [FIRST_MS, draw(0, 'sc')],
        [CARD_MS + 200, draw(0, 9, { mark: 'dup' }), mark(0, 1, 'dup')],
        [
          BEAT_MS,
          mark(0, 3, 'gone'),
          mark(0, 2, 'gone'),
          mark(0, 1, null),
          say('Sauvé : reste en jeu avec 14 points', 'second'),
        ],
      ],
    ),
  },
  {
    id: 'stop',
    title: 'Carte Stop',
    caption:
      'On la donne à un joueur encore en jeu, soi-même compris : il sort de la manche et garde ses points.',
    summary:
      'Exemple : Léa pioche une carte Stop et la donne à Tom, qui sort de la manche en gardant ses 18 points.',
    kind: 'cards',
    frames: frames(
      [row(0, [6, 3], 'turn', 'Léa'), row(1, [10, 8], 'idle', 'Tom')],
      [
        [FIRST_MS, draw(0, 'stop')],
        [BEAT_MS, give(0, 1)],
        [
          BEAT_MS,
          status(0, 'idle'),
          status(1, 'frozen'),
          say('Carte Stop pour Tom : garde 18 points', 'frozen'),
        ],
      ],
    ),
  },
  {
    id: 'three',
    title: 'Trois à la suite',
    caption:
      'Le joueur choisi doit prendre les 3 cartes suivantes, sans pouvoir s’arrêter entre deux.',
    summary:
      'Exemple : Léa donne un Trois à la suite à Tom, qui a 8 et 5. Il reçoit 2, 10, puis un deuxième 8 : il est éliminé.',
    kind: 'cards',
    frames: frames(
      [row(0, [4, 7], 'turn', 'Léa'), row(1, [8, 5], 'idle', 'Tom')],
      [
        [FIRST_MS, draw(0, 'three')],
        [BEAT_MS, give(0, 1), status(0, 'idle'), status(1, 'turn')],
        [CARD_MS, draw(1, 2, { badge: 1 })],
        [CARD_MS, draw(1, 10, { badge: 2 })],
        [CARD_MS, draw(1, 8, { badge: 3, mark: 'dup' }), mark(1, 0, 'dup')],
        [BEAT_MS, status(1, 'busted'), say('Tom pioche un 8 en double : éliminé', 'bad')],
      ],
    ),
  },
  {
    id: 'end',
    title: 'Fin de partie',
    caption:
      'Dès qu’un joueur atteint 200 points à la fin d’une manche, la partie s’arrête : le plus haut total l’emporte.',
    summary:
      'Exemple : à la fin de la manche, Léa passe de 186 à 207 points, Tom finit à 194 et Inès à 175. Léa dépasse 200 avec le plus haut total et gagne la partie.',
    kind: 'totals',
    frames: frames(
      [totalRow(0, 'Léa', 186), totalRow(1, 'Tom', 178), totalRow(2, 'Inès', 152)],
      [
        [FIRST_MS + 300, addPoints(0, 21), addPoints(1, 16), addPoints(2, 23)],
        [BEAT_MS + 400, status(0, 'winner'), say('Léa gagne avec 207 points', 'gold')],
      ],
    ),
  },
]
