import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { installDeskElements } from './components/desk-elements'
import { routeKey } from './services/access'
import App from './App.vue'
import { router } from './router'

const app = createApp(App).use(createPinia()).use(installDeskElements)
let platformReady = false
router.beforeResolve(async to => {
  if (platformReady || ['/login', '/office'].includes(routeKey(to.path))) return
  const { installPlatformElements } = await import('./components/platform-elements')
  if (!platformReady) {
    app.use(installPlatformElements)
    platformReady = true
  }
})
app.use(router).mount('#app')
