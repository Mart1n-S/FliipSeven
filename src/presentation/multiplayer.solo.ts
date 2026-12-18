import type { RouteRecordRaw } from 'vue-router'
import type { SavedRoom } from '@/infrastructure/multiplayer/seatStorage'

/* Stands in for `multiplayer.ts` in the solo build: no multiplayer at all. */

export const multiplayerEnabled = false

export const multiplayerRoutes: RouteRecordRaw[] = []

export function savedRoom(): SavedRoom | null {
  return null
}

export async function quitSavedRoom(): Promise<string | null> {
  return null
}
