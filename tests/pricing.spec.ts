/**
 * Pricing behaviour: what one request bills, and what it must refuse to bill.
 *
 * The cases here are the ones where a plausible implementation would quietly
 * report a wrong number rather than no number: an unpriced route, a route whose
 * price omits a bucket the request used, and a provider that reported nothing.
 */
import { describe, expect, it } from 'vitest'
import { costOf, emptyTokens, priceKey } from '../src/types.ts'
import type { RequestPriceTable, RequestRecord } from '../src/types.ts'

/**
 * Build one record with the fields a cost decision needs.
 * @param overrides - fields to replace.
 * @returns the record.
 */
function record(overrides: Partial<RequestRecord> = {}): RequestRecord {
  return {
    id: 'req-1',
    time: 1_700_000_000_000,
    provider: 'deepseek',
    model: 'deepseek-v4.1-flash',
    totalMs: 1_000,
    outcome: 'ok',
    tokens: { input: 1_000, output: 2_000, cacheRead: 0, cacheWrite: 0 },
    ...overrides,
  }
}

describe('priceKey', () => {
  it('joins provider and model with a slash', () => {
    expect(priceKey('deepseek', 'deepseek-v4.1-flash')).toBe('deepseek/deepseek-v4.1-flash')
  })
})

describe('costOf', () => {
  it('bills every bucket a complete row prices', () => {
    const prices: RequestPriceTable = {
      'deepseek/deepseek-v4.1-flash': { input: 1, output: 4, cacheRead: 0.02, cacheWrite: 0 },
    }
    const cost = costOf(record(), prices)
    expect(cost).toEqual({ kind: 'priced', amount: (1_000 / 1_000_000) * 1 + (2_000 / 1_000_000) * 4 })
  })

  it('reports an unpriced route instead of billing zero', () => {
    expect(costOf(record(), {})).toEqual({ kind: 'unpriced' })
  })

  it('names the unpriced bucket when the row omits one the request used', () => {
    const prices: RequestPriceTable = { 'deepseek/deepseek-v4.1-flash': { input: 1 } }
    const cost = costOf(record(), prices)
    expect(cost).toEqual({ kind: 'incomplete', missing: ['output'] })
  })

  it('ignores a bucket the row omits when the request did not use it', () => {
    const prices: RequestPriceTable = { 'deepseek/deepseek-v4.1-flash': { input: 1, output: 4 } }
    const cost = costOf(record({ tokens: { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 } }), prices)
    expect(cost).toMatchObject({ kind: 'priced' })
  })

  it('bills cache buckets at their own price', () => {
    const prices: RequestPriceTable = { 'deepseek/deepseek-v4.1-flash': { input: 2, cacheRead: 0.2, output: 8 } }
    const cost = costOf(record({
      tokens: { input: 1_000_000, output: 0, cacheRead: 1_000_000, cacheWrite: 0 },
    }), prices)
    expect(cost).toEqual({ kind: 'priced', amount: 2.2 })
  })

  it('refuses to bill a request whose provider reported no usage', () => {
    expect(costOf(record({ tokens: undefined }), { 'deepseek/deepseek-v4.1-flash': { input: 1 } }))
      .toEqual({ kind: 'no-tokens' })
  })

  it('treats a zero price as a real price', () => {
    const prices: RequestPriceTable = { 'deepseek/deepseek-v4.1-flash': { input: 0, output: 0 } }
    expect(costOf(record(), prices)).toEqual({ kind: 'priced', amount: 0 })
  })
})

describe('emptyTokens', () => {
  it('returns a detached all-zero count', () => {
    const first = emptyTokens()
    first.input = 5
    expect(emptyTokens().input).toBe(0)
  })
})
