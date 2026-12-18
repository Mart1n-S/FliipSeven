import type { RouteRecordRaw } from 'vue-router'

/**
 * The multiplayer screens.
 *
 * Only the build that ships multiplayer (`--mode multi`, see `.env.multi`)
 * uses this module: the solo build swaps it for `multiplayerRoutes.solo.ts`
 * (see `vite.config.ts`), so these screens and the Socket.IO client are not
 * even part of its bundle.
 */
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
