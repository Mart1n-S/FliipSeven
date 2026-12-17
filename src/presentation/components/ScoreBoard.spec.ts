import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ScoreBoard from '@/presentation/components/ScoreBoard.vue'

describe('ScoreBoard', () => {
  it('shows the draw pile and discard counts during a round', () => {
    const wrapper = mount(ScoreBoard, { props: { roundNumber: 4, deckSize: 47, discardSize: 31 } })

    const meter = wrapper.get('[data-testid="deck-meter"]')
    expect(meter.text()).toContain('Pioche 47')
    expect(meter.text()).toContain('Défausse 31')
  })

  it('hides the deck meter between rounds', () => {
    const wrapper = mount(ScoreBoard, {
      props: { roundNumber: 4, deckSize: 47, discardSize: 31, showDeck: false },
    })

    expect(wrapper.find('[data-testid="deck-meter"]').exists()).toBe(false)
  })

  it('no longer shows the dealer: the dealer token sits on their row', () => {
    const wrapper = mount(ScoreBoard, { props: { roundNumber: 1, deckSize: 80, discardSize: 0 } })

    expect(wrapper.text()).not.toContain('Donneur')
  })
})
