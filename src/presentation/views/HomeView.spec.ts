import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { browserMultiplayerStorage } from '@/infrastructure/multiplayer/seatStorage'
import * as solo from '@/presentation/multiplayer.solo'
import { setRoomStoreDeps } from '@/presentation/stores/roomStore'
import { fakeServer } from '@/presentation/stores/roomStore.fakes'
import HomeView from '@/presentation/views/HomeView.vue'

const seat = { roomId: 'room-1', memberId: 'm-lea', token: 'abcdefghijklmnopqrstuv' }
const storage = browserMultiplayerStorage()
let server: ReturnType<typeof fakeServer>

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  server = fakeServer()
  setRoomStoreDeps({ connect: (listeners) => server.connect(listeners), storage })
  setActivePinia(createPinia())
})

async function openHome() {
  const Empty = { render: () => h('p') }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: HomeView },
      ...['setup', 'game', 'multi', 'lobby'].map((name) => ({
        path: `/${name}`,
        name,
        component: Empty,
      })),
    ],
  })
  await router.push('/')
  await router.isReady()
  const wrapper = mount(HomeView, {
    global: {
      plugins: [router],
      stubs: { HowToPlay: true, HomeFan: true, HomeBackdrop: true, ThemeToggle: true },
    },
  })
  return { wrapper, router }
}

describe('HomeView: way back to a multiplayer room', () => {
  it('offers to go back to a waiting room kept on this phone', async () => {
    storage.saveSeat(seat, { code: 'ABC234', phase: 'lobby' })
    const { wrapper, router } = await openHome()

    const back = wrapper.get('[data-testid="back-to-room"]')
    expect(back.text()).toContain('Revenir dans la salle')
    expect(back.text()).toContain('Salle ABC 234 · en attente du lancement')
    // "Jouer à plusieurs" would only lead back to the same room.
    expect(wrapper.find('[data-testid="play-together"]').exists()).toBe(false)

    await back.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('lobby')
  })

  it('offers to resume a game in progress', async () => {
    storage.saveSeat(seat, { code: 'XYZ789', phase: 'playing' })
    const { wrapper } = await openHome()

    const back = wrapper.get('[data-testid="back-to-room"]')
    expect(back.text()).toContain('Reprendre la partie à plusieurs')
    expect(back.text()).toContain('partie en cours')
  })

  it('gives a game up for good after asking, and frees the home screen', async () => {
    storage.saveSeat(seat, { code: 'XYZ789', phase: 'playing' })
    const { wrapper } = await openHome()

    const quit = wrapper.get('[data-testid="quit-room"]')
    expect(quit.text()).toBe('Abandonner cette partie')
    await quit.trigger('click')
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain('Abandonner la partie ?')
    expect(server.sent).toEqual([])

    await dialog
      .findAll('button')
      .find((b) => b.text() === 'Abandonner')
      ?.trigger('click')
    // The room store is loaded on demand.
    await vi.dynamicImportSettled()
    await flushPromises()

    expect(server.sent).toEqual([{ event: 'room:quit', payload: seat }])
    expect(storage.loadSavedRoom()).toBeNull()
    expect(wrapper.find('[data-testid="back-to-room"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="play-together"]').exists()).toBe(true)
  })

  it('offers to quit a waiting room, and keeps the seat when that fails', async () => {
    storage.saveSeat(seat, { code: 'ABC234', phase: 'lobby' })
    server.answer = () => ({ ok: false, error: 'NETWORK' })
    const { wrapper } = await openHome()

    const quit = wrapper.get('[data-testid="quit-room"]')
    expect(quit.text()).toBe('Quitter cette salle')
    await quit.trigger('click')
    await wrapper
      .get('[role="dialog"]')
      .findAll('button')
      .find((b) => b.text() === 'Quitter')
      ?.trigger('click')
    // The room store is loaded on demand.
    await vi.dynamicImportSettled()
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('Impossible de joindre le serveur')
    expect(wrapper.find('[data-testid="back-to-room"]').exists()).toBe(true)
    expect(storage.loadSavedRoom()).toEqual({ code: 'ABC234', phase: 'lobby' })
  })

  it('offers to play together when no seat is kept', async () => {
    const { wrapper } = await openHome()
    expect(wrapper.find('[data-testid="back-to-room"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="play-together"]').exists()).toBe(true)
  })

  it('offers nothing of the kind in the solo build, even with a seat saved', () => {
    storage.saveSeat(seat, { code: 'ABC234', phase: 'lobby' })
    expect(solo.multiplayerEnabled).toBe(false)
    expect(solo.savedRoom()).toBeNull()
    expect(solo.multiplayerRoutes).toEqual([])
  })

  it('has no seat to give up in the solo build', async () => {
    expect(await solo.quitSavedRoom()).toBeNull()
  })
})
