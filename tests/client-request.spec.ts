/**
 * Every filter field has to reach the Host.
 *
 * A field the page collects but the request builder drops fails silently: the
 * control changes, the label changes, and the figures stay as they were. These
 * cases assert the query string itself rather than the rendered result, so a
 * dropped field is caught here instead of in a screenshot.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchListing, fetchPrices } from '../src/client/request.ts'

/** URLs the stubbed fetch was asked for. */
const requested: string[] = []

/**
 * Answer every call with a minimal valid document.
 * @param body - what the stubbed Host returns.
 */
function stubFetch(body: unknown): void {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    requested.push(String(input))
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  })
}

/** The query string of the last request. */
function lastQuery(): URLSearchParams {
  return new URL(requested.at(-1) ?? '', 'http://localhost').searchParams
}

afterEach(() => {
  requested.length = 0
  vi.unstubAllGlobals()
})

describe('listing request', () => {
  it('carries the time range as a since parameter', async () => {
    stubFetch({ rows: [], totals: {}, prices: {}, stored: 0, routes: [] })

    await fetchListing({ since: 1_700_000_000_000 })

    expect(lastQuery().get('since')).toBe('1700000000000')
  })

  it('carries the upper bound of a closed range as an until parameter', async () => {
    stubFetch({ rows: [], totals: {}, prices: {}, stored: 0, routes: [] })

    await fetchListing({ since: 100, until: 200 })

    expect(lastQuery().get('until')).toBe('200')
    expect(lastQuery().get('since')).toBe('100')
  })

  it('omits until for a range that has no upper bound', async () => {
    stubFetch({ rows: [], totals: {}, prices: {}, stored: 0, routes: [] })

    await fetchListing({ since: 100 })

    expect(lastQuery().has('until')).toBe(false)
  })

  it('carries the provider and model filters', async () => {
    stubFetch({ rows: [], totals: {}, prices: {}, stored: 0, routes: [] })

    await fetchListing({ provider: 'commandcode', model: 'deepseek-v4.1-flash' })

    expect(lastQuery().get('provider')).toBe('commandcode')
    expect(lastQuery().get('model')).toBe('deepseek-v4.1-flash')
  })

  it('carries a range together with the other filters', async () => {
    stubFetch({ rows: [], totals: {}, prices: {}, stored: 0, routes: [] })

    await fetchListing({ since: 42, provider: 'ods', limit: 10, offset: 20 })

    const query = lastQuery()
    expect(query.get('since')).toBe('42')
    expect(query.get('provider')).toBe('ods')
    expect(query.get('limit')).toBe('10')
    expect(query.get('offset')).toBe('20')
  })

  it('omits a range the reader did not set, so the Host reads the whole history', async () => {
    stubFetch({ rows: [], totals: {}, prices: {}, stored: 0, routes: [] })

    await fetchListing({})

    expect(lastQuery().has('since')).toBe(false)
  })
})

describe('prices request', () => {
  it('reports no currency as unknown rather than assuming one', async () => {
    stubFetch({ prices: {}, routes: [] })

    const document = await fetchPrices()

    expect(document.currency).toEqual({ symbol: '', code: '?' })
  })

  it('passes the Host currency through', async () => {
    stubFetch({ prices: {}, routes: [], currency: { symbol: '¥', code: 'CNY' } })

    const document = await fetchPrices()

    expect(document.currency).toEqual({ symbol: '¥', code: 'CNY' })
  })
})
