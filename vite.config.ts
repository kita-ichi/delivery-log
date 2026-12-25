/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages(サブパス配信)を想定した相対ベース。独自ドメイン等に変える場合は要調整
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: '稼働と車両の記録(試作)',
        short_name: '稼働と車両',
        description: '配達の売上と、燃費・消耗品を含めた車両費の記録',
        lang: 'ja',
        display: 'standalone',
        orientation: 'portrait',
        // デザインガイドのパネルネイビー(--c-panel)・画面背景色に合わせる
        theme_color: '#1F2B3A',
        background_color: '#F1F4F8',
        start_url: './',
        // アイコン原版は public/icon.svg。PNGは `npm run icons` で再生成(scripts/generate-icons.mjs)
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
