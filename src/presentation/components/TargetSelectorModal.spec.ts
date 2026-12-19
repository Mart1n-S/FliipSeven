import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import TargetSelectorModal from '@/presentation/components/TargetSelectorModal.vue'
import { createCardId } from '@/domain/value-objects/CardId'

describe('TargetSelectorModal', () => {
  const emptyHand = { numberCards: [], modifiers: [], secondChance: null }
  const choices = [
    {
      index: 0,
      pseudo: 'Alice',
      roundScore: 12,
      total: 64,
      isOrigin: true,
      isYou: false,
      hand: {
        numberCards: [
          { id: createCardId('number-5-0'), kind: 'number' as const, value: 5 as const },
          { id: createCardId('number-7-0'), kind: 'number' as const, value: 7 as const },
        ],
        modifiers: [],
        secondChance: null,
      },
    },
    {
      index: 1,
      pseudo: 'Bob',
      roundScore: 30,
      total: 110,
      isOrigin: false,
      isYou: false,
      hand: emptyHand,
    },
  ]

  it('explains that the target of a Stop card keeps their points', () => {
    const wrapper = mount(TargetSelectorModal, {
      props: {
        card: { id: createCardId('action-freeze-0'), kind: 'action', action: 'freeze' },
        originPseudo: 'Alice',
        choices,
      },
    })

    expect(wrapper.text()).toContain('Carte Stop')
    expect(wrapper.text()).toContain('garde ses points')
    expect(wrapper.text()).not.toMatch(/perdu/i)
  })

  it('shows the cards, round points and provisional game total of every target', () => {
    const wrapper = mount(TargetSelectorModal, {
      props: {
        card: { id: createCardId('action-freeze-0'), kind: 'action', action: 'freeze' },
        originPseudo: 'Alice',
        choices,
      },
    })

    const rows = wrapper.findAll('li button')
    expect(rows[0]!.findAll('img')).toHaveLength(2)
    expect(rows[0]!.find('[data-testid="target-round-score"]').text()).toBe('12')
    expect(rows[0]!.find('[data-testid="target-total"]').text()).toBe('76')
    expect(rows[0]!.find('[data-testid="target-total-detail"]').text()).toBe('64 + 12')
    expect(rows[0]!.text()).toContain('a pioché la carte')
    expect(rows[0]!.attributes('aria-label')).toBe(
      'Alice (a pioché la carte) : 12 points cette manche, total provisoire 76 points (64 avant la manche)',
    )
    expect(rows[1]!.text()).toContain("Aucune carte pour l'instant")
    expect(rows[1]!.text()).not.toContain('a pioché la carte')
  })

  it('marks the robots and the human, against robots', () => {
    const wrapper = mount(TargetSelectorModal, {
      props: {
        card: { id: createCardId('action-flip-three-0'), kind: 'action', action: 'flip-three' },
        originPseudo: 'Alice',
        choices: [
          { ...choices[0]!, isYou: true },
          { ...choices[1]!, pseudo: 'Bip', isBot: true },
        ],
      },
    })

    const rows = wrapper.findAll('li button')
    expect(rows[0]!.text()).toContain('Alice (toi)')
    expect(rows[0]!.find('[data-testid="bot-mark"]').exists()).toBe(false)
    expect(rows[1]!.find('[data-testid="bot-mark"]').exists()).toBe(true)
    expect(rows[1]!.attributes('aria-label')).toMatch(/^Bip \(robot\) :/)
  })

  it('emits the chosen seat', async () => {
    const wrapper = mount(TargetSelectorModal, {
      props: {
        card: { id: createCardId('action-flip-three-0'), kind: 'action', action: 'flip-three' },
        originPseudo: 'Alice',
        choices,
      },
    })

    await wrapper.findAll('li button')[1]!.trigger('click')
    expect(wrapper.emitted('select')).toEqual([[1]])
  })
})
