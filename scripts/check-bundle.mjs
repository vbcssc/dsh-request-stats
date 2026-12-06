/**
 * Smoke-check the built browser half without a browser: run the loader closure
 * against a stub module table and assert what the shell will receive.
 */
import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

let handed = null
const sandbox = {
  window: {
    __ModuleLoader__: {
      load(entry) { handed = entry },
    },
  },
  Symbol,
}

runInContext(source, createContext(sandbox))

if (handed === null) throw new Error('client.js never called window.__ModuleLoader__.load')
if (handed.id !== manifest.name) {
  throw new Error(`client.js declares id ${handed.id}, package is ${manifest.name}`)
}

/** Every baseline specifier the closure asks for, so a missing one fails here. */
const requested = []
const exports = handed.factory((specifier) => {
  requested.push(specifier)
  return {}
})

if (typeof exports.apply !== 'function') throw new Error('client.js exports no apply function')
if (!Array.isArray(exports.inject)) throw new Error('client.js exports no inject list')

console.log(JSON.stringify({ id: handed.id, inject: exports.inject, requires: requested }, null, 2))
