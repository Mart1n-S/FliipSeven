import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import HistoryPanel from '@/presentation/components/HistoryPanel.vue'

describe('HistoryPanel', () => {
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
