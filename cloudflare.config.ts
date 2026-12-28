import { bindings, defineConfig, exports as resources } from 'cf/config'
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' }
export default defineConfig({
  worker: {
    name: 'kani-webrtc',
    compatibilityDate: '2026-06-01',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint,
    exports: { Room: resources.durableObject({ storage: 'sqlite' }) },
    assets: { notFoundHandling: 'single-page-application', runWorkerFirst: ['/api/*'] },
    env: {
      LIMIT: bindings.rateLimit({ namespace: '1001', simple: { limit: 60, period: 60 } }),
      // Optional TURN credentials. Enable the bindings before uploading secrets.
      // TURN_KEY_ID:bindings.text(''), TURN_TOKEN:bindings.secret(),
      // ICE_SERVERS:bindings.secret(),
      DB: bindings.d1({ name: 'kani-users' }),
      NOTES: bindings.r2({ name: 'kani-notes' }),
      ACCESS_ISSUER: bindings.text(''),
      ACCESS_AUD: bindings.text(''),
    },
  },
})
