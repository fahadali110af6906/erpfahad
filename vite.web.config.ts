import { resolve } from 'path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
// Static web build for shared hosting (fahad.afaideveloper.com) — demo data layer.
export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  base: './',
  plugins: [vue()],
  define: { 'import.meta.env.VITE_WEB': JSON.stringify('1') },
  build: { outDir: resolve(__dirname, 'web-dist'), emptyOutDir: true }
})
