import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import EventBanner from '@/presentation/components/EventBanner.vue'
import { createCardId } from '@/domain/value-objects/CardId'

describe('EventBanner', () => {
  it('says that a player hit by a Stop card keeps their points', () => {
    const wrapper = mount(EventBanner, {
      props: { event: { kind: 'frozen', playerIndex: 1, playerPseudo: 'Bob' } },
    })

    expect(wrapper.text()).toContain('Carte Stop pour Bob')
    expect(wrapper.text()).toContain('garde ses points')
    expect(wrapper.text()).not.toMatch(/perdu/i)
  })

  it.each([
    ['drew', null, null, 'Une carte est piochée pour Bob.'],
    ['stayed', null, null, "Bob s'arrête et garde ses points."],
    ['took', 'flip-three', 'Bob', 'La carte Trois à la suite revient à Bob.'],
    ['gave', 'second-chance', 'Zoé', 'La carte Seconde Chance va à Zoé.'],
  ] as const)('says whose time ran out, and what it cost (%s)', (outcome, action, target, sub) => {
    const card =
      action === null ? null : { id: createCardId('action-x'), kind: 'action' as const, action }
    const wrapper = mount(EventBanner, {
      props: {
        event: {
          kind: 'timeout',
          playerIndex: 1,
          playerPseudo: 'Bob',
          outcome,
          card,
          targetPseudo: target,
        },
      },
    })

    expect(wrapper.text()).toContain('Temps écoulé pour Bob')
    expect(wrapper.text()).toContain(sub)
  })

  it('uses the official card names for a drawn special card', () => {
    const wrapper = mount(EventBanner, {
      props: {
        event: {
          kind: 'action-drawn',
          playerIndex: 0,
          playerPseudo: 'Alice',
          card: { id: createCardId('action-freeze-0'), kind: 'action', action: 'freeze' },
        },
      },
    })

    expect(wrapper.text()).toContain('Alice pioche la carte Stop')
  })
})
