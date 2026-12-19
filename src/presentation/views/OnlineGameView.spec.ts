import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import {
  sessionStartNextRound,
  sessionTimeout,
  type Session,
} from '@/application/session/GameSession'
import type { ActionCard, FreezeCard } from '@/domain/entities/Card'
import { createCardId } from '@/domain/value-objects/CardId'
import type { GameUpdate, PublicGame } from '@/infrastructure/multiplayer/protocol'
import { browserMultiplayerStorage } from '@/infrastructure/multiplayer/seatStorage'
import { setRoomStoreDeps, useRoomStore } from '@/presentation/stores/roomStore'
import {
  dealtSession,
  drawn,
  fakeServer,
  LEA,
  roomWith,
  stayed,
  TOM,
  updateTo,
} from '@/presentation/stores/roomStore.fakes'
import LobbyView from '@/presentation/views/LobbyView.vue'

/** The online game table, inside the room page that shows it. */

let server: ReturnType<typeof fakeServer>
let pinia: Pinia
/** Journal entries already pushed to the phone. */
let sent = 0

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  server = fakeServer()
  setRoomStoreDeps({
    connect: (listeners) => server.connect(listeners),
    storage: browserMultiplayerStorage(),
  })
  pinia = createPinia()
  setActivePinia(pinia)
  sent = 0
})

afterEach(() => {
  Reflect.deleteProperty(navigator, 'vibrate')
})

/** Léa (the host) or Tom (a guest) in the room, the game just started. */
async function seated(as: 'Léa' | 'Tom', members = [LEA, TOM]) {
  const store = useRoomStore()
  if (as === 'Léa') await store.create('Léa')
  else await store.join('ABC234', 'Tom')
  server.push.state(roomWith(members, { phase: 'playing' }))

  const Home = { render: () => h('p', 'home') }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: Home },
      { path: '/multi', name: 'multi', component: Home },
      { path: '/multi/salle', name: 'lobby', component: LobbyView },
    ],
  })
  await router.push('/multi/salle')
  await router.isReady()
  const wrapper = mount(RouterView, {
    global: { plugins: [router, pinia] },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, router, store }
}

/** The server pushes the game as it now is (the entries the phone lacks). */
async function show(session: Session, overrides: Partial<PublicGame> = {}): Promise<void> {
  server.push.game(updateTo(session, sent, overrides))
  sent = session.history.length
  await flushPromises()
}

const FREEZE: FreezeCard = {
  id: createCardId('action-freeze-test'),
  kind: 'action',
  action: 'freeze',
}

/** The same game, with a special card (a Stop) waiting for its player to be chosen. */
async function showChoice(
  originIndex: number,
  overrides: Partial<PublicGame> = {},
  card: ActionCard = FREEZE,
): Promise<void> {
  const update = updateTo(dealtSession(), 0, overrides)
  const table = { ...update.game.table, pendingAction: { card, originIndex } }
  server.push.game({ ...update, game: { ...update.game, table } })
  await flushPromises()
}

/** Léa won: the game is over. */
function finished(): GameUpdate {
  const update = updateTo(stayed(stayed(dealtSession())), 0)
  const table = update.game.table
  return {
    ...update,
    game: {
      ...update.game,
      table: {
        ...table,
        phase: 'finished',
        players: table.players.map((p, i) => ({ ...p, totalScore: i === 0 ? 205 : 40 })),
      },
    },
  }
}

function rows(wrapper: VueWrapper) {
  return wrapper.findAll('[data-seat]')
}

function buttonWith(wrapper: VueWrapper, text: string) {
  const button = wrapper.findAll('button').find((b) => b.text() === text)
  if (button === undefined) throw new Error(`No button "${text}".`)
  return button
}

describe('OnlineGameView: playing', () => {
  it('prepares the table, then shows the game the server sends', async () => {
    const { wrapper } = await seated('Léa')
    expect(wrapper.find('[data-testid="game-loading"]').exists()).toBe(true)

    await show(dealtSession())

    expect(wrapper.find('[data-testid="game-loading"]').exists()).toBe(false)
    expect(rows(wrapper).map((r) => r.text())).toEqual([
      expect.stringMatching(/Léa\s*\(toi\)/),
      expect.not.stringContaining('(toi)'),
    ])
    expect(wrapper.text()).toContain('Au tour de')
    expect(wrapper.find('[data-testid="draw-button"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('offers to draw or stay only on the turn of this player', async () => {
    const { wrapper } = await seated('Léa')
    const dealt = dealtSession()
    await show(dealt)

    await show(drawn(dealt))
    expect(wrapper.get('[data-testid="your-turn"]').text()).toBe('A toi !')
    await wrapper.get('[data-testid="draw-button"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="stay-button"]').trigger('click')
    await flushPromises()

    expect(server.events().slice(-2)).toEqual(['game:draw', 'game:stay'])
    wrapper.unmount()
  })

  it('says why the server refused a move', async () => {
    const { wrapper } = await seated('Léa')
    server.answer = (event) =>
      event === 'game:draw' ? { ok: false, error: 'MOVE_NOT_ALLOWED' } : undefined
    const dealt = dealtSession()
    await show(dealt)
    await show(drawn(dealt))

    await wrapper.get('[data-testid="draw-button"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="move-error"]').text()).toContain(
      "Ce coup n'est plus possible",
    )
    wrapper.unmount()
  })

  it('makes the phone buzz when the turn of this player comes', async () => {
    const vibrate = vi.fn()
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    const { wrapper } = await seated('Léa')
    const dealt = dealtSession()

    await show(dealt)
    expect(vibrate).not.toHaveBeenCalled()
    await show(drawn(dealt))
    expect(vibrate).toHaveBeenCalledWith(200)
    wrapper.unmount()
  })

  it('shows a player whose connection is lost', async () => {
    const { wrapper } = await seated('Léa', [LEA, { ...TOM, connected: false }])
    await show(dealtSession())

    expect(rows(wrapper)[1]?.find('[data-testid="away"]').exists()).toBe(true)
    expect(rows(wrapper)[0]?.find('[data-testid="away"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('plays the animation of a big moment for everyone', async () => {
    const { wrapper } = await seated('Tom')
    let session = dealtSession()
    await show(session)
    // Tom, Léa, Tom, then Léa draws a second 3: eliminated.
    for (let i = 0; i < 4; i++) {
      session = drawn(session)
      await show(session)
    }

    expect(wrapper.get('[data-testid="event-splash"]').attributes('data-kind')).toBe('bust')
    // The same short animation for everyone, that nobody skips: Tom waits before drawing.
    expect(wrapper.find('button[aria-label="Passer l\'animation"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="splash-countdown"]').attributes('style')).toContain('4000ms')
    expect(wrapper.get('[data-testid="draw-button"]').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })
})

describe('OnlineGameView: time to play', () => {
  it('shows everyone the time left to the player whose turn it is', async () => {
    const { wrapper } = await seated('Léa')
    await show(dealtSession(), { clock: { totalMs: 30_000, leftMs: 30_000 } })

    const timer = wrapper.get('[data-testid="turn-timer"]')
    expect(timer.text()).toBe('30 s')
    expect(timer.attributes('data-hurry')).toBe('false')

    await show(dealtSession(), { clock: { totalMs: 30_000, leftMs: 8_000 } })
    expect(wrapper.get('[data-testid="turn-timer"]').attributes('data-hurry')).toBe('true')
    wrapper.unmount()
  })

  it('shows no bar when no clock runs (the server deals...)', async () => {
    const { wrapper } = await seated('Léa')
    await show(dealtSession())

    expect(wrapper.find('[data-testid="turn-timer"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('shows the time left to choose in the picker', async () => {
    const { wrapper } = await seated('Léa')
    await showChoice(0, { clock: { totalMs: 20_000, leftMs: 20_000 } })

    expect(wrapper.get('[role="dialog"] [data-testid="turn-timer"]').text()).toBe('20 s')
    wrapper.unmount()
  })

  it('says whose time ran out and what it cost', async () => {
    const { wrapper } = await seated('Léa')
    await show(dealtSession())
    await show(sessionTimeout({ random: { nextInt: () => 0 } }, dealtSession(), 0))

    expect(wrapper.text()).toContain('Temps écoulé pour Tom')
    expect(wrapper.text()).toContain('Une carte est piochée pour Tom.')
    wrapper.unmount()
  })

  it('shows everyone the time left to the player choosing who receives a card', async () => {
    // Tom's turn, but Léa drew a card to give: the game waits for her.
    const { wrapper } = await seated('Tom')
    await showChoice(0, { clock: { totalMs: 20_000, leftMs: 12_000 } })

    expect(wrapper.get('[data-testid="choosing"] [data-testid="turn-timer"]').text()).toBe('12 s')
    // One countdown on the screen: none in the action bar.
    expect(wrapper.findAll('[data-testid="turn-timer"]')).toHaveLength(1)
    expect(rows(wrapper)[0]!.attributes('aria-current')).toBe('true')
    expect(rows(wrapper)[1]!.attributes('aria-current')).toBeUndefined()
    wrapper.unmount()
  })

  it('shows a player sitting the round out', async () => {
    const { wrapper } = await seated('Léa')
    const over = stayed(stayed(dealtSession()))
    await show(sessionStartNextRound({}, over, [1]))

    const tom = rows(wrapper)[1]!
    expect(tom.text()).toContain('En pause')
    expect(tom.text()).toContain('Ne joue pas cette manche')
    expect(rows(wrapper)[0]!.text()).not.toContain('En pause')
    wrapper.unmount()
  })
})

describe('OnlineGameView: choosing who receives a card', () => {
  it('shows the others who is choosing, and among whom', async () => {
    const { wrapper } = await seated('Léa')
    await showChoice(1)

    const choosing = wrapper.get('[data-testid="choosing"]')
    expect(choosing.text()).toMatch(/Tom\s*choisit qui reçoit la carte Stop/)
    expect(choosing.text()).toContain('sort de la manche et garde ses points')
    expect(choosing.find('img').exists()).toBe(true)
    expect(choosing.classes()).toContain('target-freeze')
    expect(wrapper.findAll('[data-testid="targetable"]')).toHaveLength(2)
    // In the color of the Stop card, the glow going from one to the next.
    const [first, second] = rows(wrapper)
    expect(first!.classes()).toEqual(expect.arrayContaining(['target-glow', 'target-freeze']))
    expect(first!.attributes('style')).toContain('animation-delay: 0s')
    expect(second!.attributes('style')).toContain('animation-delay: 0.8s')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('takes the color of a Trois à la suite for its possible players', async () => {
    const { wrapper } = await seated('Léa')
    const three: ActionCard = { id: createCardId('three'), kind: 'action', action: 'flip-three' }
    await showChoice(1, {}, three)

    expect(wrapper.get('[data-testid="choosing"]').classes()).toContain('target-flip-three')
    for (const row of rows(wrapper)) expect(row.classes()).toContain('target-flip-three')
    wrapper.unmount()
  })

  it('lets the player who drew the card choose', async () => {
    const { wrapper } = await seated('Léa')
    await showChoice(0)

    expect(wrapper.find('[data-testid="choosing"]').exists()).toBe(false)
    expect(wrapper.get('[role="dialog"]').text()).toMatch(/Léa\s*\(toi\)/)
    const toTom = wrapper
      .findAll('[role="dialog"] button')
      .find((b) => b.attributes('aria-label')?.includes('Tom'))
    await toTom?.trigger('click')
    await flushPromises()

    expect(server.sent.at(-1)).toEqual({ event: 'game:resolve', payload: { target: 1 } })
    wrapper.unmount()
  })
})

describe('OnlineGameView: Trois à la suite', () => {
  it('shows on the row of the player receiving them how many cards are left', async () => {
    const { wrapper } = await seated('Léa')
    const update = updateTo(dealtSession(), 0)
    const table = { ...update.game.table, forcedDraws: { targetIndex: 1, remaining: 1 } }
    server.push.game({ ...update, game: { ...update.game, table } })
    await flushPromises()

    const counter = rows(wrapper)[1]!.get('[data-testid="forced-counter"]')
    expect(counter.findAll('[data-filled="true"]')).toHaveLength(2)
    expect(rows(wrapper)[0]!.find('[data-testid="forced-counter"]').exists()).toBe(false)
    wrapper.unmount()
  })
})

describe('OnlineGameView: between rounds and at the end', () => {
  it('says this player is ready, and who the next round waits for', async () => {
    const { wrapper } = await seated('Léa')
    const between = stayed(stayed(dealtSession()))
    await show(between)

    expect(wrapper.get('[data-testid="waiting-text"]').text()).toBe('On attend Tom.')
    expect(wrapper.text()).toMatch(/Léa\s*\(toi\)/)
    await wrapper.get('[data-testid="next-round"]').trigger('click')
    await flushPromises()
    expect(server.events().at(-1)).toBe('game:ready')

    await show(between, { ready: [LEA.id] })
    const next = wrapper.get('[data-testid="next-round"]')
    expect(next.text()).toBe('En attente des autres…')
    expect(next.attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('says when the next round starts anyway, once someone is ready', async () => {
    const { wrapper } = await seated('Léa')
    await show(stayed(stayed(dealtSession())), {
      ready: [LEA.id],
      clock: { totalMs: 30_000, leftMs: 25_000 },
    })

    expect(wrapper.get('[data-testid="waiting-text"]').text()).toBe(
      'On attend Tom : la manche démarre dans 25 s.',
    )
    wrapper.unmount()
  })

  it('tells the last player that everyone waits for them', async () => {
    const { wrapper } = await seated('Léa')
    await show(stayed(stayed(dealtSession())), { ready: [TOM.id] })

    expect(wrapper.get('[data-testid="waiting-text"]').text()).toBe("Tout le monde t'attend !")
    wrapper.unmount()
  })

  it('does not wait for a player whose connection is lost', async () => {
    const { wrapper } = await seated('Léa', [LEA, { ...TOM, connected: false }])
    await show(stayed(stayed(dealtSession())))

    expect(wrapper.get('[data-testid="waiting-text"]').text()).toBe("Tout le monde t'attend !")
    wrapper.unmount()
  })

  it('lets the host take everyone back to the waiting room', async () => {
    const { wrapper } = await seated('Léa')
    server.push.game(finished())
    await flushPromises()

    await wrapper.get('[data-testid="replay"]').trigger('click')
    await flushPromises()
    expect(server.events().at(-1)).toBe('game:replay')

    server.push.state(roomWith([LEA, TOM]))
    await flushPromises()
    expect(wrapper.find('[data-testid="room-code"]').exists()).toBe(true)
    expect(rows(wrapper)).toHaveLength(0)
    wrapper.unmount()
  })

  it('tells a guest who can replay, and lets them go home', async () => {
    const { wrapper, router } = await seated('Tom')
    server.push.game(finished())
    await flushPromises()

    expect(wrapper.find('[data-testid="replay"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="podium-you"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="replay-note"]').text()).toContain(
      "Léa peut ramener tout le monde en salle d'attente",
    )
    await buttonWith(wrapper, "Retour à l'accueil").trigger('click')
    expect(wrapper.get('[role="dialog"]').text()).toContain("Retourner à l'accueil ?")
    await wrapper
      .findAll('[role="dialog"] button')
      .find((b) => b.text() === 'Quitter')
      ?.trigger('click')
    await flushPromises()

    expect(server.events().at(-1)).toBe('room:quit')
    expect(router.currentRoute.value.name).toBe('home')
    wrapper.unmount()
  })

  it('asks, when leaving a game in progress, whether to come back later or give it up', async () => {
    const { wrapper } = await seated('Léa')
    await show(dealtSession())

    await wrapper.get('button[aria-label="Quitter la partie"]').trigger('click')

    expect(wrapper.get('[role="dialog"]').text()).toContain('Quitter la partie ?')
    expect(wrapper.find('[data-testid="abandon"]').exists()).toBe(true)
    wrapper.unmount()
  })
})
