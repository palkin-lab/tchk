import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'
export default defineConfig({
  plugins: [tailwindcss()],
  build: { license: { fileName: 'third-party.md' } },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  define: {
    VERSION: JSON.stringify(
      process.env.BUILD || process.env.npm_package_version || 'dev',
    ),
  },
})
