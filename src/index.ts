/**
 * Host half of the request statistics plugin.
 *
 * Two contributions on the Host root context: a listener around every model
 * call, which measures each settled request into {@link RequestStatsStore}, and
 * two authenticated routes that serve the listing and edit the price table.
 *
 * The request-stats listener only measures. It delegates with `next()`,
 * forwards every chunk unchanged, and appends one record per settled call, so
 * the conversation sees exactly the stream the provider produced.
 *
 * @module dsh-request-stats
 */

import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import Schema from '@deepseek-ai/schemastery'
import type { Context } from '@deepseek-ai/cordis'
// Type-only: pulls the ctx.connection service declaration from its Host half.
import type { ConnectionFetchMethod } from '@deepseek-ai/dsh-client-connection'
import { measureRequest, startRequest } from './recorder.ts'
import { RequestStatsStore } from './store.ts'
import {
  MAX_PRICE,
  MIN_PRICE,
  REQUEST_STATS_LISTING_PATH,
  REQUEST_STATS_PRICE_PATH,
  costOf,
  emptyTokens,
} from './types.ts'
import type {
  RequestPriceRow,
  RequestPriceTable,
  RequestRecord,
  RequestStatsFilter,
  RequestStatsListing,
  RequestStatsQuery,
  RequestStatsRoute,
  RequestStatsRow,
  RequestStatsTotals,
} from './types.ts'

/** Deployment controls for the recorder. */
export interface Config {
  /** Newest requests kept; older ones are dropped once the ring is full. */
  retain: number
  /** Delay before a settled request reaches disk, in milliseconds. */
  flushDelayMs: number
  /** Largest page the listing routes will answer with. */
  maxPageSize: number
  /** Override for the store document; the default sits under the dsh home. */
  path?: string
}

/** Loader schema for {@link Config}; every field carries its deployment default. */
export const Config: Schema<Config> = Schema.object({
  retain: Schema.number().step(1).min(100).default(5_000),
  flushDelayMs: Schema.number().step(1).min(0).default(2_000),
  maxPageSize: Schema.number().step(1).min(1).default(500),
  path: Schema.string(),
})

/** Services the recorder and the routes read. */
export const inject = ['llm']

/** Resolve the dsh home directory the store document lives under. */
function dshHome(): string {
  const raw = process.env.DSH_HOME
  if (raw !== undefined && raw.trim() !== '') {
    const trimmed = raw.trim()
    if (trimmed === '~') return homedir()
    if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) return join(homedir(), trimmed.slice(2))
    return isAbsolute(trimmed) ? trimmed : join(process.cwd(), trimmed)
  }
  return join(homedir(), '.dsh')
}

/**
 * Sum the listing's aggregate figures.
 *
 * Cost is summed only over the requests that carry a complete price, and the
 * count of the rest travels beside it: a reader must be able to tell a cheap
 * total from a total that silently omits half the traffic.
 * @param records - every retained record.
 * @param prices - table the records are priced with.
 * @returns the aggregate figures.
 */
export function totalsOf(records: readonly RequestRecord[], prices: RequestPriceTable): RequestStatsTotals {
  const sum = emptyTokens()
  let requests = 0
  let unpricedRequests = 0
  let cost = 0
  let succeeded = 0
  let failed = 0
  let aborted = 0
  for (const record of records) {
    if (record.tokens !== undefined) {
      requests += 1
      sum.input += record.tokens.input
      sum.cacheRead += record.tokens.cacheRead
      sum.cacheWrite += record.tokens.cacheWrite
      sum.output += record.tokens.output
    }
    const priced = costOf(record, prices)
    if (priced.kind === 'priced') cost += priced.amount
    else if (priced.kind !== 'no-tokens') unpricedRequests += 1
    if (record.outcome === 'ok') succeeded += 1
    else if (record.outcome === 'error') failed += 1
    else aborted += 1
  }
  return { requests, unpricedRequests, tokens: sum, cost, succeeded, failed, aborted }
}

/**
 * Whether one record belongs to the requested route.
 * @param record - the stored request.
 * @param filter - provider and model constraints; absent means unconstrained.
 * @returns whether the record is in scope.
 */
function matchesFilter(record: RequestRecord, filter: RequestStatsFilter): boolean {
  if (filter.provider !== undefined && record.provider !== filter.provider) return false
  if (filter.model !== undefined && record.model !== filter.model) return false
  return true
}

/**
 * Collect every route in the stored history with its request count.
 *
 * The filter controls are built from this rather than from the current page, so
 * a route stays selectable even when none of its requests fall on page one.
 * Busiest first: a long history has many one-off routes that would otherwise
 * bury the ones being filtered for.
 * @param records - every stored request.
 * @returns the routes in descending count order.
 */
function routesOf(records: readonly RequestRecord[]): RequestStatsRoute[] {
  const counts = new Map<string, RequestStatsRoute>()
  for (const record of records) {
    const key = `${record.provider}\u0000${record.model}`
    const existing = counts.get(key)
    if (existing === undefined) counts.set(key, { provider: record.provider, model: record.model, count: 1 })
    else counts.set(key, { ...existing, count: existing.count + 1 })
  }
  return [...counts.values()].sort((left, right) =>
    right.count - left.count || left.model.localeCompare(right.model))
}

/**
 * Build one page of the listing.
 *
 * Totals and the pager count follow the filter, not the whole store: a reader
 * who narrows to one model expects that model's figures, and a page count that
 * still described the unfiltered history would offer pages of nothing.
 * @param store - the recorder's store.
 * @param query - page size, offset, and the route to narrow to.
 * @param maxPageSize - the deployment's page ceiling.
 * @returns the page, the totals over what it matches, and the routes on offer.
 */
export function listingOf(
  store: RequestStatsStore,
  query: RequestStatsQuery,
  maxPageSize: number,
): RequestStatsListing {
  const everything = store.list()
  const matching = everything.filter(record => matchesFilter(record, query))
  const limit = Math.min(Math.max(1, Math.trunc(query.limit ?? maxPageSize)), maxPageSize)
  const offset = Math.max(0, Math.trunc(query.offset ?? 0))
  const prices = store.priceTable
  const rows: RequestStatsRow[] = matching
    .slice(offset, offset + limit)
    .map(record => ({ ...record, cost: costOf(record, prices) }))
  return {
    rows,
    totals: totalsOf(matching, prices),
    prices,
    stored: matching.length,
    routes: routesOf(everything),
  }
}

/**
 * Validate one untrusted price table.
 *
 * Values arrive from a browser form, so a non-finite or out-of-range number is
 * a rejected write rather than a coerced one: a silently clamped price would
 * bill every later request wrongly without ever telling the reader.
 * @param raw - candidate table, of unknown provenance.
 * @returns the accepted table.
 * @throws {TypeError} naming the offending route or field.
 */
export function acceptedPrices(raw: unknown): RequestPriceTable {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new TypeError('prices must be an object keyed by provider/model')
  }
  const table: Record<string, RequestPriceRow> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key === '' || key.includes('/') === false) {
      throw new TypeError(`price key ${JSON.stringify(key)} must read provider/model`)
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new TypeError(`price row ${JSON.stringify(key)} must be an object`)
    }
    const row: Record<string, number> = {}
    let priced = false
    for (const field of ['input', 'cacheRead', 'cacheWrite', 'output'] as const) {
      const candidate = (value as Record<string, unknown>)[field]
      if (candidate === undefined) continue
      if (typeof candidate !== 'number' || !Number.isFinite(candidate) || candidate < MIN_PRICE || candidate > MAX_PRICE) {
        throw new TypeError(`price ${JSON.stringify(key)}.${field} must be a number between ${MIN_PRICE} and ${MAX_PRICE}`)
      }
      row[field] = candidate
      priced = true
    }
    // An all-empty row is how the page deletes a route's price; storing it would
    // make the route read as priced-but-incomplete forever.
    if (priced) table[key] = row
  }
  return table
}

/**
 * Read one integer query parameter.
 * @param url - request URL carrying the parameters.
 * @param name - parameter name.
 * @returns the parsed integer, or undefined when absent or invalid.
 */
function integerParam(url: URL, name: string): number | undefined {
  const raw = url.searchParams.get(name)
  if (raw === null) return undefined
  const value = Number.parseInt(raw, 10)
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

/** Whether the request is same-origin, so a cross-site form cannot rewrite prices. */
/**
 * Whether a state-changing request came from this application's own page.
 *
 * The connection bridge rebuilds the Fetch request against a synthetic origin
 * (`http://dsh.internal`), so the request URL never matches the browser's
 * `Origin` and comparing those two hosts rejects every real write. What the
 * bridge does guarantee is that the request already passed the Host/Origin
 * fence and authenticated as the owner Peer before it reaches this route. The
 * remaining risk is a cross-site form post from a page that is not this
 * application, which a browser marks with a foreign `Origin`; `same-origin` and
 * a missing `Origin` (non-browser clients) are both acceptable here.
 * @param request - the request as the bridge built it.
 * @returns whether the write may proceed.
 */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (origin === null) return true
  // `Origin: null` is what a sandboxed or file-scheme document sends; it names
  // no authority this application could have served.
  if (origin === 'null') return false
  // Compare against the host the browser actually addressed, which the bridge
  // forwards as a header rather than inside the rebuilt URL.
  const forwarded = request.headers.get('x-forwarded-host')
    ?? request.headers.get('host')
  if (forwarded === null) {
    // No authority to compare: the connection's own trust fence already decided
    // this request came from a trusted conversation partner.
    return true
  }
  try {
    return new URL(origin).host === forwarded
  } catch {
    return false
  }
}

/**
 * Host plugin body: open the store, measure every model call, serve both routes.
 * @param ctx - the Host root context.
 * @param config - resolved deployment controls.
 */
export function apply(ctx: Context, config: Config): void {
  const resolved = config as Required<Omit<Config, 'path'> & Pick<Config, 'path'>>
  const store = new RequestStatsStore({
    path: resolved.path ?? join(dshHome(), 'request-stats', 'requests.json'),
    retain: resolved.retain,
    flushDelayMs: resolved.flushDelayMs,
  })
  // Routes must not answer from an unopened store, so loading is part of the
  // plugin's own readiness rather than a background race.
  const ready = store.open(ctx.logger)
  ctx.effect(() => () => store.close().catch((error: unknown) => {
    ctx.logger.warn(`request-stats: final flush failed (${String(error)})`)
  }), 'request-stats: store lifetime')

  ctx.effect(() => ctx.on('llm/stream', (options, next) => {
    const pending = startRequest(options, Date.now())
    return measureRequest(pending, next(), Date.now, (record) => {
      try {
        store.append(record)
      } catch (error) {
        // A recorder failure cannot fail the model call it observes.
        ctx.logger.warn(`request-stats: cannot record a request (${String(error)})`)
      }
    })
  }), 'request-stats: model-call measurement')

  ctx.inject(['connection'], (connectionCtx) => {
    const register = (
      path: string,
      methods: readonly ConnectionFetchMethod[],
      fetch: (request: Request) => Promise<Response>,
    ): void => {
      connectionCtx.effect(() => connectionCtx.connection.fetch.register({
        path,
        methods,
        requestBody: 'buffered',
        fetch,
      }), `request-stats: ${path}`)
    }
    register(REQUEST_STATS_LISTING_PATH, ['GET'], async (request) => {
      await ready
      const url = new URL(request.url)
      const limit = integerParam(url, 'limit')
      const offset = integerParam(url, 'offset')
      const provider = url.searchParams.get('provider')
      const model = url.searchParams.get('model')
      const query: RequestStatsQuery = {
        ...limit === undefined ? {} : { limit },
        ...offset === undefined ? {} : { offset },
        ...provider === null || provider === '' ? {} : { provider },
        ...model === null || model === '' ? {} : { model },
      }
      return Response.json(listingOf(store, query, resolved.maxPageSize), {
        headers: { 'cache-control': 'no-store' },
      })
    })
    register(REQUEST_STATS_PRICE_PATH, ['GET', 'POST'], async (request) => {
      if (request.method === 'GET') {
        await ready
        // The pricing page lives apart from the listing, so it needs the routes
        // here: without them it would have no way to name a provider to price.
        return Response.json(
          { prices: store.priceTable, routes: routesOf(store.list()) },
          { headers: { 'cache-control': 'no-store' } },
        )
      }
      if (!sameOrigin(request)) {
        return Response.json({ ok: false, error: 'cross-origin price writes are refused' }, { status: 403 })
      }
      let body: unknown
      try {
        body = await request.json()
      } catch {
        return Response.json({ ok: false, error: 'body must be JSON' }, { status: 400 })
      }
      const raw = (body as { prices?: unknown } | null)?.prices
      let prices: RequestPriceTable
      try {
        prices = acceptedPrices(raw)
      } catch (error) {
        return Response.json({ ok: false, error: error instanceof Error ? error.message : String(error) }, { status: 400 })
      }
      await ready
      await store.setPrices(prices)
      return Response.json({ prices: store.priceTable }, { headers: { 'cache-control': 'no-store' } })
    })
  })
}

/** The path segments the routes mount under, exposed for the browser half. */
export { REQUEST_STATS_LISTING_PATH, REQUEST_STATS_PRICE_PATH }
export * from './types.ts'
