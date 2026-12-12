import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    envDir: resolve(__dirname),
    resolve: { alias: { '@': resolve(__dirname, 'src/renderer/src') } },
    plugins: [react()],
    // Los worklets de audio se cargan como archivo propio: la CSP no permite scripts data:.
    build: { assetsInlineLimit: (file: string) => (file.endsWith('.js') ? false : undefined) }
  }
})
