/**
 * Filtering a listing by provider and model.
 *
 * The filter runs on the Host rather than the page: totals, the pager count, and
 * the offered routes all have to describe the narrowed set, and a browser filter
 * could only ever see the page it had already fetched.
 */
import { describe, expect, it } from 'vitest'
import { listingOf } from '../src/index.ts'
import type { RequestRecord, RequestStatsQuery } from '../src/types.ts'

/** Minimal record for a route; the store only reads these fields here. */
function record(id: string, provider: string, model: string, time: number): RequestRecord {
  return {
    id,
    time,
    provider,
    model,
    outcome: 'ok',
    tokens: { cacheRead: 0, cacheWrite: 0, input: 100, output: 10 },
    firstTokenMs: null,
    totalMs: 1_000,
    outputTps: 10,
  }
}

/** Store double exposing exactly what `listingOf` reads. */
function storeOf(records: RequestRecord[]): Parameters<typeof listingOf>[0] {
  return {
    list: () => [...records].sort((left, right) => right.time - left.time),
    priceTable: {},
    stored: records.length,
  } as unknown as Parameters<typeof listingOf>[0]
}

const history = [
  record('a', 'commandcode', 'deepseek-v4.1-flash', 4),
  record('b', 'commandcode', 'deepseek-v4.1-flash', 3),
  record('c', 'deepseek', 'deepseek-chat', 2),
  record('d', 'commandcode', 'deepseek-reasoner', 1),
]

describe('listingOf filtering', () => {
  it('returns everything when no filter is set', () => {
    const listing = listingOf(storeOf(history), {}, 50)
    expect(listing.rows).toHaveLength(4)
    expect(listing.stored).toBe(4)
    expect(listing.totals.requests).toBe(4)
  })

  it('narrows rows, totals, and the pager count to one provider', () => {
    const listing = listingOf(storeOf(history), { provider: 'commandcode' }, 50)
    expect(listing.rows.map(row => row.id)).toEqual(['a', 'b', 'd'])
    // The pager follows the filter; leaving it at 4 would offer a page of nothing.
    expect(listing.stored).toBe(3)
    expect(listing.totals.requests).toBe(3)
    expect(listing.totals.tokens.input).toBe(300)
  })

  it('narrows to one model', () => {
    const listing = listingOf(storeOf(history), { model: 'deepseek-chat' }, 50)
    expect(listing.rows.map(row => row.id)).toEqual(['c'])
    expect(listing.stored).toBe(1)
  })

  it('intersects provider and model', () => {
    const listing = listingOf(storeOf(history), { provider: 'commandcode', model: 'deepseek-reasoner' }, 50)
    expect(listing.rows.map(row => row.id)).toEqual(['d'])
  })

  it('reports an empty set rather than ignoring an unmatched filter', () => {
    const listing = listingOf(storeOf(history), { provider: 'nowhere' }, 50)
    expect(listing.rows).toEqual([])
    expect(listing.stored).toBe(0)
    expect(listing.totals.requests).toBe(0)
  })

  it('paginates within the filtered set', () => {
    const listing = listingOf(storeOf(history), { provider: 'commandcode', limit: 2, offset: 2 } satisfies RequestStatsQuery, 50)
    expect(listing.rows.map(row => row.id)).toEqual(['d'])
    expect(listing.stored).toBe(3)
  })

  it('offers every route in the history, not only the filtered ones', () => {
    // The provider control is built from this list, so it must still name the
    // providers the current filter excludes.
    const listing = listingOf(storeOf(history), { provider: 'deepseek' }, 50)
    expect([...new Set(listing.routes.map(route => route.provider))].sort())
      .toEqual(['commandcode', 'deepseek'])
    expect(listing.rows.map(row => row.id)).toEqual(['c'])
  })

  it('counts each route once and leads with the busiest', () => {
    const listing = listingOf(storeOf(history), {}, 50)
    expect(listing.routes[0]).toEqual({ provider: 'commandcode', model: 'deepseek-v4.1-flash', count: 2 })
    expect(listing.routes).toHaveLength(3)
  })
  it('keeps only requests dispatched at or after the given instant', () => {
    const listing = listingOf(storeOf(history), { since: 3 }, 50)
    expect(listing.rows.map(row => row.id)).toEqual(['a', 'b'])
    expect(listing.stored).toBe(2)
  })

  it('counts the totals over the time range, not the whole history', () => {
    const listing = listingOf(storeOf(history), { since: 3 }, 50)
    expect(listing.totals.requests).toBe(2)
    expect(listing.totals.tokens.input).toBe(200)
  })

  it('keeps a request sitting exactly on the lower bound', () => {
    const listing = listingOf(storeOf(history), { since: 4 }, 50)
    expect(listing.rows.map(row => row.id)).toEqual(['a'])
  })

  it('combines the time range with a provider filter', () => {
    const listing = listingOf(storeOf(history), { since: 2, provider: 'commandcode' }, 50)
    expect(listing.rows.map(row => row.id)).toEqual(['a', 'b'])
  })
  it('echoes the lower bound it applied, so a stale Host is detectable', () => {
    const listing = listingOf(storeOf(history), { since: 3 }, 50)
    expect(listing.appliedSince).toBe(3)
  })

  it('echoes no bound when none was asked for', () => {
    const listing = listingOf(storeOf(history), {}, 50)
    expect(listing.appliedSince).toBeUndefined()
  })

  it('drops a request sitting exactly on the exclusive upper bound', () => {
    const listing = listingOf(storeOf(history), { since: 2, until: 4 }, 50)
    expect(listing.rows.map(row => row.id)).toEqual(['b', 'c'])
    expect(listing.stored).toBe(2)
  })

  it('keeps the upper bound out of the totals too', () => {
    const listing = listingOf(storeOf(history), { since: 2, until: 4 }, 50)
    expect(listing.totals.requests).toBe(2)
    expect(listing.totals.tokens.input).toBe(200)
  })

  it('leaves a request below the upper bound inside', () => {
    const listing = listingOf(storeOf(history), { since: 2, until: 3.5 }, 50)
    expect(listing.rows.map(row => row.id)).toEqual(['b', 'c'])
  })

  it('applies the upper bound without any lower bound', () => {
    const listing = listingOf(storeOf(history), { until: 3 }, 50)
    expect(listing.rows.map(row => row.id)).toEqual(['c', 'd'])
  })
})