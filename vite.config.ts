import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
export default defineConfig({
  plugins: [cloudflare()],
  publicDir: '.output/public',
  build: { rollupOptions: { input: 'empty.js' } },
})
