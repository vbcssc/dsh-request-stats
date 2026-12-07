/**
 * Formatter behaviour: the display strings the table actually renders.
 *
 * The cases here are the ones a real history produced: a cache-heavy run reached
 * eighteen million tokens, and the compact formatter rendered that as `19K`
 * because it kept scaling by a thousand without changing unit.
 */
import { describe, expect, it } from 'vitest'
import {
  formatClock, formatCost, formatDate, formatDuration, formatTokenCount, formatTokens, formatThroughput,
} from '../src/client/format.ts'

describe('formatTokenCount', () => {
  it('groups exact digits below one hundred thousand', () => {
    expect(formatTokenCount(12_464)).toBe('12,464')
  })

  it('abbreviates thousands with a K unit, dropping the decimal at three digits', () => {
    // Three-digit thousands have no room for a decimal in the token column.
    expect(formatTokenCount(287_600)).toBe('288K')
  })

  it('keeps the exact digits just below the abbreviation threshold', () => {
    expect(formatTokenCount(93_800)).toBe('93,800')
  })

  it('keeps one decimal on a two-digit thousand count', () => {
    expect(formatTokenCount(128_400)).toBe('128K')
  })

  it('uses a million unit once the count reaches a million', () => {
    // The bug: eighteen million rendered as `19K`, a thousandfold understatement.
    expect(formatTokenCount(18_885_802)).toBe('18.9M')
  })

  it('drops the decimal above a hundred million', () => {
    expect(formatTokenCount(123_456_789)).toBe('123M')
  })
})

describe('formatTokens', () => {
  it('groups every digit with separators', () => {
    expect(formatTokens(18_885_802)).toBe('18,885,802')
  })
})

describe('formatDuration', () => {
  it('keeps milliseconds below one second', () => {
    expect(formatDuration(874)).toBe('874ms')
  })

  it('shows two decimals for a short second count', () => {
    expect(formatDuration(1_210)).toBe('1.21s')
  })

  it('shows one decimal for a longer second count', () => {
    expect(formatDuration(14_900)).toBe('14.9s')
  })

  it('splits minutes once past sixty seconds', () => {
    expect(formatDuration(242_000)).toBe('4m 2s')
  })
})

describe('formatThroughput', () => {
  it('shows one decimal below a hundred', () => {
    expect(formatThroughput(79.3)).toBe('79.3 tok/s')
  })

  it('drops the decimal at a hundred and above', () => {
    expect(formatThroughput(111.4)).toBe('111 tok/s')
  })
})

describe('formatCost', () => {
  it('keeps six decimals so a cheap request is not shown as free', () => {
    expect(formatCost(0.000184, '$')).toBe('$0.000184')
  })

  it('shows four decimals below one unit', () => {
    expect(formatCost(0.0125, '$')).toBe('$0.0125')
  })

  it('shows two decimals above one unit', () => {
    expect(formatCost(9.76, '$')).toBe('$9.76')
  })

  it('renders an exact zero without decimals', () => {
    expect(formatCost(0, '$')).toBe('$0')
  })

  it('prints the symbol it is given rather than a fixed sign', () => {
    expect(formatCost(0.0125, '¥')).toBe('¥0.0125')
  })
})

describe('timestamps', () => {
  it('splits a timestamp into its date and clock halves', () => {
    const time = new Date(2026, 11, 6, 9, 29, 6).getTime()
    expect(formatDate(time)).toBe('2026/12/06')
    expect(formatClock(time)).toBe('09:29:06')
  })

  it('reports an unusable timestamp instead of a bogus date', () => {
    expect(formatDate(Number.NaN)).toBe('—')
    expect(formatClock(Number.NaN)).toBe('—')
  })
})
