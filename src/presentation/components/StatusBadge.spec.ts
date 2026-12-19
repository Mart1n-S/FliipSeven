import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import StatusBadge from '@/presentation/components/StatusBadge.vue'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'

describe('StatusBadge', () => {
  it.each<[PlayerStatus, string]>([
    ['stayed', 'Points gardés'],
    ['frozen', 'Carte Stop'],
    ['busted', 'Doublon'],
    ['flip7', 'Flip 7'],
  ])('labels the %s status "%s"', (status, label) => {
    expect(mount(StatusBadge, { props: { status } }).text()).toBe(label)
  })

  it('never calls a voluntary stop a Stop: that is the card', () => {
    const wrapper = mount(StatusBadge, { props: { status: 'stayed' } })

    expect(wrapper.text()).not.toMatch(/stop/i)
    expect(wrapper.find('.ribbon').exists()).toBe(false)
  })

  it('draws a Stop card like the card: its ribbon and its padlock', () => {
    const wrapper = mount(StatusBadge, { props: { status: 'frozen' } })

    expect(wrapper.get('[data-testid="ribbon-stop"]').classes()).toContain('ribbon')
    expect(wrapper.find('svg').exists()).toBe(true)
  })

  it('names a doublon on a red ribbon', () => {
    const wrapper = mount(StatusBadge, { props: { status: 'busted' } })

    expect(wrapper.get('[data-testid="ribbon-doublon"]').classes()).toContain('ribbon-doublon')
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

    expect(wrapper.text()).toBe('Doublon')
  })
})
