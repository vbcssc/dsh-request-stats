/**
 * Cache hit rate: the share of prompt tokens the provider cache served.
 *
 * The rate is the number that explains a small bill on a long conversation, so
 * its denominator matters. Every prompt token is cached-read, cache-written, or
 * billed at the full input rate; dividing by billed input alone would report
 * over 100% and mean nothing.
 */
import { describe, expect, it } from 'vitest'
import { cacheHitRate, promptTokens } from '../src/client/format.ts'

describe('promptTokens', () => {
  it('counts every token that entered the prompt', () => {
    expect(promptTokens({ cacheRead: 287_600, cacheWrite: 0, input: 396, output: 101 }))
      .toBe(287_996)
  })

  it('excludes the generated output', () => {
    const withOutput = promptTokens({ cacheRead: 10, cacheWrite: 0, input: 10, output: 9_999 })
    expect(withOutput).toBe(20)
  })
})

describe('cacheHitRate', () => {
  it('reports the cached share of the prompt', () => {
    // 18.5M cached against 351K billed: the shape a long session produces.
    expect(cacheHitRate({ cacheRead: 18_520_320, cacheWrite: 0, input: 350_950, output: 14_532 }))
      .toBeCloseTo(98.14, 1)
  })

  it('reports zero when nothing was cached', () => {
    expect(cacheHitRate({ cacheRead: 0, cacheWrite: 0, input: 1_200, output: 300 })).toBe(0)
  })

  it('counts a cache write as a miss, because it was billed as input', () => {
    expect(cacheHitRate({ cacheRead: 500, cacheWrite: 500, input: 0, output: 0 })).toBe(50)
  })

  it('reports nothing when no prompt tokens were counted', () => {
    // Dividing by zero would render NaN, which reads as a broken page.
    expect(cacheHitRate({ cacheRead: 0, cacheWrite: 0, input: 0, output: 40 })).toBeUndefined()
  })
})
