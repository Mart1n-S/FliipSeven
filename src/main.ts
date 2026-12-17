import { createApp } from 'vue'
import { createPinia } from 'pinia'
import piniaPluginPersistedstate from 'pinia-plugin-persistedstate'

// Geist (Vercel) - geometric sans-serif used by the redesigned UI.
// Only the weights actually used are loaded to keep the bundle slim.
import '@fontsource/geist/400.css'
import '@fontsource/geist/500.css'
import '@fontsource/geist/600.css'
import '@fontsource/geist/700.css'
// Big Shoulders Display - condensed display face for scores, titles and
// the action-card animations.
import '@fontsource/big-shoulders-display/800'
import '@fontsource/big-shoulders-display/900'

import App from './App.vue'
import { router } from '@/presentation/router'

import '@/presentation/styles/main.css'

const app = createApp(App)
const pinia = createPinia()

pinia.use(piniaPluginPersistedstate)

app.use(pinia)
app.use(router)

app.mount('#app')
