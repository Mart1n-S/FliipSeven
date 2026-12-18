import { Decoder, Encoder, protocol } from 'socket.io-parser'

/**
 * Deepest nesting of arrays and objects accepted in a message. Ours nest
 * two deep (`["room:kick",{"memberId":"…","changeCode":true}]`): four
 * leaves room, and refuses the deeply nested input that JSON parser flaws
 * feed on.
 */
export const MAX_MESSAGE_DEPTH = 4

/** Binary event or binary acknowledgement: this game never sends any. */
const BINARY_PACKET = /^[56]/

/**
 * Whether a JSON text nests arrays and objects deeper than `limit`, read
 * character by character, without parsing it. Brackets inside strings do
 * not count. The depth never drops below zero, so stray closing brackets
 * cannot hide deeper nesting further on.
 */
export function nestsDeeperThan(text: string, limit: number): boolean {
  let depth = 0
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (inString) {
      if (char === '\\') i++
      else if (char === '"') inString = false
    } else if (char === '"') {
      inString = true
    } else if (char === '[' || char === '{') {
      depth++
      if (depth > limit) return true
    } else if (char === ']' || char === '}') {
      depth = Math.max(0, depth - 1)
    }
  }
  return false
}

/**
 * Socket.IO's packet decoder, guarded. Before any `JSON.parse`:
 *  - binary messages are refused (this game never sends any);
 *  - the text about to be parsed must not nest deeper than
 *    {@link MAX_MESSAGE_DEPTH}.
 * A refused message closes that connection only; the server goes on.
 * Size is capped even earlier, by `maxHttpBufferSize`.
 *
 * Defence in depth: it does not replace an up-to-date Node.js (in
 * December 2026, CVE-2026-143945 let malformed, deeply nested JSON corrupt
 * memory in `JSON.parse` on Node 26), it narrows what reaches the parser.
 */
class GuardedDecoder extends Decoder {
  override add(packet: unknown): void {
    if (typeof packet !== 'string' || BINARY_PACKET.test(packet)) {
      throw new Error('Binary messages are not accepted.')
    }
    super.add(packet)
  }

  /**
   * Receives exactly the text given to `JSON.parse`. Throwing (rather than
   * returning "unparsable") leaves no packet type for which the refusal
   * could pass as valid: Socket.IO catches it and closes the connection.
   */
  protected override tryParse(text: string): unknown {
    if (nestsDeeperThan(text, MAX_MESSAGE_DEPTH)) throw new Error('Message nested too deeply.')
    return super.tryParse(text)
  }
}

/** Pass as Socket.IO's `parser` option. Same wire format: phones keep the standard parser. */
export const guardedParser = { protocol, Encoder, Decoder: GuardedDecoder }
