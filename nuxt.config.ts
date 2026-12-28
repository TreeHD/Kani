import tailwind from '@tailwindcss/vite'
export default defineNuxtConfig({
  ssr: false,
  compatibilityDate: '2026-06-01',
  devtools: { enabled: false },
  modules: ['@vite-pwa/nuxt'],
  css: ['~/style.css'],
  vite: { plugins: [tailwind()] },
  app: {
    head: {
      title: 'Kani · 跨裝置傳輸',
      htmlAttrs: { lang: 'zh-Hant' },
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', href: '/kani.svg' },
      ],
    },
  },
  pwa: {
    registerType: 'prompt',
    manifest: {
      lang: 'zh-Hant',
      name: 'Kani 跨裝置傳輸',
      short_name: 'Kani',
      theme_color: '#fffaf4',
      background_color: '#fffaf4',
      display: 'standalone',
      icons: [192, 512].map((n) => ({
        src: '/kani-' + n + '.png',
        sizes: n + 'x' + n,
        type: 'image/png',
      })),
    },
    generateSW: {
      globPatterns: ['**/*.{js,css,html,svg,png,json,webmanifest}'],
      navigateFallback: '/',
      navigateFallbackDenylist: [/^\/(api|cdn-cgi)\//],
    },
  },
})
