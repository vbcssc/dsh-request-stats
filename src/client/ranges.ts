/**
 * The time ranges the reader can narrow the figures to.
 *
 * Two kinds meet here and they are not the same question. A rolling window ("the
 * last hour") ends now and is what answers "how am I doing". A calendar range
 * ("today") ends at a boundary the reader lives by and answers "how did today
 * go" — it is shorter than a day at breakfast. Most ranges are one open-ended
 * lower bound; "yesterday" is the exception, since it must not run into today.
 *
 * Boundaries are computed from the browser's own clock and calendar, so they
 * follow the reader's timezone rather than the Host's.
 */

/** The ranges the control offers, as a closed set so a label map cannot miss one. */
export type RangeId = 'all' | 'hour' | 'day' | 'week' | 'month' | 'today' | 'yesterday' | 'thisWeek' | 'thisMonth'

/** Epoch-millisecond bounds of one range; an omitted field imposes no bound. */
export interface RangeBounds {
  /** Earliest instant included, inclusive. */
  readonly since?: number
  /** Instant excluded and everything after it. */
  readonly until?: number
}

/** One selectable range. */
export interface RangeOption {
  /** Stable id, which also names the locale key that labels it. */
  readonly id: RangeId
  /**
   * The bounds this range imposes.
   * @param now - the reader's current instant.
   * @returns epoch-millisecond bounds; both omitted for the whole history.
   */
  bounds(now: Date): RangeBounds
}

/** Milliseconds in one hour. */
const HOUR_MS = 3_600_000

/** Milliseconds in one day. */
const DAY_MS = 86_400_000

/**
 * Midnight at the start of the day `now` falls in, in the reader's timezone.
 * @param now - any instant.
 * @returns that day's first millisecond.
 */
export function startOfDay(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

/**
 * Midnight at the start of the week `now` falls in, counting from Monday.
 * @param now - any instant.
 * @returns that week's first millisecond.
 */
export function startOfWeek(now: Date): number {
  // getDay() puts Sunday at 0; a Monday-start week needs it at 6.
  const daysSinceMonday = (now.getDay() + 6) % 7
  return startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysSinceMonday))
}

/**
 * Midnight at the start of the month `now` falls in.
 * @param now - any instant.
 * @returns that month's first millisecond.
 */
export function startOfMonth(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), 1).getTime()
}

/** Every range the control offers, in the order it shows them. */
export const RANGE_OPTIONS: readonly RangeOption[] = [
  { id: 'all', bounds: () => ({}) },
  { id: 'hour', bounds: now => ({ since: now.getTime() - HOUR_MS }) },
  { id: 'day', bounds: now => ({ since: now.getTime() - DAY_MS }) },
  { id: 'week', bounds: now => ({ since: now.getTime() - 7 * DAY_MS }) },
  { id: 'month', bounds: now => ({ since: now.getTime() - 30 * DAY_MS }) },
  { id: 'today', bounds: now => ({ since: startOfDay(now) }) },
  {
    id: 'yesterday',
    bounds: now => ({
      since: startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)),
      until: startOfDay(now),
    }),
  },
  { id: 'thisWeek', bounds: now => ({ since: startOfWeek(now) }) },
  { id: 'thisMonth', bounds: now => ({ since: startOfMonth(now) }) },
]

/** The range the page opens on: the current day, the span a reader checks first. */
export const DEFAULT_RANGE: RangeId = 'today'

/**
 * Whether a value from the control names a range.
 *
 * The select's value arrives as a plain string, and narrowing it here keeps the
 * label map exhaustive instead of indexing it with whatever the DOM reported.
 * @param value - candidate id.
 * @returns whether it is a range id.
 */
export function isRangeId(value: string): value is RangeId {
  return RANGE_OPTIONS.some(option => option.id === value)
}

/**
 * Resolve a range id to its bounds.
 *
 * An id that is no longer offered (a stale browser tab, a renamed range) falls
 * back to the default rather than to a bound nobody chose.
 * @param id - range id from the control.
 * @param now - the reader's current instant.
 * @returns epoch-millisecond bounds; both omitted for the whole history.
 */
export function rangeBounds(id: string, now: Date): RangeBounds {
  const option = RANGE_OPTIONS.find(candidate => candidate.id === id)
    ?? RANGE_OPTIONS.find(candidate => candidate.id === DEFAULT_RANGE)
  return option?.bounds(now) ?? {}
}

/**
 * Whether a response answered a period it did not apply.
 *
 * The caller must pass the bound it sent and the bound that same response echoed.
 * Passing the current selection instead would report a stale Host for as long as
 * a newly requested listing is still in flight, because the listing on screen
 * then still belongs to the previous request.
 * @param requested - the lower bound this request carried, or undefined for none.
 * @param applied - the lower bound the response echoed back.
 * @returns whether the request asked for a period the answer ignored.
 */
export function periodIgnored(requested: number | undefined, applied: number | undefined): boolean {
  return requested !== undefined && applied === undefined
}
