/**
 * The filter selection survives what React state does not.
 *
 * The page is remounted when its view is rebuilt; the selection is what tells
 * the reader he is still looking at the same model, so storing it has to survive
 * a stale build's values, malformed storage, and storage that is not there.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_PAGE_SIZE, DEFAULT_VIEW, PAGE_SIZES, parseRequestStatsView, readRequestStatsView, writeRequestStatsView,
} from '../src/client/viewState.ts'

/** In-memory stand-in for the browser store. */
function fakeStorage(initial: Record<string, string> = {}): { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void } {
  const values = new Map(Object.entries(initial))
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
  }
}

afterEach(() => { vi.unstubAllGlobals() })

describe('parseRequestStatsView', () => {
  it('returns the defaults when nothing was stored', () => {
    expect(parseRequestStatsView(null)).toEqual(DEFAULT_VIEW)
  })

  it('returns the defaults for malformed JSON', () => {
    expect(parseRequestStatsView('{oops')).toEqual(DEFAULT_VIEW)
  })

  it('returns the defaults for a value that is not an object', () => {
    expect(parseRequestStatsView('42')).toEqual(DEFAULT_VIEW)
    expect(parseRequestStatsView('null')).toEqual(DEFAULT_VIEW)
  })

  it('restores a complete selection', () => {
    const raw = JSON.stringify({ version: 1, range: 'yesterday', provider: 'hcnsec', model: 'glm-5.3', pageSize: 50 })

    expect(parseRequestStatsView(raw)).toEqual({
      range: 'yesterday', provider: 'hcnsec', model: 'glm-5.3', pageSize: 50, customFrom: '', customTo: '',
    })
  })

  it('restores custom range bounds', () => {
    const raw = JSON.stringify({
      version: 1,
      range: 'custom',
      provider: 'commandcode',
      model: 'deepseek-v4.1-flash',
      pageSize: 20,
      customFrom: '2026-12-22T15:00',
      customTo: '2026-12-22T18:30',
    })

    expect(parseRequestStatsView(raw)).toEqual({
      range: 'custom', provider: 'commandcode', model: 'deepseek-v4.1-flash', pageSize: 20,
      customFrom: '2026-12-22T15:00', customTo: '2026-12-22T18:30',
    })
  })

  it('drops a custom bound that is not a real local instant without dropping the range', () => {
    const raw = JSON.stringify({
      version: 1,
      range: 'custom',
      provider: '',
      model: '',
      pageSize: 20,
      customFrom: '2026-02-30T10:00',
      customTo: 5,
    })

    expect(parseRequestStatsView(raw)).toEqual({
      range: 'custom', provider: '', model: '', pageSize: 20, customFrom: '', customTo: '',
    })
  })

  it('falls back on an unknown range without dropping the other fields', () => {
    const raw = JSON.stringify({ version: 1, range: 'quarter', provider: 'hcnsec', model: 'glm-5.3', pageSize: 10 })

    expect(parseRequestStatsView(raw)).toEqual({
      range: DEFAULT_VIEW.range, provider: 'hcnsec', model: 'glm-5.3', pageSize: 10, customFrom: '', customTo: '',
    })
  })

  it('falls back on a page size the control does not offer', () => {
    const raw = JSON.stringify({ version: 1, range: 'today', provider: '', model: '', pageSize: 33 })

    expect(parseRequestStatsView(raw).pageSize).toBe(DEFAULT_PAGE_SIZE)
    expect(PAGE_SIZES).toContain(parseRequestStatsView(raw).pageSize)
  })

  it('falls back on a non-string provider or model', () => {
    const raw = JSON.stringify({ version: 1, range: 'all', provider: 5, model: null, pageSize: 20 })

    expect(parseRequestStatsView(raw)).toEqual({
      range: 'all', provider: '', model: '', pageSize: 20, customFrom: '', customTo: '',
    })
  })

  it('drops a range stored by an older version instead of keeping the old default', () => {
    const raw = JSON.stringify({ range: 'all', provider: 'hcnsec', model: 'glm-5.3', pageSize: 50 })

    expect(parseRequestStatsView(raw)).toEqual({
      range: DEFAULT_VIEW.range, provider: 'hcnsec', model: 'glm-5.3', pageSize: 50, customFrom: '', customTo: '',
    })
  })
})

describe('storage round trip', () => {
  it('reads back what was written', () => {
    vi.stubGlobal('localStorage', fakeStorage())
    const view = {
      range: 'custom' as const,
      provider: 'commandcode',
      model: 'deepseek-v4.1-flash',
      pageSize: 10,
      customFrom: '2026-12-22T15:00',
      customTo: '2026-12-22T18:30',
    }

    writeRequestStatsView(view)

    expect(readRequestStatsView()).toEqual(view)
  })

  it('reads the defaults when nothing was written yet', () => {
    vi.stubGlobal('localStorage', fakeStorage())

    expect(readRequestStatsView()).toEqual(DEFAULT_VIEW)
  })

  it('falls back to the defaults when storage is absent', () => {
    vi.stubGlobal('localStorage', undefined)

    expect(readRequestStatsView()).toEqual(DEFAULT_VIEW)
    expect(() => { writeRequestStatsView(DEFAULT_VIEW) }).not.toThrow()
  })

  it('falls back to the defaults when reading storage throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('denied') },
      setItem: () => { throw new Error('denied') },
    })

    expect(readRequestStatsView()).toEqual(DEFAULT_VIEW)
    expect(() => { writeRequestStatsView(DEFAULT_VIEW) }).not.toThrow()
  })
})
