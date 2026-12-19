import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { GameState } from '@/domain/entities/GameState'
import { createGame } from '@/domain/rules/game'
import { createCardId } from '@/domain/value-objects/CardId'
import type { RoundEndSummary } from '@/presentation/stores/gameStore'
import GameEndView from '@/presentation/views/GameEndView.vue'
import RoundEndView from '@/presentation/views/RoundEndView.vue'

function withTotals(phase: GameState['phase'], totals: readonly number[]): GameState {
  const base = createGame(['Alice', 'Bob', 'Chloé', 'Dan'].slice(0, totals.length), [])
  return {
    ...base,
    phase,
    roundNumber: 4,
    players: base.players.map((p, i) => ({ ...p, totalScore: totals[i] ?? 0 })),
  }
}

const emptyHand = { numberCards: [], modifiers: [], secondChance: null }

describe('RoundEndView', () => {
  it('announces a tie-break round when the leaders are tied at 200 or more', () => {
    const wrapper = mount(RoundEndView, {
      props: {
        game: withTotals('between-rounds', [205, 205, 120]),
        roundScores: null,
        roundEnd: null,
      },
    })

    const notice = wrapper.get('[data-testid="tie-break-notice"]')
    expect(notice.text()).toContain('Égalité en tête à 205 pts')
    expect(notice.text()).toContain('Alice, Bob')
    expect(notice.text()).toContain('départage')
  })

  it('shows no tie-break notice in a regular round', () => {
    const wrapper = mount(RoundEndView, {
      props: { game: withTotals('between-rounds', [150, 150]), roundScores: null, roundEnd: null },
    })
    expect(wrapper.find('[data-testid="tie-break-notice"]').exists()).toBe(false)
  })

  it('credits the points of a player stopped by a Stop card', () => {
    const roundEnd: RoundEndSummary = {
      reason: { kind: 'frozen', pseudo: 'Bob' },
      players: [
        { pseudo: 'Alice', status: 'stayed', hand: emptyHand, delta: 0 },
        {
          pseudo: 'Bob',
          status: 'frozen',
          hand: {
            numberCards: [{ id: createCardId('number-10-0'), kind: 'number', value: 10 }],
            modifiers: [],
            secondChance: null,
          },
          delta: 10,
        },
      ],
    }
    const wrapper = mount(RoundEndView, {
      props: { game: withTotals('between-rounds', [0, 10]), roundScores: [0, 10], roundEnd },
    })

    expect(wrapper.text()).toContain('+10 cette manche')
    expect(wrapper.text()).toContain('Carte Stop')
    expect(wrapper.text()).toContain('garde ses points')
    expect(wrapper.text()).not.toMatch(/gelé/i)
  })
})

describe('GameEndView', () => {
  it('declares a single winner', () => {
    const wrapper = mount(GameEndView, { props: { game: withTotals('finished', [190, 215, 205]) } })

    expect(wrapper.get('h2').text()).toBe('Bob gagne')
    expect(wrapper.text()).not.toContain('ex æquo')
  })

  it('puts the top three on a podium (2nd, 1st, 3rd) and lists the others below', () => {
    const wrapper = mount(GameEndView, {
      props: { game: withTotals('finished', [190, 215, 205, 40]) },
    })

    const steps = wrapper.findAll('[data-testid="podium-step"]')
    expect(steps.map((step) => step.text())).toEqual([
      expect.stringMatching(/Chloé\s*205.*2e/s),
      expect.stringMatching(/Bob\s*215.*1er/s),
      expect.stringMatching(/Alice\s*190.*3e/s),
    ])
    expect(wrapper.text()).toContain('Dan')
  })

  it('shows a two-step podium for two players', () => {
    const wrapper = mount(GameEndView, { props: { game: withTotals('finished', [120, 204]) } })

    expect(wrapper.findAll('[data-testid="podium-step"]')).toHaveLength(2)
  })

  it('offers to replay with the same players or to go back home', async () => {
    const wrapper = mount(GameEndView, { props: { game: withTotals('finished', [190, 215]) } })

    await wrapper.get('button:first-of-type').trigger('click')
    const buttons = wrapper.findAll('button')
    await buttons.find((b) => b.text() === "Retour à l'accueil")!.trigger('click')

    expect(wrapper.emitted('replay')).toHaveLength(1)
    expect(wrapper.emitted('home')).toHaveLength(1)
  })
})
