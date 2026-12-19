import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import { multiplayerRoutes } from '@/presentation/multiplayer'

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'home',
    component: () => import('@/presentation/views/HomeView.vue'),
  },
  {
    path: '/setup',
    name: 'setup',
    component: () => import('@/presentation/views/SetupView.vue'),
  },
  {
    path: '/robots',
    name: 'bots',
    component: () => import('@/presentation/views/BotSetupView.vue'),
  },
  {
    path: '/game',
    name: 'game',
    component: () => import('@/presentation/views/GameView.vue'),
  },
  // Empty in the solo build (see presentation/multiplayer.ts).
  ...multiplayerRoutes,
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
})
