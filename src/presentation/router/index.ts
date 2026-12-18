import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import { multiplayerRoutes } from '@/presentation/router/multiplayerRoutes'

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
    path: '/game',
    name: 'game',
    component: () => import('@/presentation/views/GameView.vue'),
  },
  // Empty in the solo build (see multiplayerRoutes.ts).
  ...multiplayerRoutes,
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
})
