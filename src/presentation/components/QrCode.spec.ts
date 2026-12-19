import { mount } from '@vue/test-utils'
import { encode } from 'uqr'
import { describe, expect, it } from 'vitest'
import QrCode from './QrCode.vue'

const LINK = 'https://flip7.example.org/#/multi?code=ABC234'

/** The squares the path draws, as `x,y`. */
function squares(d: string): string[] {
  return [...d.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map(([, x, y]) => `${x},${y}`)
}

describe('QrCode', () => {
  it('draws every dark square of the code, black on white, in a square picture', () => {
    const wrapper = mount(QrCode, { props: { text: LINK, label: 'Rejoindre' } })
    const { data, size } = encode(LINK, { border: 4, ecc: 'M' })
    const dark = data.flatMap((row, y) => row.flatMap((on, x) => (on ? [`${x},${y}`] : [])))

    const svg = wrapper.get('svg')
    expect(svg.attributes('viewBox')).toBe(`0 0 ${size} ${size}`)
    expect(svg.attributes('role')).toBe('img')
    expect(svg.attributes('aria-label')).toBe('Rejoindre')
    expect(wrapper.get('rect').attributes('fill')).toBe('#ffffff')
    expect(wrapper.get('path').attributes('fill')).toBe('#000000')
    expect(squares(wrapper.get('path').attributes('d') ?? '')).toEqual(dark)
  })

  it('leaves the 4-square margin that cameras need, blank', () => {
    const wrapper = mount(QrCode, { props: { text: LINK, label: 'Rejoindre' } })
    const size = Number(wrapper.get('svg').attributes('viewBox')?.split(' ')[2])
    const drawn = squares(wrapper.get('path').attributes('d') ?? '').map((s) =>
      s.split(',').map(Number),
    )

    expect(drawn.length).toBeGreaterThan(0)
    for (const [x = 0, y = 0] of drawn) {
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(4)
      expect(Math.max(x, y)).toBeLessThan(size - 4)
    }
  })
})
