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

function mountRow(total: number, numbers: readonly NumberValue[], status: PlayerStatus) {
  const id = createPlayerId('p1')
  return mount(PlayerRow, {
    props: {
      player: { id, pseudo: 'martin', totalScore: total },
      seat: 0,
      state: { ...createPlayerRoundState(id), numberCards: numbers.map(n), status },
      isActive: true,
      isDealer: false,
    },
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
})
