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
 * follow the reader's timezone rather than the Host's. The custom range takes
 * its two bounds from wall-clock inputs instead of the clock and converts them
 * in that same timezone.
 */

/** The ranges the control offers, as a closed set so a label map cannot miss one. */
export type RangeId = 'all' | 'hour' | 'day' | 'week' | 'month' | 'today' | 'yesterday' | 'thisWeek' | 'thisMonth' | 'custom'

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
   *
   * A custom range has no bounds here: they come from the reader's inputs and
   * are resolved through {@link customRangeBounds}.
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
  { id: 'custom', bounds: () => ({}) },
]

/** Reader-entered bounds of the custom range, as `datetime-local` values. */
export interface CustomRangeInput {
  /** Inclusive start in local wall-clock time; empty means no lower bound. */
  readonly from: string
  /** Exclusive end in local wall-clock time; empty means no upper bound. */
  readonly to: string
}

/** Why reader-entered bounds cannot be applied. */
export type CustomRangeProblem = 'format' | 'order'

/** Resolved custom range: bounds to send, or the input that needs fixing. */
export type CustomRangeResolution =
  | { readonly kind: 'bounds'; readonly bounds: RangeBounds }
  | { readonly kind: 'invalid'; readonly problem: CustomRangeProblem }

/** Local wall-clock text accepted from `datetime-local` controls, with optional seconds. */
const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/u

/**
 * Read a `datetime-local` value as an instant in the browser's timezone.
 *
 * The control carries no offset, so the browser's local zone is the only
 * reading that matches the wall clock the reader typed. Impossible calendar
 * dates and times that this zone's clock never visits are rejected rather
 * than silently normalized into a neighbouring day.
 * @param value - `YYYY-MM-DDTHH:mm` or `YYYY-MM-DDTHH:mm:ss`.
 * @returns epoch milliseconds, or undefined for a format or date that is not real.
 */
export function parseLocalDateTime(value: string): number | undefined {
  const match = LOCAL_DATE_TIME.exec(value)
  if (match === null) return undefined
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = Number(match[6] ?? '0')
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined
  if (hour > 23 || minute > 59 || second > 59) return undefined
  const date = new Date(0)
  date.setFullYear(year, month - 1, day)
  date.setHours(hour, minute, second, 0)
  if (
    date.getFullYear() !== year
    || date.getMonth() !== month - 1
    || date.getDate() !== day
    || date.getHours() !== hour
    || date.getMinutes() !== minute
    || date.getSeconds() !== second
  ) return undefined
  return date.getTime()
}

/**
 * Resolve the reader's custom range into the bounds the listing route takes.
 *
 * An empty input leaves that side open; both empty therefore means the whole
 * retained history. A filled end must be later than a filled start: an equal
 * or reversed pair would otherwise request an empty or nonsensical span with
 * no indication that the input is the problem.
 * @param input - wall-clock values from the two controls.
 * @returns bounds to send, or the input that cannot be applied.
 */
export function customRangeBounds(input: CustomRangeInput): CustomRangeResolution {
  const since = input.from === '' ? undefined : parseLocalDateTime(input.from)
  if (input.from !== '' && since === undefined) return { kind: 'invalid', problem: 'format' }
  const until = input.to === '' ? undefined : parseLocalDateTime(input.to)
  if (input.to !== '' && until === undefined) return { kind: 'invalid', problem: 'format' }
  if (since !== undefined && until !== undefined && until <= since) return { kind: 'invalid', problem: 'order' }
  return {
    kind: 'bounds',
    bounds: {
      ...since === undefined ? {} : { since },
      ...until === undefined ? {} : { until },
    },
  }
}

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
 * back to the default rather than to a bound nobody chose. The custom range has
 * no static bounds here; callers resolve it through {@link customRangeBounds}.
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
