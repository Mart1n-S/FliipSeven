import { describe, expect, it } from 'vitest'
import { drawCard, drawCardWithResult } from '@/application/use-cases/drawCard'
import { endRound } from '@/application/use-cases/endRound'
import { resolveAction } from '@/application/use-cases/resolveAction'
import { startGame } from '@/application/use-cases/startGame'
import { stayPlayer } from '@/application/use-cases/stayPlayer'
import { createDeck } from '@/domain/deck/createDeck'
import type {
  Card,
  FlipThreeCard,
  FreezeCard,
  ModifierCard,
  NumberCard,
  SecondChanceCard,
} from '@/domain/entities/Card'
import type { GameState } from '@/domain/entities/GameState'
import { createPlayerRoundState, type PlayerRoundState } from '@/domain/entities/PlayerRoundState'
import { shouldEndRound } from '@/domain/entities/RoundState'
import type { RandomProvider } from '@/domain/ports/RandomProvider'
import { getValidActionTargets } from '@/domain/rules/actions/targets'
import { createGame, getWinner, isTieBreakRound } from '@/domain/rules/game'
import { startRound } from '@/domain/rules/round'
import { createCardId } from '@/domain/value-objects/CardId'
import type { ModifierKind } from '@/domain/value-objects/ModifierKind'
import type { NumberValue } from '@/domain/value-objects/NumberValue'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'

/**
 * Règles officielles de Flip 7 (src/presentation/assets/rules/regles-flip7.pdf).
 *
 * Cette suite est le miroir du livret : un `describe` par section, un test
 * par règle, avec la phrase exacte du livret en commentaire. Les scénarios
 * passent par les vrais cas d'usage (drawCard -> resolveAction ->
 * stayPlayer -> endRound), avec un paquet entièrement maîtrisé.
 *
 * Vocabulaire : la carte « Stop » s'appelle `freeze` dans le code (le
 * joueur visé passe au statut `frozen`), « Trois à la suite » s'appelle
 * `flip-three`, « Seconde Chance » `second-chance`, et les cartes « Bonus »
 * sont des `modifier`.
 */

// ---------- cartes ----------

/** Carte Numéro du paquet (`copy` distingue les exemplaires d'une même valeur). */
function n(value: NumberValue, copy = 0): NumberCard {
  return { id: createCardId(`number-${value}-${copy}`), kind: 'number', value }
}

function bonus(modifier: ModifierKind): ModifierCard {
  return { id: createCardId(`modifier-${modifier}`), kind: 'modifier', modifier }
}

function stop(copy = 0): FreezeCard {
  return { id: createCardId(`action-freeze-${copy}`), kind: 'action', action: 'freeze' }
}

function three(copy = 0): FlipThreeCard {
  return { id: createCardId(`action-flip-three-${copy}`), kind: 'action', action: 'flip-three' }
}

function secondChance(copy = 0): SecondChanceCard {
  return {
    id: createCardId(`action-second-chance-${copy}`),
    kind: 'action',
    action: 'second-chance',
  }
}

// ---------- table de jeu ----------

interface Seat {
  readonly status?: PlayerStatus
  readonly numbers?: readonly NumberValue[]
  readonly bonus?: readonly ModifierKind[]
  readonly secondChance?: boolean
  /** Total des manches précédentes. */
  readonly total?: number
}

/**
 * Une manche en cours : les joueurs J1..Jn assis dans l'ordre, la pioche
 * `deck` (le haut du paquet est en premier) et c'est à `active` de jouer.
 */
function table(
  seats: readonly Seat[],
  deck: readonly Card[],
  options: { active?: number; dealer?: number; discard?: readonly Card[] } = {},
): GameState {
  const base = createGame(
    seats.map((_, i) => `J${i + 1}`),
    deck,
  )
  const playerStates: PlayerRoundState[] = seats.map((seat, i) => ({
    ...createPlayerRoundState(base.players[i]!.id),
    status: seat.status ?? 'active',
    numberCards: (seat.numbers ?? []).map(
      (value, j): NumberCard => ({
        id: createCardId(`row-${i}-${j}-n${value}`),
        kind: 'number',
        value,
      }),
    ),
    modifiers: (seat.bonus ?? []).map(
      (modifier): ModifierCard => ({
        id: createCardId(`row-${i}-${modifier}`),
        kind: 'modifier',
        modifier,
      }),
    ),
    secondChance:
      seat.secondChance === true
        ? { id: createCardId(`row-${i}-sc`), kind: 'action', action: 'second-chance' }
        : null,
  }))
  return {
    ...base,
    players: base.players.map((p, i) => ({ ...p, totalScore: seats[i]?.total ?? 0 })),
    dealerIndex: options.dealer ?? seats.length - 1,
    discard: [...(options.discard ?? [])],
    phase: 'in-round',
    roundNumber: 1,
    round: { playerStates, activePlayerIndex: options.active ?? 0 },
  }
}

/** Le paquet est consommé par le haut : aucun mélange n'est nécessaire. */
class FixedRandom implements RandomProvider {
  private readonly value: number
  constructor(value = 0) {
    this.value = value
  }
  nextInt(maxExclusive: number): number {
    return this.value % maxExclusive
  }
}

const deps = { random: new FixedRandom() }
const draw = (game: GameState): GameState => drawCard(deps, game)
const statusOf = (game: GameState, seat: number): PlayerStatus | undefined =>
  game.round?.playerStates[seat]?.status
const rowOf = (game: GameState, seat: number): readonly number[] =>
  game.round?.playerStates[seat]?.numberCards.map((c) => c.value) ?? []
const totals = (game: GameState): number[] => game.players.map((p) => p.totalScore)
const targetsOfPending = (game: GameState): number[] =>
  getValidActionTargets(
    game.pendingAction!.card,
    game.round!.playerStates,
    game.pendingAction!.originIndex,
  )
/** Termine la manche si elle doit l'être (comme le fait le store après chaque action). */
const settle = (game: GameState): GameState =>
  game.round !== null && shouldEndRound(game.round) ? endRound(game) : game

// =====================================================================

describe('Règles officielles Flip 7', () => {
  // -------------------------------------------------------------------
  describe('Le paquet', () => {
    it('« douze 12, onze 11, dix 10… jusqu’à un seul 1 », un seul 0, 6 Bonus, 9 Spéciales', () => {
      const deck = createDeck()
      const count = (predicate: (c: Card) => boolean) => deck.filter(predicate).length

      expect(deck).toHaveLength(94)
      expect(count((c) => c.kind === 'number')).toBe(79)
      expect(count((c) => c.kind === 'number' && c.value === 0)).toBe(1)
      for (let v = 1; v <= 12; v += 1) {
        expect(count((c) => c.kind === 'number' && c.value === v)).toBe(v)
      }
      expect(count((c) => c.kind === 'modifier')).toBe(6)
      expect(count((c) => c.kind === 'action' && c.action === 'freeze')).toBe(3)
      expect(count((c) => c.kind === 'action' && c.action === 'flip-three')).toBe(3)
      expect(count((c) => c.kind === 'action' && c.action === 'second-chance')).toBe(3)
    })
  })

  // -------------------------------------------------------------------
  describe('Mise en place', () => {
    it('« Désignez aléatoirement un joueur qui sera le Donneur lors de la première manche »', () => {
      const pseudos = ['A', 'B', 'C', 'D']
      const dealers = [0, 1, 2, 3].map(
        (v) => startGame({ random: new FixedRandom(v) }, { pseudos }).dealerIndex,
      )
      expect(dealers).toEqual([0, 1, 2, 3])
    })

    it('la manche commence par le joueur à gauche du Donneur, le Donneur se sert en dernier', () => {
      const game = startRound({ ...createGame(['A', 'B', 'C', 'D'], []), dealerIndex: 2 })

      expect(game.round?.activePlayerIndex).toBe(3)
      expect(game.dealQueue).toEqual([3, 0, 1, 2])
    })
  })

  // -------------------------------------------------------------------
  describe('Comment jouer : STOP ou ENCORE', () => {
    it('ENCORE : « le Donneur vous distribue une nouvelle carte », puis le choix passe au joueur suivant', () => {
      const game = draw(table([{}, {}, {}], [n(4)]))

      expect(rowOf(game, 0)).toEqual([4])
      expect(game.round?.activePlayerIndex).toBe(1)
    })

    it('le tour suit le sens des aiguilles d’une montre et saute les joueurs sortis de la manche', () => {
      const game = draw(
        table([{}, { status: 'stayed' }, { status: 'busted' }, { status: 'frozen' }, {}], [n(4)]),
      )
      expect(game.round?.activePlayerIndex).toBe(4)
    })

    it('le dernier joueur encore dans la manche continue seul', () => {
      const game = draw(table([{}, { status: 'stayed' }], [n(4)]))
      expect(game.round?.activePlayerIndex).toBe(0)
    })

    it('STOP : « Vous sortez de la manche. Vous ajouterez vos points à votre total à la fin »', () => {
      let game = stayPlayer(table([{ numbers: [10, 2] }, { numbers: [3] }], []))
      expect(statusOf(game, 0)).toBe('stayed')
      expect(game.round?.activePlayerIndex).toBe(1)
      expect(totals(game)).toEqual([0, 0]) // rien n'est ajouté avant la fin de manche

      game = settle(stayPlayer(game))
      expect(game.phase).toBe('between-rounds')
      expect(totals(game)).toEqual([12, 3])
    })

    it('on ne peut pas dire STOP pendant la distribution initiale', () => {
      const game: GameState = { ...table([{}, {}], [n(1)]), dealQueue: [0, 1] }
      expect(() => stayPlayer(game)).toThrow(/initial deal/)
    })

    it('on ne peut pas dire STOP tant qu’une carte Spéciale attend sa cible', () => {
      const game: GameState = {
        ...table([{}, {}], []),
        pendingAction: { card: stop(), originIndex: 0 },
      }
      expect(() => stayPlayer(game)).toThrow(/pending action/)
    })
  })

  // -------------------------------------------------------------------
  describe('Cartes Numéro', () => {
    it('« Si vous recevez une carte Numéro que vous ne possédiez pas déjà, tout va bien »', () => {
      const game = draw(table([{ numbers: [3, 6] }, {}], [n(8)]))
      expect(statusOf(game, 0)).toBe('active')
      expect(rowOf(game, 0)).toEqual([3, 6, 8])
    })

    it('« Si vous recevez un Numéro que vous possédiez déjà, vous sautez […] et vous ne gagnez aucun point »', () => {
      let game = draw(
        table([{ numbers: [5, 8], bonus: ['fois-2', 'plus-10'] }, { numbers: [1] }], [n(8, 1)]),
      )
      expect(statusOf(game, 0)).toBe('busted')

      game = settle(stayPlayer(game)) // J2 s'arrête : plus personne dans la manche
      // Les Bonus sont perdus aussi : « à condition que vous ne sautiez pas ».
      expect(totals(game)).toEqual([0, 1])
    })

    it('« La carte zéro est une carte Numéro ne valant pas de point » mais compte pour le Flip 7', () => {
      const game = draw(table([{ numbers: [0, 1, 2, 3, 4, 5] }, {}], [n(6)]))

      expect(statusOf(game, 0)).toBe('flip7')
      expect(totals(settle(game))).toEqual([21 + 15, 0])
    })

    it('Flip 7 : « la manche s’arrête pour tout le monde et les joueurs n’ayant pas sauté comptent leurs points »', () => {
      const game = draw(
        table(
          [
            { numbers: [1, 2, 3, 4, 5, 6] }, // va réaliser le Flip 7
            { numbers: [10, 11], bonus: ['plus-2'] }, // encore dans la manche
            { status: 'busted', numbers: [9, 9] }, // a sauté
            { status: 'frozen', numbers: [12] }, // arrêté par une carte Stop
            { status: 'stayed', numbers: [8] }, // s'est arrêté
          ],
          [n(7)],
        ),
      )

      expect(game.round !== null && shouldEndRound(game.round)).toBe(true)
      expect(totals(settle(game))).toEqual([28 + 15, 23, 0, 12, 8])
    })

    it('« Les Bonus ne sont pas des Numéros et ne permettent pas de faire de Flip 7 »', () => {
      const game = draw(table([{ numbers: [1, 2, 3, 4, 5, 6] }, {}], [bonus('plus-4')]))

      expect(statusOf(game, 0)).toBe('active')
      expect(game.round?.playerStates[0]?.modifiers).toHaveLength(1)
    })

    it('« Mais ils ne risquent pas non plus de vous faire sauter »', () => {
      const game = draw(table([{ numbers: [4], bonus: ['plus-2'] }, {}], [bonus('fois-2')]))
      expect(statusOf(game, 0)).toBe('active')
    })
  })

  // -------------------------------------------------------------------
  describe('Fin de manche : calcul des points (exemples du livret)', () => {
    it.each<[string, Seat, number]>([
      ['3 + 11 + 5 + 7 + 10 = 36', { status: 'stayed', numbers: [3, 11, 5, 7, 10] }, 36],
      [
        'avec la carte x2, doublez ce total = 72',
        { status: 'stayed', numbers: [3, 11, 5, 7, 10], bonus: ['fois-2'] },
        72,
      ],
      [
        'ajoutez ensuite les Bonus : 36 + 10 = 46',
        { status: 'stayed', numbers: [3, 11, 5, 7, 10], bonus: ['plus-10'] },
        46,
      ],
      [
        'Flip 7 : 3 + 11 + 5 + 7 + 10 + 9 + 4 + 15 = 64',
        { status: 'flip7', numbers: [3, 11, 5, 7, 10, 9, 4] },
        64,
      ],
    ])('%s', (_label, seat, expected) => {
      expect(totals(endRound(table([seat, { status: 'stayed' }], [])))[0]).toBe(expected)
    })

    it('« La carte x2 ne double ni les points des cartes Bonus, ni les 15 points du Flip 7 »', () => {
      const seat: Seat = {
        status: 'flip7',
        numbers: [0, 1, 2, 3, 4, 5, 6],
        bonus: ['fois-2', 'plus-10'],
      }
      // (21 × 2) + 10 + 15
      expect(totals(endRound(table([seat, { status: 'stayed' }], [])))[0]).toBe(67)
    })

    it('« et l’ajoutent à leur total des manches précédentes »', () => {
      const game = endRound(
        table(
          [
            { status: 'stayed', numbers: [12], total: 50 },
            { status: 'busted', numbers: [4, 4], total: 30 },
          ],
          [],
        ),
      )
      expect(totals(game)).toEqual([62, 30])
    })

    it('la manche s’arrête quand « tous les joueurs sont sortis de la manche, parce qu’ils ont stoppé ou sauté »', () => {
      const out = table([{ status: 'stayed' }, { status: 'busted' }, { status: 'frozen' }], [])
      const stillIn = table([{ status: 'stayed' }, { status: 'busted' }, {}], [])

      expect(shouldEndRound(out.round!)).toBe(true)
      expect(shouldEndRound(stillIn.round!)).toBe(false)
    })
  })

  // -------------------------------------------------------------------
  describe('Carte Spéciale STOP', () => {
    it('« Ciblez un joueur encore dans la manche » (vous compris)', () => {
      const states = table(
        [{}, { status: 'stayed' }, { status: 'busted' }, { status: 'frozen' }, {}],
        [],
      ).round!.playerStates
      expect(getValidActionTargets(stop(), states, 0)).toEqual([0, 4])
    })

    it('« Si vous êtes le seul joueur encore dans la manche, vous êtes obligé de vous cibler vous-même »', () => {
      const states = table([{}, { status: 'stayed' }, { status: 'busted' }], []).round!.playerStates
      expect(getValidActionTargets(stop(), states, 0)).toEqual([0])
    })

    it('« Il sort immédiatement de la manche […]. Il ajoutera ses points à son total en fin de manche »', () => {
      let game = draw(
        table([{}, { numbers: [10, 9], bonus: ['plus-4'] }, { numbers: [2] }], [stop(), n(3)]),
      )
      expect(game.pendingAction).toEqual({ card: stop(), originIndex: 0 })

      game = resolveAction(game, 1)
      expect(statusOf(game, 1)).toBe('frozen')
      // La manche continue pour les autres : c'est au tour de J3.
      expect(game.round?.activePlayerIndex).toBe(2)

      game = settle(stayPlayer(stayPlayer(game))) // J3 puis J1 s'arrêtent
      expect(totals(game)).toEqual([0, 23, 2])
    })

    it('se cibler soi-même avec un Stop met ses points à l’abri', () => {
      let game = resolveAction(draw(table([{ numbers: [12, 11] }, {}], [stop()])), 0)
      expect(statusOf(game, 0)).toBe('frozen')

      game = settle(stayPlayer(game)) // J2 s'arrête
      expect(totals(game)).toEqual([23, 0])
    })

    it('un Stop sur le dernier joueur encore dans la manche termine la manche', () => {
      let game = draw(table([{ numbers: [4] }, { status: 'stayed', numbers: [6] }], [stop()]))
      expect(targetsOfPending(game)).toEqual([0])

      game = settle(resolveAction(game, 0))
      expect(game.phase).toBe('between-rounds')
      expect(totals(game)).toEqual([4, 6])
    })

    it('un joueur déjà sorti de la manche ne peut pas être ciblé', () => {
      const game = draw(table([{}, { status: 'stayed' }, {}], [stop()]))
      expect(() => resolveAction(game, 1)).toThrow(/must be active/)
    })

    it('la Seconde Chance d’un joueur arrêté est défaussée en fin de manche', () => {
      const game = endRound(
        table([{ status: 'frozen', numbers: [3], secondChance: true }, { status: 'stayed' }], []),
      )
      expect(game.discard.some((c) => c.id === createCardId('row-0-sc'))).toBe(true)
      expect(totals(game)).toEqual([3, 0])
    })
  })

  // -------------------------------------------------------------------
  describe('Carte Spéciale SECONDE CHANCE', () => {
    it('« Gardez cette carte devant vous »', () => {
      let game = draw(table([{}, {}], [secondChance()]))
      expect(targetsOfPending(game)).toEqual([0])

      game = resolveAction(game, 0)
      expect(game.round?.playerStates[0]?.secondChance).toEqual(secondChance())
      expect(game.round?.activePlayerIndex).toBe(1)
    })

    it('« vous recevez une carte Numéro qui vous fait sauter, défaussez-la, ainsi que la carte Seconde Chance »', () => {
      const game = draw(table([{ numbers: [7], secondChance: true }, {}], [n(7, 1)]))

      expect(statusOf(game, 0)).toBe('active')
      expect(rowOf(game, 0)).toEqual([7])
      expect(game.round?.playerStates[0]?.secondChance).toBeNull()
      expect(game.discard.map((c) => c.id)).toEqual([n(7, 1).id, createCardId('row-0-sc')])
    })

    it('une fois la Seconde Chance utilisée, un nouveau doublon fait sauter', () => {
      let game = draw(table([{ numbers: [7], secondChance: true }, {}], [n(7, 1), n(7, 2)]))
      game = stayPlayer(game) // J2 s'arrête, J1 reprend la main
      game = draw(game)

      expect(statusOf(game, 0)).toBe('busted')
    })

    it('« S’il reçoit une deuxième carte Seconde Chance, il doit la donner à un autre joueur encore dans la manche »', () => {
      let game = draw(
        table(
          [
            { secondChance: true },
            { secondChance: true },
            { status: 'stayed' },
            {},
            { status: 'busted' },
          ],
          [secondChance(1)],
        ),
      )
      // Ni lui-même, ni un joueur qui en a déjà une, ni un joueur sorti.
      expect(targetsOfPending(game)).toEqual([3])
      expect(() => resolveAction(game, 0)).toThrow(/already holds/)
      expect(() => resolveAction(game, 2)).toThrow(/must be active/)

      game = resolveAction(game, 3)
      expect(game.round?.playerStates[3]?.secondChance).toEqual(secondChance(1))
      expect(game.round?.playerStates[0]?.secondChance?.id).toBe(createCardId('row-0-sc'))
    })

    it('« si tous les joueurs restants en ont déjà une, la carte Seconde Chance est défaussée »', () => {
      let game = draw(table([{ secondChance: true }, { secondChance: true }], [secondChance(1)]))
      expect(targetsOfPending(game)).toEqual([])

      game = resolveAction(game, null)
      expect(game.discard).toContainEqual(secondChance(1))
      expect(game.pendingAction).toBeNull()
    })

    it('« Toutes les cartes Seconde Chance sont défaussées à la fin d’une manche, même si elles n’ont pas servi »', () => {
      const game = endRound(
        table(
          [
            { status: 'stayed', secondChance: true },
            { status: 'flip7', numbers: [1, 2, 3, 4, 5, 6, 7], secondChance: true },
          ],
          [],
        ),
      )
      expect(game.discard.filter((c) => c.kind === 'action')).toHaveLength(2)
    })
  })

  // -------------------------------------------------------------------
  describe('Carte Spéciale TROIS À LA SUITE', () => {
    it('« Ciblez un joueur encore dans la manche (cela peut être vous) »', () => {
      const states = table([{}, { status: 'stayed' }, {}], []).round!.playerStates
      expect(getValidActionTargets(three(), states, 0)).toEqual([0, 2])
    })

    it('« Si vous êtes le seul, vous êtes obligés de vous cibler vous-même »', () => {
      const states = table([{ status: 'busted' }, {}], []).round!.playerStates
      expect(getValidActionTargets(three(), states, 1)).toEqual([1])
    })

    it('« Le Donneur distribue les 3 prochaines cartes du paquet à ce joueur », puis le jeu reprend', () => {
      let game = draw(table([{}, {}, {}], [three(), n(1), n(2), n(3), n(4)]))
      game = resolveAction(game, 2)
      expect(game.forcedDraws).toEqual({ targetIndex: 2, remaining: 3 })

      game = draw(draw(draw(game)))
      expect(rowOf(game, 2)).toEqual([1, 2, 3])
      expect(game.forcedDraws).toBeNull()
      expect(game.deck).toEqual([n(4)])
      // Le tour normal reprend au joueur qui suivait celui qui a tiré la carte.
      expect(game.round?.activePlayerIndex).toBe(1)
    })

    it('le joueur ciblé ne peut pas dire STOP avant d’avoir reçu les 3 cartes', () => {
      const game = resolveAction(draw(table([{}, {}, {}], [three(), n(1)])), 2)

      // C'est à J2 de jouer « normalement », J3 reçoit les cartes : un STOP
      // à ce moment arrêtait J2 par erreur.
      expect(game.round?.activePlayerIndex).toBe(1)
      expect(() => stayPlayer(game)).toThrow(/Trois à la suite/)
    })

    it('« Interrompez la distribution s’il saute » : les cartes restantes restent dans le paquet', () => {
      let game = resolveAction(
        draw(table([{}, {}, { numbers: [2] }], [three(), n(1), n(2, 1), n(3), n(4)])),
        2,
      )
      game = draw(draw(game)) // 1, puis 2 : doublon

      expect(statusOf(game, 2)).toBe('busted')
      expect(game.forcedDraws).toBeNull()
      expect(rowOf(game, 2)).toEqual([2, 1, 2])
      expect(game.deck).toEqual([n(3), n(4)])
    })

    it('« Interrompez la distribution s’il […] réalise un Flip 7 » : la manche s’arrête', () => {
      let game = resolveAction(
        draw(table([{}, { numbers: [1, 2, 3, 4, 5, 6] }], [three(), n(7), n(8), n(9)])),
        1,
      )
      game = draw(game)

      expect(statusOf(game, 1)).toBe('flip7')
      expect(game.forcedDraws).toBeNull()
      game = settle(game)
      expect(game.phase).toBe('between-rounds')
      expect(totals(game)).toEqual([0, 28 + 15])
      expect(game.deck).toEqual([n(8), n(9)])
    })

    it('« une carte spéciale révélée […] compte parmi les 3 cartes mais ne sera appliquée qu’APRÈS »', () => {
      let game = resolveAction(draw(table([{}, {}, {}], [three(), stop(1), n(1), n(2), n(3)])), 1)

      game = draw(game) // Stop révélé : mis de côté
      expect(game.pendingAction).toBeNull()
      expect(statusOf(game, 1)).toBe('active')

      game = draw(draw(game)) // 1 et 2 : la 3e carte était le Stop
      expect(game.forcedDraws).toBeNull()
      expect(rowOf(game, 1)).toEqual([1, 2])
      expect(game.deck).toEqual([n(3)])
      expect(game.pendingAction).toEqual({ card: stop(1), originIndex: 1 })
    })

    it('un Stop révélé puis joué sur soi-même : le joueur garde les cartes reçues', () => {
      let game = resolveAction(draw(table([{}, {}, {}], [three(), stop(1), n(4), n(6)])), 1)
      game = draw(draw(draw(game)))
      game = resolveAction(game, 1)

      expect(statusOf(game, 1)).toBe('frozen')
      expect(game.round?.activePlayerIndex).toBe(2)
      game = settle(stayPlayer(stayPlayer(game)))
      expect(totals(game)).toEqual([0, 10, 0])
    })

    it('« Dans ce dernier cas [il a sauté], ce joueur doit cibler un autre joueur encore dans la manche »', () => {
      let game = resolveAction(
        draw(table([{}, { numbers: [5] }, {}], [three(), stop(1), n(5, 1), n(9)])),
        1,
      )
      game = draw(draw(game)) // Stop mis de côté, puis 5 : il saute

      expect(statusOf(game, 1)).toBe('busted')
      expect(game.pendingAction).toEqual({ card: stop(1), originIndex: 1 })
      expect(targetsOfPending(game)).toEqual([0, 2])
      expect(game.deck).toEqual([n(9)])
    })

    it('une Seconde Chance révélée n’est appliquée qu’après : elle ne protège pas pendant la même distribution', () => {
      let game = resolveAction(
        draw(table([{}, { numbers: [5] }, {}], [three(), secondChance(1), n(5, 1), n(9)])),
        1,
      )
      game = draw(draw(game)) // Seconde Chance mise de côté, puis 5 : il saute

      expect(statusOf(game, 1)).toBe('busted')
      expect(game.pendingAction).toEqual({ card: secondChance(1), originIndex: 1 })
      // Il a sauté : il doit la donner à un autre joueur encore dans la manche.
      expect(targetsOfPending(game)).toEqual([0, 2])
    })

    it('une Seconde Chance révélée sans saut est gardée une fois les 3 cartes reçues', () => {
      let game = resolveAction(draw(table([{}, {}, {}], [three(), secondChance(1), n(1), n(2)])), 1)
      game = draw(draw(draw(game)))

      expect(targetsOfPending(game)).toEqual([1])
      game = resolveAction(game, 1)
      expect(game.round?.playerStates[1]?.secondChance).toEqual(secondChance(1))
    })

    it('une Seconde Chance déjà devant le joueur le protège : la distribution continue', () => {
      let game = resolveAction(
        draw(
          table(
            [{}, { numbers: [5], secondChance: true }, {}],
            [three(), n(5, 1), n(1), n(2), n(9)],
          ),
        ),
        1,
      )
      game = draw(game) // 5 : doublon annulé par la Seconde Chance

      expect(statusOf(game, 1)).toBe('active')
      expect(game.round?.playerStates[1]?.secondChance).toBeNull()
      // Le doublon compte parmi les 3 cartes : il en reste 2.
      expect(game.forcedDraws).toEqual({ targetIndex: 1, remaining: 2 })

      game = draw(draw(game))
      expect(rowOf(game, 1)).toEqual([5, 1, 2])
      expect(game.forcedDraws).toBeNull()
      expect(game.deck).toEqual([n(9)])
    })

    it('plusieurs cartes Spéciales révélées sont toutes appliquées après, dans l’ordre', () => {
      let game = resolveAction(
        draw(table([{}, {}, {}], [three(), stop(1), secondChance(1), n(4), n(9)])),
        1,
      )
      game = draw(draw(draw(game))) // Stop, Seconde Chance (mises de côté), puis 4

      expect(rowOf(game, 1)).toEqual([4])
      expect(game.forcedDraws).toBeNull()
      expect(game.pendingAction).toEqual({ card: stop(1), originIndex: 1 })

      game = resolveAction(game, 0) // le Stop d’abord
      expect(statusOf(game, 0)).toBe('frozen')
      expect(game.pendingAction).toEqual({ card: secondChance(1), originIndex: 1 })

      game = resolveAction(game, 1) // puis la Seconde Chance
      expect(game.round?.playerStates[1]?.secondChance).toEqual(secondChance(1))
      expect(game.deck).toEqual([n(9)])
    })

    it('éliminé sans autre joueur encore dans la manche : la carte mise de côté est défaussée', () => {
      const start = table(
        [{ status: 'stayed', numbers: [3] }, { numbers: [5] }],
        [three(), stop(1), n(5, 1), n(9)],
        { active: 1 },
      )
      let game = draw(start)
      expect(targetsOfPending(game)).toEqual([1]) // seul : il se cible lui-même
      game = resolveAction(game, 1)
      game = draw(draw(game)) // Stop mis de côté, puis 5 : il saute

      expect(statusOf(game, 1)).toBe('busted')
      game = settle(game)
      expect(game.phase).toBe('between-rounds')
      expect(game.discard).toContainEqual(stop(1))
      expect(totals(game)).toEqual([3, 0])
    })

    it('Flip 7 pendant la distribution : la manche s’arrête et la carte mise de côté est défaussée', () => {
      let game = resolveAction(
        draw(table([{}, { numbers: [1, 2, 3, 4, 5, 6] }], [three(), stop(1), n(7), n(9)])),
        1,
      )
      game = draw(draw(game)) // Stop mis de côté, puis 7 : Flip 7

      expect(statusOf(game, 1)).toBe('flip7')
      game = settle(game)
      expect(game.phase).toBe('between-rounds')
      expect(game.discard).toContainEqual(stop(1))
      expect(totals(game)).toEqual([0, 28 + 15])
      expect(game.deck).toEqual([n(9)])
    })

    it('un Trois à la suite révélé pendant un Trois à la suite est appliqué après, en chaîne', () => {
      let game = resolveAction(
        draw(table([{}, {}, {}], [three(0), three(1), n(1), n(2), n(3), n(4), n(6)])),
        1,
      )
      game = draw(draw(draw(game))) // J2 : Trois à la suite (mis de côté), 1, 2
      expect(game.pendingAction).toEqual({ card: three(1), originIndex: 1 })

      game = resolveAction(game, 2) // J2 vise J3
      game = draw(draw(draw(game)))

      expect(rowOf(game, 1)).toEqual([1, 2])
      expect(rowOf(game, 2)).toEqual([3, 4, 6])
      expect(game.forcedDraws).toBeNull()
      expect(game.pendingAction).toBeNull()
      expect(game.round?.activePlayerIndex).toBe(1)
    })
  })

  // -------------------------------------------------------------------
  describe('Nouvelle manche', () => {
    it('« Mettez toutes les cartes utilisées pendant la manche précédente de côté. Ne les remélangez pas »', () => {
      const game = endRound(
        table(
          [
            { status: 'stayed', numbers: [3] },
            { status: 'busted', numbers: [4, 4] },
          ],
          [n(9), n(10)],
        ),
      )

      expect(game.deck).toEqual([n(9), n(10)])
      expect(game.discard).toHaveLength(3)
    })

    it('« Le Donneur passe le restant du paquet au joueur à sa gauche : ce joueur devient le nouveau Donneur »', () => {
      const ended = endRound(
        table([{ status: 'stayed' }, { status: 'stayed' }, { status: 'stayed' }], [], {
          dealer: 2,
        }),
      )
      expect(ended.dealerIndex).toBe(0)

      const next = startRound(ended)
      expect(next.round?.activePlayerIndex).toBe(1)
      expect(next.round?.playerStates.every((s) => s.numberCards.length === 0)).toBe(true)
    })
  })

  // -------------------------------------------------------------------
  describe('Paquet vide', () => {
    it('« mélangez toutes les cartes défaussées pour former un nouveau paquet »', () => {
      const game = table([{ numbers: [1] }, {}], [], { discard: [n(9)] })
      const { game: next, drawnCard } = drawCardWithResult(deps, game)

      expect(drawnCard).toEqual(n(9))
      expect(rowOf(next, 0)).toEqual([1, 9])
      expect(next.discard).toEqual([])
    })

    it('« laissez toutes les cartes devant les joueurs là où elles sont, même si ces joueurs ont sauté »', () => {
      const game = table(
        [
          { numbers: [1] },
          { status: 'busted', numbers: [4, 4] },
          { status: 'stayed', numbers: [2] },
        ],
        [],
        { discard: [n(9), n(10)] },
      )
      const next = draw(game)

      expect(rowOf(next, 1)).toEqual([4, 4])
      expect(rowOf(next, 2)).toEqual([2])
      expect(next.deck).toHaveLength(1)
    })

    it('si plus aucune carte n’est disponible, chacun garde ses points et la manche s’arrête', () => {
      const game = draw(table([{ numbers: [5] }, { numbers: [6] }], []))

      expect(statusOf(game, 0)).toBe('stayed')
      expect(statusOf(game, 1)).toBe('stayed')
      expect(totals(settle(game))).toEqual([5, 6])
    })
  })

  // -------------------------------------------------------------------
  describe('Fin de la partie', () => {
    it('« si au moins un joueur a atteint ou dépassé 200 points, la partie prend fin »', () => {
      const game = endRound(
        table(
          [
            { status: 'stayed', numbers: [10], total: 190 },
            { status: 'stayed', total: 100 },
          ],
          [],
        ),
      )
      expect(game.phase).toBe('finished')
      expect(getWinner(game)?.pseudo).toBe('J1')
    })

    it('« Le joueur avec le score le plus élevé est déclaré vainqueur » (pas forcément le premier à 200)', () => {
      const game = endRound(
        table(
          [
            { status: 'stayed', numbers: [10], total: 195 },
            { status: 'stayed', numbers: [12, 11, 10, 2], total: 180 },
          ],
          [],
        ),
      )
      expect(totals(game)).toEqual([205, 215])
      expect(getWinner(game)?.pseudo).toBe('J2')
    })

    it('la partie ne se termine jamais en cours de manche', () => {
      const game = stayPlayer(table([{ numbers: [10], total: 195 }, {}], []))
      expect(game.phase).toBe('in-round')
      expect(totals(game)).toEqual([195, 0])
    })

    it('« En cas d’égalité, jouez une nouvelle manche pour départager tous les joueurs »', () => {
      const ended = endRound(
        table(
          [
            { status: 'stayed', numbers: [10], total: 190 },
            { status: 'stayed', numbers: [5], total: 195 },
            { status: 'stayed', total: 50 },
          ],
          [],
          { dealer: 0 },
        ),
      )

      expect(totals(ended)).toEqual([200, 200, 50])
      expect(ended.phase).toBe('between-rounds')
      expect(getWinner(ended)).toBeNull()
      expect(isTieBreakRound(ended)).toBe(true)
      expect(ended.dealerIndex).toBe(1)

      // Tous les joueurs participent à la manche de départage, même J3.
      const tieBreak = startRound(ended)
      expect(tieBreak.round?.playerStates.map((s) => s.status)).toEqual([
        'active',
        'active',
        'active',
      ])
      expect(isTieBreakRound(tieBreak)).toBe(true)
    })

    it('« Il ne peut y avoir qu’un seul vainqueur » : la manche de départage désigne le gagnant', () => {
      const game = endRound(
        table(
          [
            { status: 'stayed', numbers: [3], total: 200 },
            { status: 'busted', numbers: [6, 6], total: 200 },
          ],
          [],
        ),
      )
      expect(game.phase).toBe('finished')
      expect(getWinner(game)?.pseudo).toBe('J1')
    })

    it('une égalité qui persiste après le départage entraîne une nouvelle manche', () => {
      const game = endRound(
        table(
          [
            { status: 'busted', numbers: [3, 3], total: 200 },
            { status: 'busted', numbers: [6, 6], total: 200 },
          ],
          [],
        ),
      )
      expect(game.phase).toBe('between-rounds')
      expect(isTieBreakRound(game)).toBe(true)
    })
  })
})
