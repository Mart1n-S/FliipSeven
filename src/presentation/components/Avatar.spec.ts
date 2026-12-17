import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import Avatar from '@/presentation/components/Avatar.vue'

describe('Avatar', () => {
  it('shows the first letter of the pseudo, upper-cased', () => {
    expect(mount(Avatar, { props: { pseudo: '  élodie' } }).text()).toBe('É')
  })

  it('keeps a seat number whole while the pseudo is still empty', () => {
    expect(mount(Avatar, { props: { pseudo: '12' } }).text()).toBe('12')
  })

  it('gives each seat its color, cycling every 8 players', () => {
    expect(mount(Avatar, { props: { pseudo: 'A', seat: 2 } }).classes()).toContain('seat-2')
    expect(mount(Avatar, { props: { pseudo: 'A', seat: 10 } }).classes()).toContain('seat-2')
    expect(mount(Avatar, { props: { pseudo: 'A' } }).classes()).toContain('seat-none')
  })

  it('carries the dealer token only for the dealer', () => {
    expect(
      mount(Avatar, { props: { pseudo: 'Mo', dealer: true } })
        .find('[data-testid="dealer-token"]')
        .exists(),
    ).toBe(true)
    expect(
      mount(Avatar, { props: { pseudo: 'Mo' } })
        .find('[data-testid="dealer-token"]')
        .exists(),
    ).toBe(false)
  })
})
