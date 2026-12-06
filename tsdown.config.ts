/**
 * Build of the standalone plugin: a Host half Node imports, and a browser half
 * the shell's module loader evaluates.
 *
 * The browser bundle is a loader closure, not an ES module: the module table
 * hands the factory a synchronous `require` for the baseline the shell already
 * carries (React, Cordis, the shared client libraries), and everything else is
 * inlined. The identity in the envelope is the package name, which is also the
 * Loader row that owns the browser half.
 */
import { readFileSync } from 'node:fs'
import { defineConfig } from 'tsdown'

const manifest = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

/** Baseline modules the shell supplies; every other import is inlined into the bundle. */
const BASELINE = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
]

/** The Host half: the plugin body Node imports for this Loader row. */
const HOST = {
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  outDir: 'lib',
  clean: false,
  dts: false,
  external: [
    '@deepseek-ai/cordis',
    '@deepseek-ai/schemastery',
    '@deepseek-ai/dsh-llm',
  ],
  outputOptions: { entryFileNames: 'index.js' },
}

/** The browser half: one loader closure carrying the whole page. */
const CLIENT = {
  entry: { client: 'src/client/index.ts' },
  format: ['cjs'],
  platform: 'browser',
  target: 'es2024',
  outDir: 'lib',
  clean: false,
  dts: false,
  external: BASELINE,
  outputOptions: {
    entryFileNames: 'client.js',
    banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(manifest.name)}, factory: (require) => { var module = { exports: {} }; var exports = module.exports;`,
    footer: 'return module.exports } });',
  },
}

export default defineConfig([HOST, CLIENT])
