/**
 * The browser side of the two request-stats routes.
 *
 * Paths resolve against `document.baseURI` rather than a root-absolute path,
 * because the Web UI is served from a sub-path behind a reverse proxy.
 */

import {
  REQUEST_STATS_LISTING_PATH,
  REQUEST_STATS_PRICE_PATH,
} from '../types.ts'
import type { RequestCurrency, RequestPriceTable, RequestStatsListing, RequestStatsQuery, RequestStatsRoute } from '../types.ts'

/** Hard ceiling for one statistics call; a stalled Host must not pile up requests. */
const FETCH_TIMEOUT_MS = 20_000

/**
 * Resolve one route against a document base.
 * @param path - route path below the origin.
 * @param base - document base URI; tests pass one explicitly.
 * @returns absolute URL of the route.
 */
export function statsUrl(path: string, base?: string): string {
  const resolved = base ?? (typeof document === 'undefined' ? 'http://localhost/' : document.baseURI)
  // The route carries a leading slash, which `new URL` would resolve against the
  // origin and drop the deployment's sub-path.
  return `${resolved.replace(/\/+$/u, '')}${path}`
}

/**
 * Read one failure message from a non-ok response.
 * @param response - the refused response.
 * @returns the Host's own diagnostic, or the status.
 */
async function failureOf(response: Response): Promise<string> {
  try {
    const body = await response.json() as { error?: unknown }
    if (typeof body.error === 'string' && body.error !== '') return body.error
  } catch {
    // A refusal without a JSON body still carries its status.
  }
  return `HTTP ${response.status}`
}

/**
 * Read one page of the listing.
 * @param query - page size and offset from the newest end.
 * @returns the listing document.
 * @throws {Error} carrying the Host's diagnostic when the route refuses.
 */
export async function fetchListing(query: RequestStatsQuery = {}): Promise<RequestStatsListing> {
  const parameters = new URLSearchParams()
  if (query.limit !== undefined) parameters.set('limit', String(query.limit))
  if (query.offset !== undefined) parameters.set('offset', String(query.offset))
  if (query.provider !== undefined) parameters.set('provider', query.provider)
  if (query.model !== undefined) parameters.set('model', query.model)
  if (query.since !== undefined) parameters.set('since', String(query.since))
  if (query.until !== undefined) parameters.set('until', String(query.until))
  const suffix = parameters.size === 0 ? '' : `?${parameters.toString()}`
  const response = await fetch(statsUrl(REQUEST_STATS_LISTING_PATH) + suffix, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { accept: 'application/json' },
  })
  if (!response.ok) throw new Error(await failureOf(response))
  return await response.json() as RequestStatsListing
}

/**
 * Read the price table together with the routes it can price.
 *
 * The pricing page stands apart from the listing, so the routes ride along here
 * rather than arriving with a page of requests.
 * @returns the stored table and every route the history contains.
 * @throws {Error} carrying the Host's diagnostic when the route refuses.
 */
export async function fetchPrices(): Promise<{ prices: RequestPriceTable; routes: RequestStatsRoute[]; currency: RequestCurrency }> {
  const response = await fetch(statsUrl(REQUEST_STATS_PRICE_PATH), {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { accept: 'application/json' },
  })
  if (!response.ok) throw new Error(await failureOf(response))
  const document = await response.json() as {
    prices?: RequestPriceTable
    routes?: RequestStatsRoute[]
    currency?: RequestCurrency
  }
  return {
    prices: document.prices ?? {},
    routes: document.routes ?? [],
    // A Host older than this page reports no currency. Guessing one would print a
    // confident `$` over yuan amounts, so the amount goes out with no symbol and
    // the header states that the currency is unknown.
    currency: document.currency ?? { symbol: '', code: '?' },
  }
}

/**
 * Replace the Host's price table.
 * @param prices - complete replacement table.
 * @returns the table the Host stored.
 * @throws {Error} carrying the Host's diagnostic when the write is refused.
 */
export async function savePrices(prices: RequestPriceTable): Promise<RequestPriceTable> {
  const response = await fetch(statsUrl(REQUEST_STATS_PRICE_PATH), {
    method: 'POST',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ prices }),
  })
  if (!response.ok) throw new Error(await failureOf(response))
  const document = await response.json() as { prices?: RequestPriceTable }
  return document.prices ?? {}
}
