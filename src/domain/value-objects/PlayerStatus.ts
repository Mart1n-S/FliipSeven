/**
 * Status of a player within a single round.
 * - `active`   : still in the round, can draw ("Encore") or stop ("Stop")
 * - `stayed`   : voluntarily stopped ("Stop"), keeps the points on the row
 * - `busted`   : received a number already owned without Second Chance
 *                ("saute"), scores 0
 * - `frozen`   : hit by a **Stop** action card (internal name `freeze`).
 *                Leaves the round immediately but, per the official rules,
 *                still adds the points on the row at the end of the round
 * - `flip7`    : reached 7 unique number cards, ends the round and gets +15
 *
 * `frozen` and `stayed` score exactly the same way: they only differ in
 * how the player left the round (forced by a card vs. by choice).
 */
export type PlayerStatus = 'active' | 'stayed' | 'busted' | 'frozen' | 'flip7'

export function canDraw(status: PlayerStatus): boolean {
  return status === 'active'
}
