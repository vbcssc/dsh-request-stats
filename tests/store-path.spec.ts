/**
 * Each profile gets its own store document.
 *
 * Profiles share a dsh home and commonly run at the same time — a desktop build
 * and a web server both hold the recorder. Sharing one document means whichever
 * flushes last discards the other's requests, so the separation is what keeps a
 * profile's history its own.
 */

import { describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { storePath } from '../src/index.ts'

/** A context exposing one profile name, or none. */
function contextWith(name: string | undefined): Context {
  return {
    get: (key: string) => (key === 'profileContext' && name !== undefined ? { name } : undefined),
  } as unknown as Context
}

describe('store path', () => {
  it('places the document under the profile name', () => {
    expect(storePath(contextWith('desktop'))).toMatch(/request-stats[\\/]desktop[\\/]requests\.json$/u)
  })

  it('gives two profiles different documents', () => {
    expect(storePath(contextWith('desktop'))).not.toBe(storePath(contextWith('web')))
  })

  it('uses a separate directory when no profile launched this process', () => {
    // Never the shared root: that would reintroduce the collision this path exists
    // to prevent.
    expect(storePath(contextWith(undefined))).toMatch(/request-stats[\\/]unprofiled[\\/]requests\.json$/u)
  })

  it('keeps a name from escaping the store directory', () => {
    const escaped = storePath(contextWith('../../etc'))

    expect(escaped).toMatch(/request-stats[\\/]_+_+_+etc[\\/]requests\.json$/u)
    expect(escaped).not.toContain('..')
  })

  it('keeps an all-separator name inside the store directory', () => {
    expect(storePath(contextWith('///'))).toMatch(/request-stats[\\/_]+[\\/]requests\.json$/u)
  })

  it('falls back to the unprofiled directory for an empty name', () => {
    expect(storePath(contextWith(''))).toMatch(/request-stats[\\/]unprofiled[\\/]requests\.json$/u)
  })
})
