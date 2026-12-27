import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import './styles/main.css'
if (import.meta.env.VITE_WEB) {
  const { installWebApi } = await import('./web/webApi')
  installWebApi()
}

const app = createApp(App)
app.use(createPinia())
app.mount('#app')
