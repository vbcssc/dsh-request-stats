/**
 * The range control turns a reader's choice into one span of time.
 *
 * Two kinds of answer share the control. A rolling window ends now, so it must be
 * recomputed on every load rather than frozen when the reader picked it. A
 * calendar range ends at a boundary the reader lives by, which is why the bounds
 * come from the browser's own calendar instead of the Host's clock. "Yesterday"
 * is the one range with both ends, since a lower bound alone would run into today.
 */

import { describe, expect, it } from 'vitest'
import {
  DEFAULT_RANGE, RANGE_OPTIONS, isRangeId, periodIgnored, rangeBounds, startOfDay, startOfMonth, startOfWeek,
} from '../src/client/ranges.ts'

const HOUR = 3_600_000
const DAY = 86_400_000

describe('calendar boundaries', () => {
  it('starts the day at local midnight', () => {
    const noon = new Date(2026, 11, 11, 12, 34, 56)

    expect(new Date(startOfDay(noon)).getHours()).toBe(0)
    expect(new Date(startOfDay(noon)).getDate()).toBe(11)
  })

  it('starts the week on Monday', () => {
    // 2026-12-11 is a Friday; its Monday is the 7th.
    expect(new Date(startOfWeek(new Date(2026, 11, 11, 9, 0, 0))).getDate()).toBe(7)
  })

  it('counts Sunday as the last day of its week, not the first', () => {
    // 2026-12-13 is a Sunday and belongs to the week that began on the 7th.
    expect(new Date(startOfWeek(new Date(2026, 11, 13, 20, 0, 0))).getDate()).toBe(7)
  })

  it('starts the month on its first day', () => {
    expect(new Date(startOfMonth(new Date(2026, 11, 11))).getDate()).toBe(1)
  })
})

describe('range bounds', () => {
  const now = new Date(2026, 11, 11, 12, 0, 0)

  it('imposes no bound for the whole history', () => {
    expect(rangeBounds('all', now)).toEqual({})
  })

  it('measures rolling windows back from the moment of the load', () => {
    expect(rangeBounds('hour', now)).toEqual({ since: now.getTime() - HOUR })
    expect(rangeBounds('day', now)).toEqual({ since: now.getTime() - DAY })
    expect(rangeBounds('week', now)).toEqual({ since: now.getTime() - 7 * DAY })
    expect(rangeBounds('month', now)).toEqual({ since: now.getTime() - 30 * DAY })
  })

  it('measures calendar ranges from their own boundary', () => {
    expect(rangeBounds('today', now)).toEqual({ since: startOfDay(now) })
    expect(rangeBounds('thisWeek', now)).toEqual({ since: startOfWeek(now) })
    expect(rangeBounds('thisMonth', now)).toEqual({ since: startOfMonth(now) })
  })

  it('spans the whole of yesterday and stops at today', () => {
    const yesterday = new Date(2026, 11, 10)

    expect(rangeBounds('yesterday', now)).toEqual({
      since: startOfDay(yesterday),
      until: startOfDay(now),
    })
  })

  it('answers a later instant inside the same calendar day identically', () => {
    const later = new Date(2026, 11, 11, 23, 59, 59)

    expect(rangeBounds('today', later)).toEqual(rangeBounds('today', now))
    expect(rangeBounds('yesterday', later)).toEqual(rangeBounds('yesterday', now))
  })

  it('moves a rolling window as the clock advances', () => {
    const later = new Date(now.getTime() + DAY)

    expect(rangeBounds('day', later).since).toBeGreaterThan(rangeBounds('day', now).since ?? 0)
  })

  it('falls back to the default for an id no longer offered', () => {
    expect(rangeBounds('quarter', now)).toEqual(rangeBounds('today', now))
    expect(rangeBounds('', now)).toEqual(rangeBounds('today', now))
  })
})

describe('range ids', () => {
  it('offers every range exactly once', () => {
    const ids = RANGE_OPTIONS.map(option => option.id)

    expect(new Set(ids).size).toBe(ids.length)
  })

  it('opens on today, the span a reader checks first', () => {
    expect(DEFAULT_RANGE).toBe('today')
  })

  it('recognizes only the offered ids', () => {
    expect(isRangeId('today')).toBe(true)
    expect(isRangeId('yesterday')).toBe(true)
    expect(isRangeId('quarter')).toBe(false)
  })
})

describe('ignored period', () => {
  it('reports an ignored period when a bound was sent and none came back', () => {
    expect(periodIgnored(1_700_000_000_000, undefined)).toBe(true)
  })

  it('stays quiet when the response echoes the bound it was sent', () => {
    expect(periodIgnored(1_700_000_000_000, 1_700_000_000_000)).toBe(false)
  })

  it('stays quiet when no period was requested', () => {
    // The whole-history request carries no bound, so nothing was ignored.
    expect(periodIgnored(undefined, undefined)).toBe(false)
  })

  it('is the pairing that matters, not the current selection', () => {
    // Picking a period leaves the previous listing on screen until the new one
    // arrives; judging that leftover by the new selection would flash the notice.
    const leftoverFromWholeHistory = undefined
    const boundThisRequestSent = 1_700_000_000_000

    expect(periodIgnored(boundThisRequestSent, leftoverFromWholeHistory)).toBe(true)
    expect(periodIgnored(undefined, leftoverFromWholeHistory)).toBe(false)
  })
})
