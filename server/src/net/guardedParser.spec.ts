// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { guardedParser, MAX_MESSAGE_DEPTH, nestsDeeperThan } from './guardedParser'

afterEach(() => {
  vi.restoreAllMocks()
})

function nested(depth: number): string {
  return '['.repeat(depth) + ']'.repeat(depth)
}

describe('nestsDeeperThan', () => {
  it('measures how deep arrays and objects nest', () => {
    const kick = '["room:kick",{"memberId":"m-tom","changeCode":true}]'
    expect(nestsDeeperThan(kick, 2)).toBe(false)
    expect(nestsDeeperThan(kick, 1)).toBe(true)
    expect(nestsDeeperThan(nested(5), 4)).toBe(true)
  })

  it('ignores brackets inside strings, escaped quotes included', () => {
    expect(nestsDeeperThan('["[[[[[[", "{{{{{{"]', 1)).toBe(false)
    expect(nestsDeeperThan('["\\"[[[[[["]', 1)).toBe(false)
    // An escaped backslash ends the string: what follows counts again.
    expect(nestsDeeperThan(`["\\\\", ${nested(5)}]`, 4)).toBe(true)
  })

  it('cannot be fooled by stray closing brackets', () => {
    expect(nestsDeeperThan(']]]]]]]]' + nested(5), 4)).toBe(true)
  })
})

describe('guarded Socket.IO parser', () => {
  function decode(packet: unknown): unknown[] {
    const decoded: unknown[] = []
    const decoder = new guardedParser.Decoder()
    decoder.on('decoded', (p: unknown) => decoded.push(p))
    decoder.add(packet)
    return decoded
  }

  it('decodes the requests phones send', () => {
    expect(decode('21["room:create",{"pseudo":"[[[[[[[[["}]')).toEqual([
      { type: 2, nsp: '/', id: 1, data: ['room:create', { pseudo: '[[[[[[[[[' }] },
    ])
  })

  it('refuses nesting past the limit before JSON.parse ever sees it', () => {
    const parse = vi.spyOn(JSON, 'parse')
    expect(() => decode(`2${nested(MAX_MESSAGE_DEPTH + 1)}`)).toThrow('nested too deeply')
    expect(() => decode(`0{"a":{"b":{"c":{"d":{"e":1}}}}}`)).toThrow('nested too deeply')
    expect(parse).not.toHaveBeenCalled()
  })

  it('refuses binary messages', () => {
    expect(() => decode('51-["x",{"_placeholder":true,"num":0}]')).toThrow('Binary')
    expect(() => decode('61-[{"_placeholder":true,"num":0}]')).toThrow('Binary')
    expect(() => decode(Buffer.from('2["x"]'))).toThrow('Binary')
  })
})
