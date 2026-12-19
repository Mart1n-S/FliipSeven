import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { BOT_NAMES, botNames } from '@/presentation/stores/bots'
import { useGameStore } from '@/presentation/stores/gameStore'
import BotSetupView from '@/presentation/views/BotSetupView.vue'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})

async function openSetup() {
  const Empty = { render: () => h('p') }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/robots', name: 'bots', component: BotSetupView },
      { path: '/', name: 'home', component: Empty },
      { path: '/game', name: 'game', component: Empty },
    ],
  })
  await router.push('/robots')
  await router.isReady()
  const wrapper = mount(BotSetupView, { global: { plugins: [router] } })
  return { wrapper, router }
}

const names = (wrapper: Awaited<ReturnType<typeof openSetup>>['wrapper']) =>
  wrapper.findAll('[data-testid="bot-name"]').map((chip) => chip.text())

describe('BotSetupView', () => {
  it('starts with one robot, and keeps between 1 and 17', async () => {
    const { wrapper } = await openSetup()
    const count = () => wrapper.get('[data-testid="bot-count"]').text()
    const fewer = wrapper.get('[data-testid="fewer-bots"]')
    const more = wrapper.get('[data-testid="more-bots"]')

    expect(count()).toBe('1')
    expect(names(wrapper)).toEqual(['Bip'])
    expect(fewer.attributes('disabled')).toBeDefined()

    await more.trigger('click')
    expect(count()).toBe('2')
    expect(names(wrapper)).toEqual(['Bip', 'Pixel'])
    await fewer.trigger('click')
    expect(count()).toBe('1')

    for (let i = 0; i < 20; i++) await more.trigger('click')
    expect(count()).toBe('17')
    expect(more.attributes('disabled')).toBeDefined()
    expect(names(wrapper)).toHaveLength(17)
  })

  it('waits for a pseudo before starting', async () => {
    const { wrapper, router } = await openSetup()
    const start = wrapper.get('button[type="submit"]')
    expect(start.attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('Choisis un pseudo pour démarrer.')

    await wrapper.get('input').setValue('   ')
    await wrapper.get('form').trigger('submit')
    expect(useGameStore().game).toBeNull()
    expect(router.currentRoute.value.name).toBe('bots')
  })

  it('seats the human first and the robots after, then opens the game', async () => {
    const { wrapper, router } = await openSetup()
    await wrapper.get('input').setValue('  Alice ')
    await wrapper.get('[data-testid="more-bots"]').trigger('click')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    const store = useGameStore()
    expect(store.game?.players.map((p) => p.pseudo)).toEqual(['Alice', 'Bip', 'Pixel'])
    expect(store.botSeats).toEqual([1, 2])
    expect(router.currentRoute.value.name).toBe('game')
  })

  it('never gives a robot the human pseudo', async () => {
    const { wrapper } = await openSetup()
    await wrapper.get('input').setValue('bip')
    expect(names(wrapper)).toEqual(['Pixel'])
  })

  it('has enough names for a full table, whatever the human is called', () => {
    for (const human of ['Alice', ...BOT_NAMES]) {
      const robots = botNames(17, human)
      const everyone = new Set([human, ...robots].map((name) => name.toLocaleLowerCase()))
      expect(everyone.size).toBe(18)
    }
  })
})
