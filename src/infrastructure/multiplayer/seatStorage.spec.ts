import { beforeEach, describe, expect, it } from 'vitest'
import { browserMultiplayerStorage, PSEUDO_STORAGE_KEY, SEAT_STORAGE_KEY } from './seatStorage'

const seat = { roomId: 'room-1', memberId: 'member-1', token: 'abcdefghijklmnopqrstuv' }
const otherSeat = { roomId: 'room-2', memberId: 'member-2', token: 'vutsrqponmlkjihgfedcba' }

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

describe('multiplayer storage', () => {
  it('saves the seat in the tab and on the phone, and reads it back', () => {
    const storage = browserMultiplayerStorage()
    storage.saveSeat(seat)

    expect(storage.loadSeat()).toEqual(seat)
    expect(JSON.parse(sessionStorage.getItem(SEAT_STORAGE_KEY) ?? '')).toEqual(seat)
    expect(JSON.parse(localStorage.getItem(SEAT_STORAGE_KEY) ?? '')).toEqual(seat)
  })

  it("prefers this tab's seat, and falls back to the phone's in a new tab", () => {
    sessionStorage.setItem(SEAT_STORAGE_KEY, JSON.stringify(seat))
    localStorage.setItem(SEAT_STORAGE_KEY, JSON.stringify(otherSeat))
    expect(browserMultiplayerStorage().loadSeat()).toEqual(seat)

    sessionStorage.clear()
    expect(browserMultiplayerStorage().loadSeat()).toEqual(otherSeat)
  })

  it('ignores a damaged or tampered seat', () => {
    const storage = browserMultiplayerStorage()
    for (const raw of [
      '{not json',
      'null',
      '"seat"',
      JSON.stringify({ roomId: 1, memberId: 'm', token: 't' }),
      JSON.stringify({ ...seat, token: '' }),
      JSON.stringify({ ...seat, token: 'x'.repeat(65) }),
    ]) {
      localStorage.setItem(SEAT_STORAGE_KEY, raw)
      expect(storage.loadSeat()).toBeNull()
    }
  })

  it('keeps the room as last seen, for the way back from the home screen', () => {
    const storage = browserMultiplayerStorage()
    expect(storage.loadSavedRoom()).toBeNull()

    storage.saveSeat(seat, { code: 'ABC234', phase: 'lobby' })
    expect(storage.loadSavedRoom()).toEqual({ code: 'ABC234', phase: 'lobby' })
    // The server is only ever sent the three fields it expects.
    expect(storage.loadSeat()).toStrictEqual(seat)

    storage.saveSeat(seat, { code: 'XYZ789', phase: 'playing' })
    expect(storage.loadSavedRoom()).toEqual({ code: 'XYZ789', phase: 'playing' })
  })

  it('still finds a seat saved without its room, or with a damaged one', () => {
    localStorage.setItem(SEAT_STORAGE_KEY, JSON.stringify(seat))
    expect(browserMultiplayerStorage().loadSavedRoom()).toEqual({ code: null, phase: null })

    localStorage.setItem(SEAT_STORAGE_KEY, JSON.stringify({ ...seat, code: '<b>', phase: 'won' }))
    expect(browserMultiplayerStorage().loadSavedRoom()).toEqual({ code: null, phase: null })
    expect(browserMultiplayerStorage().loadSeat()).toStrictEqual(seat)
  })

  it('forgets its own seat but not one another tab has taken since', () => {
    const storage = browserMultiplayerStorage()
    storage.saveSeat(seat)
    localStorage.setItem(SEAT_STORAGE_KEY, JSON.stringify(otherSeat))

    storage.forgetSeat(seat)

    expect(sessionStorage.getItem(SEAT_STORAGE_KEY)).toBeNull()
    expect(JSON.parse(localStorage.getItem(SEAT_STORAGE_KEY) ?? '')).toEqual(otherSeat)
  })

  it('remembers the last pseudo, cut to 20 characters', () => {
    const storage = browserMultiplayerStorage()
    expect(storage.loadPseudo()).toBe('')
    storage.savePseudo('Léa')
    expect(storage.loadPseudo()).toBe('Léa')
    localStorage.setItem(PSEUDO_STORAGE_KEY, 'é'.repeat(30))
    expect(storage.loadPseudo()).toBe('é'.repeat(20))
  })

  it('keeps working when the browser refuses storage', () => {
    const refuse = (): Storage => {
      throw new DOMException('denied', 'SecurityError')
    }
    const storage = browserMultiplayerStorage(refuse, refuse)

    expect(() => storage.saveSeat(seat)).not.toThrow()
    expect(storage.loadSeat()).toBeNull()
    expect(() => storage.forgetSeat(seat)).not.toThrow()
    expect(storage.loadPseudo()).toBe('')
  })
})
