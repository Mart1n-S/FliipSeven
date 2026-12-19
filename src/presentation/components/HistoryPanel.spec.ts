import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { createCardId } from '@/domain/value-objects/CardId'
import HistoryPanel from '@/presentation/components/HistoryPanel.vue'

describe('HistoryPanel', () => {
  it('logs every timeout and what it cost, and who sits a round out', () => {
    const at = '2026-12-19T20:09:14.000Z'
    const stop = { id: createCardId('stop'), kind: 'action', action: 'freeze' } as const
    const chance = { id: createCardId('sc'), kind: 'action', action: 'second-chance' } as const
    const timeout = { kind: 'timeout', card: null, targetPseudo: null, timestamp: at } as const
    const wrapper = mount(HistoryPanel, {
      props: {
        entries: [
          { ...timeout, playerPseudo: 'Léa', outcome: 'drew' },
          { ...timeout, playerPseudo: 'Léa', outcome: 'stayed' },
          { ...timeout, playerPseudo: 'Tom', outcome: 'took', card: stop, targetPseudo: 'Tom' },
          { ...timeout, playerPseudo: 'Tom', outcome: 'gave', card: chance, targetPseudo: 'Zoé' },
          { kind: 'paused', playerPseudo: 'Léa', timestamp: at },
        ],
      },
    })

    expect(wrapper.text()).toContain('Temps écoulé : une carte est piochée pour Léa')
    expect(wrapper.text()).toContain("Temps écoulé : Léa s'arrête d'office")
    expect(wrapper.text()).toContain('Temps écoulé : la carte Stop revient à Tom')
    expect(wrapper.text()).toContain('Temps écoulé : la carte Seconde Chance de Tom va à Zoé')
    expect(wrapper.text()).toContain('Léa ne joue pas cette manche (toujours hors ligne)')
  })

  it('spells out a round-end sum: score before, points of the round, new total', () => {
    const wrapper = mount(HistoryPanel, {
      props: {
        entries: [
          {
            kind: 'round-end',
            roundNumber: 3,
            scores: [
              { pseudo: 'martin', delta: 17, total: 81 },
              { pseudo: 'toto', delta: 0, total: 12 },
            ],
            timestamp: '2026-12-17T20:09:14.000Z',
          },
        ],
      },
    })

    const cells = wrapper
      .find('[data-testid="round-end-scores"]')
      .findAll('span')
      .map((cell) => cell.text())
    expect(cells).toEqual([
      'Joueur',
      'Avant',
      'Manche',
      'Total',
      'martin',
      '64',
      '+17',
      '81',
      'toto',
      '12',
      '+0',
      '12',
    ])
  })
})
