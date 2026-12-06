/**
 * Test setup for the plugin on its own.
 *
 * The tests cover the Host half and the pure browser helpers, so React never has
 * to resolve: nothing under `tests/` imports a component. The aliases below keep
 * a later component test possible without pulling the shell's own build in.
 */
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      'react/jsx-dev-runtime': fileURLToPath(new URL('./node_modules/react/jsx-dev-runtime.js', import.meta.url)),
      'react/jsx-runtime': fileURLToPath(new URL('./node_modules/react/jsx-runtime.js', import.meta.url)),
      react: fileURLToPath(new URL('./node_modules/react/index.js', import.meta.url)),
    },
  },
  test: {
    include: ['tests/**/*.spec.ts'],
    environment: 'node',
  },
})
