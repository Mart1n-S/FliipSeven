import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import HowToPlay from '@/presentation/components/HowToPlay.vue'
import HowToScene from '@/presentation/components/HowToScene.vue'
import { HOW_TO_PLAY_SCENES } from '@/presentation/components/howToPlayScenes'

const drawScene = HOW_TO_PLAY_SCENES.find((s) => s.id === 'draw')!
/** Time the "Piocher ou s'arrêter" example takes to reach its outcome. */
const DRAW_SCENE_MS = drawScene.frames.reduce((total, frame) => total + frame.delay, 0)

type Wrapper = Pick<VueWrapper, 'find' | 'findAll' | 'get'>

function mountDrawScene() {
  return mount(HowToScene, { props: { scene: drawScene, number: 1, current: true } })
}

const outcome = (wrapper: Wrapper) => wrapper.find('[data-testid="how-to-play-outcome"]')

const cards = (wrapper: Wrapper) =>
  wrapper.findAll('[data-testid="how-card"]').map((card) => card.attributes('data-face'))

const score = (wrapper: Wrapper) => wrapper.get('[data-testid="how-score"]').text()

const button = (wrapper: Wrapper) => wrapper.get('[data-testid="how-play"]')

describe('HowToPlay', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('lists every example, numbered, each with its own play button', () => {
    const wrapper = mount(HowToPlay)

    const scenes = wrapper.findAll('[data-testid="how-to-play-scene"]')
    expect(scenes).toHaveLength(HOW_TO_PLAY_SCENES.length)
    expect(scenes[0]!.find('h3').text()).toBe('Piocher ou s’arrêter')
    expect(scenes[7]!.find('h3').text()).toBe('Fin de partie')
    expect(wrapper.text()).toContain('8 exemples')
    expect(button(scenes[1]!).attributes('aria-label')).toBe('Lire l’exemple « Doublon »')
    wrapper.unmount()
  })

  it('tells screen readers what each example shows', () => {
    const wrapper = mount(HowToPlay)

    expect(wrapper.text()).toContain(
      'Exemple : le joueur pioche 5, 9 puis 2, s’arrête et garde 16 points.',
    )
    wrapper.unmount()
  })

  it('plays one example at a time: starting another one pauses the first', async () => {
    const wrapper = mount(HowToPlay)
    const [first, second] = wrapper.findAll('[data-testid="how-to-play-scene"]')

    await button(first!).trigger('click')
    await vi.advanceTimersByTimeAsync(1000)
    expect(button(first!).text()).toBe('Pause')

    await button(second!).trigger('click')
    expect(button(first!).text()).toBe('Reprendre')
    expect(button(second!).text()).toBe('Pause')

    await vi.advanceTimersByTimeAsync(5000)
    expect(cards(first!)).toEqual(['5'])
    wrapper.unmount()
  })
})

describe('HowToScene', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('stays still on how the example ends until it is played', async () => {
    const wrapper = mountDrawScene()

    await vi.advanceTimersByTimeAsync(10_000)
    expect(cards(wrapper)).toEqual(['5', '9', '2'])
    expect(outcome(wrapper).text()).toBe('Stop : 16 points gardés')
    expect(button(wrapper).text()).toBe('Lire')
    wrapper.unmount()
  })

  it('deals the cards one by one when played, adds them up, then says how it ends', async () => {
    const wrapper = mountDrawScene()

    await button(wrapper).trigger('click')
    expect(cards(wrapper)).toEqual([])
    expect(button(wrapper).text()).toBe('Pause')

    await vi.advanceTimersByTimeAsync(1000)
    expect(cards(wrapper)).toEqual(['5'])
    expect(score(wrapper)).toBe('5')
    expect(outcome(wrapper).exists()).toBe(false)

    await vi.advanceTimersByTimeAsync(DRAW_SCENE_MS - 1000)
    expect(cards(wrapper)).toEqual(['5', '9', '2'])
    expect(score(wrapper)).toBe('16')
    expect(outcome(wrapper).text()).toBe('Stop : 16 points gardés')

    // Played once, then it waits: no loop.
    await vi.advanceTimersByTimeAsync(10_000)
    expect(outcome(wrapper).exists()).toBe(true)
    expect(button(wrapper).text()).toBe('Rejouer')
    wrapper.unmount()
  })

  it('pauses where it is, and resumes from there', async () => {
    const wrapper = mountDrawScene()

    await button(wrapper).trigger('click')
    await vi.advanceTimersByTimeAsync(1000)
    await button(wrapper).trigger('click')
    expect(button(wrapper).text()).toBe('Reprendre')

    await vi.advanceTimersByTimeAsync(10_000)
    expect(cards(wrapper)).toEqual(['5'])

    await button(wrapper).trigger('click')
    await vi.advanceTimersByTimeAsync(DRAW_SCENE_MS)
    expect(cards(wrapper)).toEqual(['5', '9', '2'])
    expect(button(wrapper).text()).toBe('Rejouer')
    wrapper.unmount()
  })
})
