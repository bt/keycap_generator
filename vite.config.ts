import path from 'path'
import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { faIconsPlugin } from './vite-plugin-fa-icons'

// https://vite.dev/config/
export default defineConfig({
  // Keep local/dev and GitHub Pages paths identical.
  base: '/keycap_generator/',
  plugins: [svelte(), tailwindcss(), faIconsPlugin()],
  worker: {
    format: 'es',
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
