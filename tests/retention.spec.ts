/**
 * The retention window keeps the last N days of requests.
 *
 * These cases pin why the window is measured in time rather than in record
 * count: a count cap shortens the window exactly when traffic rises, so "the last
 * month" would mean a different span every day. The window must also survive the
 * two ways a clock can lie — a document written under another clock, and a clock
 * that jumps backwards.
 */

import { describe, expect, it } from 'vitest'
import { withinRetention } from '../src/store.ts'
import type { RequestRecord } from '../src/types.ts'

const DAY = 86_400_000

/** One record at a given instant, carrying the fields retention never reads. */
function at(time: number): RequestRecord {
  return {
    id: `req-${time}`,
    time,
    provider: 'deepseek',
    model: 'deepseek-v4.1-flash',
    totalMs: 1,
    outcome: 'ok',
  }
}

describe('retention window', () => {
  it('keeps records inside the window and drops those before it', () => {
    const now = 1_800_000_000_000
    const kept = withinRetention([at(now - 40 * DAY), at(now - 29 * DAY), at(now)], 30, now)

    expect(kept.map(record => record.time)).toEqual([now - 29 * DAY, now])
  })

  it('keeps a record sitting exactly on the boundary', () => {
    const now = 1_800_000_000_000

    expect(withinRetention([at(now - 30 * DAY)], 30, now)).toHaveLength(1)
  })

  it('drops a record one millisecond older than the boundary', () => {
    const now = 1_800_000_000_000

    expect(withinRetention([at(now - 30 * DAY - 1)], 30, now)).toHaveLength(0)
  })

  it('keeps a future-dated record rather than treating it as infinitely old', () => {
    const now = 1_800_000_000_000

    expect(withinRetention([at(now + DAY)], 30, now)).toHaveLength(1)
  })

  it('preserves append order among the kept records', () => {
    const now = 1_800_000_000_000
    const kept = withinRetention([at(now - 2 * DAY), at(now - DAY), at(now)], 30, now)

    expect(kept.map(record => record.time)).toEqual([now - 2 * DAY, now - DAY, now])
  })

  it('keeps everything when the window is wide enough', () => {
    const now = 1_800_000_000_000
    const records = [at(now - 300 * DAY), at(now)]

    expect(withinRetention(records, 365, now)).toHaveLength(2)
  })

  it('lets an empty history stay empty', () => {
    expect(withinRetention([], 30, Date.now())).toEqual([])
  })
})
