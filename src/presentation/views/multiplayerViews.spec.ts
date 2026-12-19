import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router'
import { browserMultiplayerStorage } from '@/infrastructure/multiplayer/seatStorage'
import { setRoomStoreDeps, useRoomStore } from '@/presentation/stores/roomStore'
import QrCode from '@/presentation/components/QrCode.vue'
import { fakeServer, LEA, roomWith, seatOf, TOM } from '@/presentation/stores/roomStore.fakes'
import LobbyView from '@/presentation/views/LobbyView.vue'
import MultiplayerView from '@/presentation/views/MultiplayerView.vue'

let server: ReturnType<typeof fakeServer>
let pinia: Pinia
const storage = browserMultiplayerStorage()

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  server = fakeServer()
  setRoomStoreDeps({ connect: (listeners) => server.connect(listeners), storage })
  pinia = createPinia()
  setActivePinia(pinia)
})

function makeRouter(): Router {
  const Home = { render: () => h('p', 'home') }
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: Home },
      { path: '/multi', name: 'multi', component: MultiplayerView },
      { path: '/multi/salle', name: 'lobby', component: LobbyView },
    ],
  })
}

/** Open `path` in the app; the router shows the screen it leads to. */
async function open(path: string) {
  const router = makeRouter()
  await router.push(path)
  await router.isReady()
  const wrapper = mount(RouterView, {
    global: { plugins: [router, pinia] },
    attachTo: document.body,
  })
  await flushPromises()
  return { wrapper, router }
}

describe('MultiplayerView', () => {
  it('creates a room and moves to the waiting room', async () => {
    const { wrapper, router } = await open('/multi')
    const create = wrapper.get('[data-testid="create-button"]')
    expect(create.attributes('disabled')).toBeDefined()

    await wrapper.get('[data-testid="pseudo-input"]').setValue('  Léa  ')
    await create.trigger('click')
    await flushPromises()

    expect(server.sent[0]).toEqual({ event: 'room:create', payload: { pseudo: 'Léa' } })
    expect(router.currentRoute.value.name).toBe('lobby')
    wrapper.unmount()
  })

  it('opens an invitation link ready to join', async () => {
    const { wrapper, router } = await open('/multi?code=abc-234')
    expect(wrapper.text()).toContain('ABC 234')
    expect(wrapper.find('[data-testid="create-button"]').exists()).toBe(false)

    await wrapper.get('[data-testid="pseudo-input"]').setValue('Tom')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(server.sent[0]).toEqual({
      event: 'room:join',
      payload: { code: 'ABC234', pseudo: 'Tom' },
    })
    expect(router.currentRoute.value.name).toBe('lobby')
    wrapper.unmount()
  })

  it('says in French why the server refused', async () => {
    server.answer = () => ({ ok: false, error: 'PSEUDO_TAKEN' })
    const { wrapper, router } = await open('/multi')

    await wrapper.get('[data-testid="pseudo-input"]').setValue('Tom')
    await wrapper.get('[data-testid="code-input"]').setValue('abc234')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('déjà pris')
    expect(router.currentRoute.value.name).toBe('multi')
    wrapper.unmount()
  })

  it('flags a code that cannot exist', async () => {
    const { wrapper } = await open('/multi')
    await wrapper.get('[data-testid="code-input"]').setValue('ABC10O')
    expect(wrapper.text()).toContain('sans 0, O, 1 ni I')
    wrapper.unmount()
  })

  it('takes a seated player straight back to their room', async () => {
    storage.saveSeat(seatOf(LEA.id))
    const { wrapper, router } = await open('/multi')

    expect(server.events()).toEqual(['room:resume'])
    expect(router.currentRoute.value.name).toBe('lobby')
    wrapper.unmount()
  })
})

describe('LobbyView', () => {
  async function hostWithTom() {
    const store = useRoomStore()
    await store.create('Léa')
    server.push.state(roomWith([LEA, TOM]))
    return open('/multi/salle')
  }

  it('shows the code and the players, with the host controls', async () => {
    const { wrapper } = await hostWithTom()

    expect(wrapper.get('[data-testid="room-code"]').text()).toContain('A B C 2 3 4')
    const members = wrapper.findAll('[data-testid="members"] li')
    expect(members.map((m) => m.text())).toEqual([
      expect.stringMatching(/Léa\s*\(toi\)\s*Hôte/),
      expect.stringContaining('Tom'),
    ])
    expect(wrapper.findAll('[data-testid="kick"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="start"]').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  describe('inviting', () => {
    const writeText = vi.fn<(text: string) => Promise<void>>()

    beforeEach(() => {
      writeText.mockReset().mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    })
    afterEach(() => {
      Reflect.deleteProperty(navigator, 'clipboard')
    })

    it('copies just the code with the button next to it', async () => {
      const { wrapper } = await hostWithTom()
      const copy = wrapper.get('[data-testid="copy-code"]')
      expect(copy.attributes('aria-label')).toBe('Copier le code')

      await copy.trigger('click')
      await flushPromises()

      expect(writeText).toHaveBeenCalledWith('ABC234')
      expect(copy.attributes('aria-label')).toBe('Code copié')
      expect(wrapper.get('[role="status"]').text()).toBe('Code copié !')
      wrapper.unmount()
    })

    it('says so when the code could not be copied', async () => {
      writeText.mockRejectedValue(new Error('denied'))
      const { wrapper } = await hostWithTom()

      await wrapper.get('[data-testid="copy-code"]').trigger('click')
      await flushPromises()

      expect(wrapper.get('[role="status"]').text()).toContain('recopie le code à la main')
      expect(wrapper.get('[data-testid="copy-code"]').attributes('aria-label')).toBe(
        'Copier le code',
      )
      wrapper.unmount()
    })

    it('shows the QR code of the invitation link on demand, following a new code', async () => {
      const { wrapper } = await hostWithTom()
      const toggle = wrapper.get('[data-testid="toggle-qr"]')
      expect(toggle.attributes('aria-expanded')).toBe('false')
      expect(wrapper.find('[data-testid="qr-code"]').exists()).toBe(false)

      await toggle.trigger('click')

      expect(toggle.attributes('aria-expanded')).toBe('true')
      const qr = wrapper.getComponent(QrCode)
      expect(qr.props('text')).toMatch(/^http:\/\/[^/]+\/.*multi\?code=ABC234$/)
      expect(qr.attributes('aria-label')).toBe('QR code du lien pour rejoindre la salle')

      server.push.state(roomWith([LEA, TOM], { code: 'XYZ789' }))
      await flushPromises()
      expect(wrapper.getComponent(QrCode).props('text')).toMatch(/code=XYZ789$/)

      await toggle.trigger('click')
      expect(wrapper.find('[data-testid="qr-code"]').exists()).toBe(false)
      wrapper.unmount()
    })
  })

  it('excludes a player and changes the code by default', async () => {
    const { wrapper } = await hostWithTom()

    await wrapper.get('[data-testid="kick"]').trigger('click')
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain('Retirer Tom ?')
    expect((wrapper.get('[data-testid="change-code"]').element as HTMLInputElement).checked).toBe(
      true,
    )
    const confirm = dialog.findAll('button').find((b) => b.text() === 'Retirer')
    await confirm?.trigger('click')
    await flushPromises()

    expect(server.sent.at(-1)).toEqual({
      event: 'room:kick',
      payload: { memberId: TOM.id, changeCode: true },
    })
    wrapper.unmount()
  })

  it('can exclude without changing the code', async () => {
    const { wrapper } = await hostWithTom()

    await wrapper.get('[data-testid="kick"]').trigger('click')
    await wrapper.get('[data-testid="change-code"]').setValue(false)
    const confirm = wrapper
      .get('[role="dialog"]')
      .findAll('button')
      .find((b) => b.text() === 'Retirer')
    await confirm?.trigger('click')
    await flushPromises()

    expect(server.sent.at(-1)?.payload).toEqual({ memberId: TOM.id, changeCode: false })
    wrapper.unmount()
  })

  it('keeps the start button off while a player is disconnected', async () => {
    const { wrapper } = await hostWithTom()
    server.push.state(roomWith([LEA, { ...TOM, connected: false }]))
    await flushPromises()

    expect(wrapper.get('[data-testid="disconnected"]').text()).toBe('Déconnecté')
    expect(wrapper.get('[data-testid="start"]').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('retire les absents')
    wrapper.unmount()
  })

  it('shows a guest who the room is waiting for, without host controls', async () => {
    await useRoomStore().join('ABC234', 'Tom')
    const { wrapper } = await open('/multi/salle')

    expect(wrapper.find('[data-testid="kick"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="start"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="waiting-host"]').text()).toContain('Léa')
    wrapper.unmount()
  })

  it('sends an excluded player back to the join screen, saying why', async () => {
    await useRoomStore().join('ABC234', 'Tom')
    const { wrapper, router } = await open('/multi/salle')

    server.push.closed('kicked')
    await flushPromises()

    expect(router.currentRoute.value.name).toBe('multi')
    expect(wrapper.get('[data-testid="exit-notice"]').text()).toContain('retiré')
    wrapper.unmount()
  })

  it('finds its seat again after a reload, or goes to the join screen without one', async () => {
    storage.saveSeat(seatOf(LEA.id))
    const reloaded = await open('/multi/salle')
    expect(reloaded.wrapper.findAll('[data-testid="members"] li')).toHaveLength(2)
    reloaded.wrapper.unmount()

    setActivePinia((pinia = createPinia()))
    storage.forgetSeat(seatOf(LEA.id))
    const fresh = await open('/multi/salle')
    expect(fresh.router.currentRoute.value.name).toBe('multi')
    fresh.wrapper.unmount()
  })

  it('prepares the table once the game has started', async () => {
    const { wrapper } = await hostWithTom()
    server.push.state(roomWith([LEA, TOM], { phase: 'playing' }))
    await flushPromises()

    expect(wrapper.find('[data-testid="game-loading"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="kick"]').exists()).toBe(false)
    wrapper.unmount()
  })

  describe('leaving a game', () => {
    async function inGame() {
      const opened = await hostWithTom()
      server.push.state(roomWith([LEA, TOM], { phase: 'playing' }))
      await flushPromises()
      await opened.wrapper.get('button[aria-label="Quitter la salle"]').trigger('click')
      return opened
    }

    const dialogButton = (wrapper: Awaited<ReturnType<typeof inGame>>['wrapper'], text: string) =>
      wrapper
        .findAll('[role="dialog"] button')
        .find((b) => b.text() === text)
        ?.trigger('click')

    it('lets the player come back later, keeping their seat', async () => {
      const { wrapper, router } = await inGame()
      expect(wrapper.get('[role="dialog"]').text()).toContain('Quitter la partie ?')

      await dialogButton(wrapper, 'Quitter')
      await flushPromises()

      expect(server.events().at(-1)).toBe('room:leave')
      expect(storage.loadSeat()).toEqual(seatOf(LEA.id))
      expect(router.currentRoute.value.name).toBe('home')
      wrapper.unmount()
    })

    it('asks once more, then gives the game up for good', async () => {
      const { wrapper, router } = await inGame()

      await wrapper.get('[data-testid="abandon"]').trigger('click')
      const dialog = wrapper.get('[role="dialog"]')
      expect(dialog.text()).toContain('Abandonner la partie ?')
      expect(dialog.text()).toContain('avec ton score')
      expect(server.events()).not.toContain('room:quit')

      await dialogButton(wrapper, 'Abandonner')
      await flushPromises()

      expect(server.sent.at(-1)).toEqual({ event: 'room:quit', payload: seatOf(LEA.id) })
      expect(storage.loadSeat()).toBeNull()
      expect(router.currentRoute.value.name).toBe('home')
      wrapper.unmount()
    })

    it('stays in the room and says why when the game could not be given up', async () => {
      const { wrapper, router } = await inGame()
      server.answer = (event) =>
        event === 'room:quit' ? { ok: false, error: 'RATE_LIMITED' } : undefined

      await wrapper.get('[data-testid="abandon"]').trigger('click')
      await dialogButton(wrapper, 'Abandonner')
      await flushPromises()

      expect(router.currentRoute.value.name).toBe('lobby')
      expect(wrapper.get('[role="alert"]').text()).toContain('Trop de tentatives')
      expect(storage.loadSeat()).toEqual(seatOf(LEA.id))
      wrapper.unmount()
    })

    it('only offers to leave in the waiting room, where the seat is freed anyway', async () => {
      const { wrapper } = await hostWithTom()
      await wrapper.get('button[aria-label="Quitter la salle"]').trigger('click')

      expect(wrapper.get('[role="dialog"]').text()).toContain('Quitter la salle ?')
      expect(wrapper.find('[data-testid="abandon"]').exists()).toBe(false)
      wrapper.unmount()
    })
  })
})
