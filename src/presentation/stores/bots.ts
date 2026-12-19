/**
 * The seats played by robots in the game on this phone, saved next to the
 * game so a reload goes on with the same robots. The game itself does not
 * know who is a robot: only the screen does, to play their turns.
 */
export const BOTS_STORAGE_KEY = 'flip7:bots-v1'

/** Read the robot seats. `[]` on miss or corruption (a game without robots). */
export function loadBotSeats(storage: Storage = window.localStorage): number[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(BOTS_STORAGE_KEY) ?? '[]')
    return Array.isArray(parsed) && parsed.every((seat) => Number.isInteger(seat) && seat >= 0)
      ? (parsed as number[])
      : []
  } catch {
    return []
  }
}

export function saveBotSeats(
  seats: readonly number[],
  storage: Storage = window.localStorage,
): void {
  if (seats.length === 0) storage.removeItem(BOTS_STORAGE_KEY)
  else storage.setItem(BOTS_STORAGE_KEY, JSON.stringify(seats))
}

export function clearBotSeats(storage: Storage = window.localStorage): void {
  storage.removeItem(BOTS_STORAGE_KEY)
}

/**
 * Robot names: short, easy to tell apart, none of them a person's. One more
 * than the most robots at a table, so a human named like one still leaves
 * enough.
 */
export const BOT_NAMES: readonly string[] = [
  'Bip',
  'Pixel',
  'Turbo',
  'Volt',
  'Nano',
  'Gizmo',
  'Rivet',
  'Diode',
  'Cobalt',
  'Écho',
  'Flux',
  'Kilo',
  'Méga',
  'Giga',
  'Byte',
  'Zinc',
  'Quartz',
  'Laser',
]

/** Names for `count` robots, skipping the human's pseudo (compared as the game does). */
export function botNames(count: number, humanPseudo: string): string[] {
  const taken = humanPseudo.trim().toLocaleLowerCase()
  return BOT_NAMES.filter((name) => name.toLocaleLowerCase() !== taken).slice(0, count)
}
