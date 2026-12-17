import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import StatusBadge from '@/presentation/components/StatusBadge.vue'
import type { PlayerStatus } from '@/domain/value-objects/PlayerStatus'

describe('StatusBadge', () => {
  it.each<[PlayerStatus, string]>([
    ['active', 'À jouer'],
    ['stayed', 'Stop'],
    ['frozen', 'Arrêté'],
    ['busted', 'Éliminé'],
    ['flip7', 'Flip 7'],
  ])('labels the %s status "%s"', (status, label) => {
    expect(mount(StatusBadge, { props: { status } }).text()).toBe(label)
  })
})
