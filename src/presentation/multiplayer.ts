import type { RouteRecordRaw } from 'vue-router'
import { browserMultiplayerStorage, type SavedRoom } from '@/infrastructure/multiplayer/seatStorage'

/*
 * What the rest of the app knows of multiplayer: whether it is there, its
 * screens, and the room this phone has a seat in.
 *
 * Only the build that ships multiplayer (`--mode multi`, see `.env.multi`)
 * uses this module: the solo build swaps it for `multiplayer.solo.ts` (see
 * `vite.config.ts`), so the multiplayer screens and the Socket.IO client
 * are not even part of its bundle.
 */

export const multiplayerEnabled = true

export const multiplayerRoutes: RouteRecordRaw[] = [
  {
    path: '/multi',
    name: 'multi',
    component: () => import('@/presentation/views/MultiplayerView.vue'),
  },
  {
    path: '/multi/salle',
    name: 'lobby',
    component: () => import('@/presentation/views/LobbyView.vue'),
  },
]

/**
 * The room this phone has a seat in, as last seen, read from the phone
 * without asking the server (the home screen opens no connection).
 * `null`: no seat to come back to.
 */
export function savedRoom(): SavedRoom | null {
  return browserMultiplayerStorage().loadSavedRoom()
}

/**
 * Give the saved seat up for good, from the home screen. Resolves to a
 * sentence for the player when it could not be done, else to `null`.
 * The room store is loaded only then, with the Socket.IO client.
 */
export async function quitSavedRoom(): Promise<string | null> {
  const [{ useRoomStore }, { errorMessage }] = await Promise.all([
    import('@/presentation/stores/roomStore'),
    import('@/presentation/stores/roomMessages'),
  ])
  const reply = await useRoomStore().quit()
  return reply.ok ? null : errorMessage(reply.error)
}
