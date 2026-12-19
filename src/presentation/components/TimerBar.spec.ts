import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import TimerBar from '@/presentation/components/TimerBar.vue'

function bar(leftMs: number, totalMs = 30_000) {
  return mount(TimerBar, { props: { leftMs, totalMs } })
}

describe('TimerBar', () => {
  it('empties with the time left, the seconds spelled out', () => {
    const wrapper = bar(15_000)

    expect(wrapper.get('[data-testid="turn-timer-fill"]').attributes('style')).toContain('50%')
    expect(wrapper.text()).toBe('15 s')
    expect(wrapper.attributes('aria-label')).toBe('Temps restant : 15 secondes')
  })

  it('turns red in the last 10 seconds', () => {
    expect(bar(10_001).attributes('data-hurry')).toBe('false')
    expect(bar(10_000).attributes('data-hurry')).toBe('true')
    expect(bar(10_000).get('[data-testid="turn-timer-fill"]').classes()).toContain(
      'bg-status-busted',
    )
  })

  it('stays full while the countdown waits for an animation', () => {
    const wrapper = bar(34_000)

    expect(wrapper.get('[data-testid="turn-timer-fill"]').attributes('style')).toContain('100%')
    expect(wrapper.text()).toBe('30 s')
  })

  it('rounds the seconds up, so 0 s means the time is out', () => {
    expect(bar(200).text()).toBe('1 s')
    expect(bar(0).text()).toBe('0 s')
  })
})
