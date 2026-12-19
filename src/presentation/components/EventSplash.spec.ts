import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NumberCard, SecondChanceCard } from '@/domain/entities/Card'
import { createCardId } from '@/domain/value-objects/CardId'
import type { NumberValue } from '@/domain/value-objects/NumberValue'
import EventSplash from '@/presentation/components/EventSplash.vue'
import { SPLASH_DURATION_MS, type Splash } from '@/presentation/composables/useEventSplash'

function n(value: NumberValue, copy = 0): NumberCard {
  return { id: createCardId(`n-${value}-${copy}`), kind: 'number', value }
}

const sc: SecondChanceCard = { id: createCardId('sc'), kind: 'action', action: 'second-chance' }

const SPLASHES: readonly [Splash, string][] = [
  [{ kind: 'stop', pseudo: 'Mo', points: 12 }, 'garde ses 12 points'],
  [{ kind: 'second-chance', pseudo: 'Lou', card: n(12) }, 'Le 12 pioché et la Seconde Chance'],
  [
    { kind: 'second-chance-gained', origin: 'Lou', target: 'Lou', originOut: false, card: sc },
    'Lou pioche une Seconde Chance et la garde.',
  ],
  [
    { kind: 'second-chance-gained', origin: 'Lou', target: 'Mo', originOut: false, card: sc },
    'Lou en a déjà une : celle-ci va à Mo.',
  ],
  [
    { kind: 'second-chance-gained', origin: 'Lou', target: null, originOut: false, card: sc },
    'La carte est défaussée.',
  ],
  // Set aside during a Trois à la suite, then eliminated: not "already has one".
  [
    { kind: 'second-chance-gained', origin: 'Lou', target: 'Mo', originOut: true, card: sc },
    "Lou n'est plus dans la manche : sa Seconde Chance va à Mo.",
  ],
  [
    { kind: 'second-chance-gained', origin: 'Lou', target: null, originOut: true, card: sc },
    "Lou n'est plus dans la manche et personne d'autre ne peut la recevoir.",
  ],
  [{ kind: 'three', pseudo: 'Alexandrine' }, 'reçoit les 3 prochaines cartes'],
  [{ kind: 'bust', pseudo: 'Firjolin', cards: [n(10, 0), n(10, 1)] }, 'Deuxième 10'],
  [
    { kind: 'flip7', pseudo: 'Sam', cards: ([0, 1, 2, 3, 4, 5, 6] as const).map((v) => n(v)) },
    'Sam a 7 cartes différentes',
  ],
]

describe('EventSplash', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it.each(SPLASHES)('tells what happened ($kind)', (splash, caption) => {
    const wrapper = mount(EventSplash, { props: { splash } })

    expect(wrapper.attributes('data-kind')).toBe(splash.kind)
    expect(wrapper.attributes('role')).toBe('status')
    expect(wrapper.text()).toContain(caption)
  })

  it('calls an eliminated player "éliminé", not "saute"', () => {
    const wrapper = mount(EventSplash, {
      props: { splash: { kind: 'bust', pseudo: 'Firjolin', cards: [n(10, 0), n(10, 1)] } },
    })

    expect(wrapper.text()).toContain('ÉLIMINÉ')
    expect(wrapper.text()).not.toMatch(/saut/i)
  })

  it('shows face-down cards numbered 1 to 3 for Trois à la suite', () => {
    const wrapper = mount(EventSplash, { props: { splash: { kind: 'three', pseudo: 'Mo' } } })

    expect(wrapper.text()).toContain('?')
    expect(wrapper.text()).toMatch(/1.*2.*3/s)
  })

  it('shows the Stop card itself, as it is drawn, with its padlock', () => {
    const wrapper = mount(EventSplash, {
      props: { splash: { kind: 'stop', pseudo: 'Mo', points: 12 } },
    })

    expect(wrapper.get('img').attributes('alt')).toBe('Carte Stop')
    expect(wrapper.text()).toContain('Carte Stop')
    expect(wrapper.text()).toContain('Mo sort de la manche et garde ses 12 points.')
    expect(wrapper.text()).not.toMatch(/arrêté|STOP/)
  })

  it('says how many points a player stopped with nothing keeps', () => {
    const wrapper = mount(EventSplash, {
      props: { splash: { kind: 'stop', pseudo: 'Mo', points: 0 } },
    })

    expect(wrapper.text()).toContain('sans point')
  })

  it('ends by itself once there was time to read it', () => {
    const wrapper = mount(EventSplash, { props: { splash: { kind: 'three', pseudo: 'Mo' } } })

    vi.advanceTimersByTime(SPLASH_DURATION_MS.three - 1)
    expect(wrapper.emitted('done')).toBeUndefined()

    vi.advanceTimersByTime(1)
    expect(wrapper.emitted('done')).toHaveLength(1)
  })

  it('leaves at least 10 seconds to read what a Seconde Chance does', () => {
    expect(SPLASH_DURATION_MS['second-chance']).toBeGreaterThanOrEqual(10_000)
    expect(SPLASH_DURATION_MS['second-chance-gained']).toBeGreaterThanOrEqual(10_000)
  })

  it('shows the time left and how to skip it', () => {
    const wrapper = mount(EventSplash, { props: { splash: { kind: 'three', pseudo: 'Mo' } } })

    expect(wrapper.text()).toMatch(/pour continuer/)
    expect(wrapper.get('[data-testid="splash-countdown"]').attributes('style')).toContain(
      `${SPLASH_DURATION_MS.three}ms`,
    )
  })

  it('can be skipped with a tap or Escape', async () => {
    const wrapper = mount(EventSplash, {
      props: { splash: { kind: 'stop', pseudo: 'Mo', points: 3 } },
      attachTo: document.body,
    })

    await wrapper.get('button[aria-label="Passer l\'animation"]').trigger('click')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))

    expect(wrapper.emitted('done')).toHaveLength(2)
    wrapper.unmount()
  })

  it('online, lasts the time the server holds the game, and nobody can skip it', async () => {
    const wrapper = mount(EventSplash, {
      props: {
        splash: { kind: 'stop', pseudo: 'Mo', points: 3 },
        durationMs: 4000,
        skippable: false,
      },
      attachTo: document.body,
    })

    expect(wrapper.find('button[aria-label="Passer l\'animation"]').exists()).toBe(false)
    expect(wrapper.text()).not.toMatch(/pour continuer/)
    expect(wrapper.get('[data-testid="splash-countdown"]').attributes('style')).toContain('4000ms')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    vi.advanceTimersByTime(3999)
    expect(wrapper.emitted('done')).toBeUndefined()

    vi.advanceTimersByTime(1)
    expect(wrapper.emitted('done')).toHaveLength(1)
    wrapper.unmount()
  })

  it('restarts the clock when a new moment replaces the current one', async () => {
    const wrapper = mount(EventSplash, { props: { splash: { kind: 'three', pseudo: 'Mo' } } })

    vi.advanceTimersByTime(SPLASH_DURATION_MS.three - 100)
    await wrapper.setProps({ splash: { kind: 'stop', pseudo: 'Mo', points: 4 } })
    vi.advanceTimersByTime(200)
    expect(wrapper.emitted('done')).toBeUndefined()

    vi.advanceTimersByTime(SPLASH_DURATION_MS.stop)
    expect(wrapper.emitted('done')).toHaveLength(1)
  })
})
