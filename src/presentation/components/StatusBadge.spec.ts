import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import StatusBadge from '@/presentation/components/StatusBadge.vue'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'

describe('StatusBadge', () => {
  it.each<[PlayerStatus, string]>([
    ['stayed', 'Stop'],
    ['frozen', 'Arrêté'],
    ['busted', 'Éliminé'],
    ['flip7', 'Flip 7'],
  ])('labels the %s status "%s"', (status, label) => {
    expect(mount(StatusBadge, { props: { status } }).text()).toBe(label)
  })

  it('shows no badge for a player still in the round whose turn it is not', () => {
    const wrapper = mount(StatusBadge, { props: { status: 'active' } })

    expect(wrapper.find('span').exists()).toBe(false)
  })

  it('marks the player whose turn it is', () => {
    const wrapper = mount(StatusBadge, { props: { status: 'active', isTurn: true } })

    expect(wrapper.text()).toBe('À son tour')
  })

  it('keeps the status of a player out of the round, even on their seat', () => {
    // During a Trois à la suite the target keeps the ring, but once
    // eliminated their badge must say so.
    const wrapper = mount(StatusBadge, { props: { status: 'busted', isTurn: true } })

    expect(wrapper.text()).toBe('Éliminé')
  })
})
