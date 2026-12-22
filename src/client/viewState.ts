/**
 * The reader's filter selection, kept in browser storage.
 *
 * The page's React state dies whenever its view remounts (a tab switch, a
 * rebuilt conversation view, a reload). Losing which model the reader was
 * studying every time defeats the purpose of looking at the figures, so the
 * selection is written to storage and restored on mount.
 */

import { DEFAULT_RANGE, isRangeId, parseLocalDateTime } from './ranges.ts'
import type { RangeId } from './ranges.ts'

/** Row counts the reader can choose between. */
export const PAGE_SIZES = [10, 20, 50] as const

/** Rows per page before the reader picks another size. */
export const DEFAULT_PAGE_SIZE = 20

/** Browser storage key holding the selection. */
const STORAGE_KEY = 'dsh.request-stats.view'

/**
 * Version of the stored selection.
 *
 * A value written before the page had a default range holds the range that was
 * current back then, not one the reader chose; bumping this number drops that
 * range in favour of the new default while keeping the other fields.
 */
const STORAGE_VERSION = 1

/** The selection the page restores and writes back. */
export interface RequestStatsView {
  readonly range: RangeId
  readonly provider: string
  readonly model: string
  readonly pageSize: number
  /** Custom-range start as a `datetime-local` value; empty means no lower bound. */
  readonly customFrom: string
  /** Custom-range end as a `datetime-local` value; empty means no upper bound. */
  readonly customTo: string
}

/** Selection before the reader has touched anything. */
export const DEFAULT_VIEW: RequestStatsView = {
  range: DEFAULT_RANGE,
  provider: '',
  model: '',
  pageSize: DEFAULT_PAGE_SIZE,
  customFrom: '',
  customTo: '',
}

/**
 * Keep one stored custom bound only when it still names a real local instant.
 *
 * A damaged or older value would otherwise reopen the page on a format error
 * the reader never typed; an absent or malformed field falls back to an open
 * bound instead.
 * @param value - raw stored field.
 * @returns the value when empty or valid, otherwise the empty string.
 */
function storedDateTime(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value === '' || parseLocalDateTime(value) !== undefined ? value : ''
}

/**
 * Turn one stored value into a selection the page can use.
 *
 * A value written by an older build may name a range or a page size this one
 * no longer offers, or predate the current default range; each field falls back
 * on its own so one stale field does not throw away the others.
 * @param raw - the storage value, or null when nothing was stored yet.
 * @returns the selection, with unusable fields replaced by their defaults.
 */
export function parseRequestStatsView(raw: string | null): RequestStatsView {
  if (raw === null) return DEFAULT_VIEW
  let value: unknown
  try { value = JSON.parse(raw) } catch { return DEFAULT_VIEW }
  if (typeof value !== 'object' || value === null) return DEFAULT_VIEW
  const stored = value as Record<string, unknown>
  const currentVersion = stored['version'] === STORAGE_VERSION
  return {
    range: currentVersion && typeof stored['range'] === 'string' && isRangeId(stored['range'])
      ? stored['range']
      : DEFAULT_VIEW.range,
    provider: typeof stored['provider'] === 'string' ? stored['provider'] : DEFAULT_VIEW.provider,
    model: typeof stored['model'] === 'string' ? stored['model'] : DEFAULT_VIEW.model,
    pageSize: typeof stored['pageSize'] === 'number' && (PAGE_SIZES as readonly number[]).includes(stored['pageSize'])
      ? stored['pageSize']
      : DEFAULT_VIEW.pageSize,
    customFrom: storedDateTime(stored['customFrom']),
    customTo: storedDateTime(stored['customTo']),
  }
}

/**
 * Read the stored selection, falling back when storage is unavailable.
 * @returns the reader's last selection, or the defaults.
 */
export function readRequestStatsView(): RequestStatsView {
  if (typeof localStorage === 'undefined') return DEFAULT_VIEW
  try {
    return parseRequestStatsView(localStorage.getItem(STORAGE_KEY))
  } catch {
    // Storage can be disabled or throw on read; the defaults still work.
    return DEFAULT_VIEW
  }
}

/**
 * Store the selection so the next mount restores it.
 * @param view - the selection on screen now.
 */
export function writeRequestStatsView(view: RequestStatsView): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, ...view }))
  } catch {
    // A full or disabled store costs the restore, not the page.
  }
}
