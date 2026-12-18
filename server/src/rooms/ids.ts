import { randomBytes, randomInt } from 'node:crypto'
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@/infrastructure/multiplayer/protocol'

/**
 * Where rooms get their codes and members their identifiers. Injected in
 * the registry so tests can use predictable values.
 */
export interface IdSource {
  /** Code players type to join: short, readable, see {@link ROOM_CODE_ALPHABET}. */
  roomCode(): string
  roomId(): string
  memberId(): string
  /** Secret proof of a seat: 128 random bits. */
  token(): string
}

export const cryptoIds: IdSource = {
  roomCode() {
    let code = ''
    for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
      code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]
    }
    return code
  },
  roomId: () => randomBytes(9).toString('base64url'),
  memberId: () => randomBytes(9).toString('base64url'),
  token: () => randomBytes(16).toString('base64url'),
}
