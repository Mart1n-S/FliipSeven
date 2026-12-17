import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { Card } from '@/domain/entities/Card'
import { createCardId } from '@/domain/value-objects/CardId'
import { NUMBER_VALUES } from '@/domain/value-objects/NumberValue'
import CardView from '@/presentation/components/CardView.vue'

const seven: Card = { id: createCardId('n7'), kind: 'number', value: 7 }
const twelve: Card = { id: createCardId('n12'), kind: 'number', value: 12 }
const timesTwo: Card = { id: createCardId('m2'), kind: 'modifier', modifier: 'fois-2' }
const plusTen: Card = { id: createCardId('m10'), kind: 'modifier', modifier: 'plus-10' }
const stop: Card = { id: createCardId('a1'), kind: 'action', action: 'freeze' }
const three: Card = { id: createCardId('a2'), kind: 'action', action: 'flip-three' }
const secondChance: Card = { id: createCardId('a3'), kind: 'action', action: 'second-chance' }

describe('CardView', () => {
  it('shows the card image, a lossless WebP bundled with the app', () => {
    const wrapper = mount(CardView, { props: { card: seven } })
    const img = wrapper.get('img')
    expect(img.attributes('src')).toMatch(/7\.webp/)
    expect(img.attributes('alt')).toBe('Carte 7')
    expect(wrapper.find('[data-testid="card-drawn"]').exists()).toBe(false)
  })

  it('has an image for every card of the deck', () => {
    const cards: Card[] = [
      ...NUMBER_VALUES.map((value) => ({
        id: createCardId(`n${value}`),
        kind: 'number' as const,
        value,
      })),
      ...(['fois-2', 'plus-2', 'plus-4', 'plus-6', 'plus-8', 'plus-10'] as const).map(
        (modifier) => ({ id: createCardId(modifier), kind: 'modifier' as const, modifier }),
      ),
      stop,
      three,
      secondChance,
    ]
    for (const card of cards) {
      const wrapper = mount(CardView, { props: { card } })
      expect(wrapper.find('img').exists(), JSON.stringify(card)).toBe(true)
    }
  })

  it('draws the card with its number when the image cannot be loaded (offline)', async () => {
    const wrapper = mount(CardView, { props: { card: twelve, size: 'sm' } })
    await wrapper.get('img').trigger('error')

    expect(wrapper.find('img').exists()).toBe(false)
    const drawn = wrapper.get('[data-testid="card-drawn"]')
    expect(drawn.attributes('role')).toBe('img')
    expect(drawn.attributes('aria-label')).toBe('Carte 12')
    expect(drawn.attributes('data-kind')).toBe('number')
    expect(drawn.text()).toBe('12')
    expect(drawn.classes()).toContain('w-9')
  })

  it('draws bonus and special cards with their symbol', async () => {
    const cases: [Card, string, string][] = [
      [timesTwo, 'modifier', '×2'],
      [plusTen, 'modifier', '+10'],
      [stop, 'freeze', 'STOP'],
      [three, 'flip-three', ''],
      [secondChance, 'second-chance', ''],
    ]
    for (const [card, kind, text] of cases) {
      const wrapper = mount(CardView, { props: { card } })
      await wrapper.get('img').trigger('error')
      const drawn = wrapper.get('[data-testid="card-drawn"]')
      expect(drawn.attributes('data-kind')).toBe(kind)
      expect(drawn.text()).toBe(text)
      if (!text) expect(drawn.find('svg').exists()).toBe(true)
    }
  })

  it('tries the image again when the card changes', async () => {
    const wrapper = mount(CardView, { props: { card: seven } })
    await wrapper.get('img').trigger('error')
    expect(wrapper.find('img').exists()).toBe(false)

    await wrapper.setProps({ card: twelve })
    expect(wrapper.get('img').attributes('src')).toMatch(/12\.webp/)
  })
})
