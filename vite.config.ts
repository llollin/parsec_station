/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'path'

// https://vitejs.dev/config/
export default defineConfig(async () => ({
  plugins: [vue()],
  // vue-i18n feature flags: Composition API only, no devtools in production
  define: {
    __VUE_I18N_FULL_INSTALL__: true,
    __VUE_I18N_LEGACY_API__: false,
    __INTLIFY_PROD_DEVTOOLS__: false,
  },
  resolve: {
    alias: { '@': resolve(__dirname, 'src') },
  },
  test: {
    // UI strings in tests are English regardless of the machine's language
    setupFiles: ['src/test-setup.ts'],
  },
  // Vite options for Tauri development
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      // watch inside the Tauri project src-tauri as well
      ignored: ['**/src-tauri/**'],
    },
  },
}))
