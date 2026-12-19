import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { NumberCard } from '@/domain/entities/Card'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'
import { createPlayerRoundState } from '@/domain/entities/PlayerRoundState'
import { createCardId } from '@/domain/value-objects/CardId'
import type { NumberValue } from '@/domain/value-objects/NumberValue'
import { createPlayerId } from '@/domain/value-objects/PlayerId'
import PlayerRow from '@/presentation/components/PlayerRow.vue'

function n(value: NumberValue): NumberCard {
  return { id: createCardId(`n-${value}`), kind: 'number', value }
}

function mountRow(
  total: number,
  numbers: readonly NumberValue[],
  status: PlayerStatus,
  extra: { isDealer?: boolean; forcedRemaining?: number | null } = {},
) {
  const id = createPlayerId('p1')
  return mount(PlayerRow, {
    props: {
      player: { id, pseudo: 'martin', totalScore: total },
      seat: 0,
      state: { ...createPlayerRoundState(id), numberCards: numbers.map(n), status },
      isActive: true,
      isDealer: false,
      ...extra,
    },
    attachTo: document.body,
  })
}

describe('PlayerRow', () => {
  it('shows the round score big, with the provisional game total spelled out under it', () => {
    const wrapper = mountRow(64, [8, 9], 'active')

    expect(wrapper.get('[data-testid="round-score"]').text()).toBe('17')
    expect(wrapper.get('[data-testid="provisional-total"]').text()).toBe('64 + 17 = 81')
    expect(wrapper.text()).toContain('17 points cette manche. Total provisoire : 81 points')
  })

  it('keeps the previous total of an eliminated player, who scores nothing this round', () => {
    const wrapper = mountRow(64, [8, 8], 'busted')

    expect(wrapper.get('[data-testid="round-score"]').text()).toBe('0')
    expect(wrapper.get('[data-testid="provisional-total"]').text()).toBe('64 + 0 = 64')
  })

  it('explains the "D" of the dealer on a tap, until a tap elsewhere', async () => {
    const wrapper = mountRow(0, [3], 'active', { isDealer: true })
    expect(wrapper.find('[data-testid="dealer-help"]').exists()).toBe(false)

    await wrapper.get('[data-testid="dealer-help-button"]').trigger('click')
    expect(wrapper.get('[data-testid="dealer-help"]').text()).toContain(
      'cette personne distribue les cartes',
    )

    // A later tap elsewhere (two taps never come in the same instant).
    await new Promise((resolve) => setTimeout(resolve, 0))
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="dealer-help"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('has nothing to explain for a player who does not deal', () => {
    const wrapper = mountRow(0, [3], 'active')
    expect(wrapper.find('[data-testid="dealer-help-button"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('counts the Trois à la suite cards the player has received', () => {
    const wrapper = mountRow(0, [3], 'active', { forcedRemaining: 2 })
    const counter = wrapper.get('[data-testid="forced-counter"]')

    expect(counter.findAll('[data-filled="true"]')).toHaveLength(1)
    expect(counter.findAll('[data-filled="false"]')).toHaveLength(2)
    expect(counter.text()).toContain('encore 2 cartes à recevoir')
    wrapper.unmount()
  })
})

describe('PlayerRow, out of the round', () => {
  function card(id: string, value: NumberValue): NumberCard {
    return { id: createCardId(id), kind: 'number', value }
  }

  function mountOut(status: PlayerStatus, numberCards: readonly NumberCard[]) {
    const id = createPlayerId('p1')
    return mount(PlayerRow, {
      props: {
        player: { id, pseudo: 'martin', totalScore: 20 },
        seat: 0,
        state: { ...createPlayerRoundState(id), numberCards, status },
        isActive: false,
        isDealer: false,
      },
    })
  }

  it('on a doublon, rings the two identical cards, tears the second one and fades the rest', () => {
    const wrapper = mountOut('busted', [card('a', 5), card('b', 9), card('c', 2), card('d', 9)])

    expect(wrapper.get('article').classes()).toContain('row-doublon')
    expect(wrapper.get('article').classes()).not.toContain('opacity-60')
    expect(wrapper.get('[data-testid="ribbon-doublon"]').text()).toBe('Doublon')
    const slots = wrapper.findAll('[data-testid="number-slot"]')
    expect(slots.map((s) => s.attributes('data-duplicate') === 'true')).toEqual([
      false,
      true,
      false,
      true,
    ])
    expect(slots.map((s) => s.classes('opacity-45'))).toEqual([true, false, true, false])
    // Only the card that came second is torn.
    expect(slots[3]!.find('[data-testid="torn-card"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-testid="torn-card"]')).toHaveLength(1)
  })

  it('after a Stop card, takes the blue of the card under its ribbon', () => {
    const wrapper = mountOut('frozen', [card('a', 5), card('b', 9)])

    expect(wrapper.get('article').classes()).toContain('row-stop')
    expect(wrapper.find('[data-testid="ribbon-stop"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="torn-card"]').exists()).toBe(false)
  })

  it('keeps a voluntary stop plain, worded apart from the Stop card', () => {
    const wrapper = mountOut('stayed', [card('a', 5), card('b', 9)])

    expect(wrapper.get('article').classes()).not.toContain('row-stop')
    expect(wrapper.text()).toContain('Points gardés')
    expect(wrapper.find('.ribbon').exists()).toBe(false)
  })
})
