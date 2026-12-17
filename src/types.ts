/**
 * The one home of the request-statistics vocabulary shared by the Host
 * recorder and the Settings page: what one recorded request carries, the
 * response documents both routes serve, and the price table the page edits.
 *
 * Nothing here imports a Host-only module, so the browser bundle can inline it
 * and the two halves cannot drift.
 */

/** Token accounting of one request, exactly as the provider reported it. */
export interface RequestTokenCounts {
  /** Prompt tokens served from the provider cache. */
  readonly cacheRead: number
  /** Prompt tokens the provider had to write into its cache. */
  readonly cacheWrite: number
  /** Prompt tokens billed at the full input rate. */
  readonly input: number
  /** Completion tokens, reasoning tokens included. */
  readonly output: number
}

/** One recorded model request. */
export interface RequestRecord {
  /** Stable id of this record, assigned by the Host. */
  readonly id: string
  /** Epoch milliseconds when the request was dispatched. */
  readonly time: number
  /** Provider route the request was sent to. */
  readonly provider: string
  /** Provider model id the request was sent to. */
  readonly model: string
  /**
   * Model id the provider reported in its response when it differs from
   * {@link model}, e.g. a gateway alias like `auto` routed to a concrete model.
   * Absent when the provider echoed the requested id or reported none.
   */
  readonly responseModel?: string
  /**
   * Session the request belonged to, or `undefined` for a call the harness
   * made outside any session (titles, compaction probes, plugin one-shots).
   */
  readonly sessionId?: string
  /**
   * Request purpose declared by an auxiliary caller (`session-digest`, a title
   * generator); absent for ordinary conversation requests.
   */
  readonly purpose?: string
  /** Provider-reported token counts; `undefined` when the provider reported none. */
  readonly tokens?: RequestTokenCounts
  /**
   * Time from dispatch to the first visible token, in milliseconds.
   * `undefined` when no token ever arrived.
   */
  readonly firstTokenMs?: number
  /** Time from dispatch to stream settlement, in milliseconds. */
  readonly totalMs: number
  /**
   * Completion tokens per second over the decode window, i.e. first token to
   * settlement. `undefined` when no first token or no output tokens exist, so
   * a short stream cannot report a meaningless rate.
   *
   * This is the model's own output rate: it answers "how fast does this model
   * write", which stays comparable across requests regardless of prompt length.
   */
  readonly outputTps?: number
  /**
   * Completion tokens per second over the whole request, dispatch to settlement.
   *
   * The same tokens divided by a wider window, so it is never larger than
   * {@link outputTps}. It answers "how long did this request take per token",
   * which includes queueing and time to first token — the rate the reader
   * actually experienced, and the one a slow prompt drags down.
   */
  readonly endToEndTps?: number
  /**
   * Settlement outcome. `ok` streams completed; `error` reports a provider or
   * transport failure; `aborted` reports a cancellation.
   */
  readonly outcome: 'ok' | 'error' | 'aborted'
  /** Provider failure code when {@link outcome} is `error`. */
  readonly errorCode?: string
}

/**
 * Price of one model route, in the currency the deployment bills in, per one
 * million tokens. Every field is optional: a route whose price the reader has
 * not filled in reports no cost rather than a guess.
 */
export interface RequestPriceRow {
  /** Uncached prompt tokens. */
  readonly input?: number
  /** Prompt tokens served from the provider cache. */
  readonly cacheRead?: number
  /** Prompt tokens written into the provider cache. */
  readonly cacheWrite?: number
  /** Completion tokens. */
  readonly output?: number
}

/** Prices keyed by `provider/model`, the same key {@link priceKey} builds. */
export type RequestPriceTable = Readonly<Record<string, RequestPriceRow>>

/**
 * How one request is billed: the amount, or the reason no amount exists.
 */
export type RequestCost =
  /** The route's price is complete enough to bill every reported bucket. */
  | { readonly kind: 'priced'; readonly amount: number }
  /** No price row matches the route. */
  | { readonly kind: 'unpriced' }
  /**
   * A price row matches but leaves a bucket the request actually used
   * unpriced, so any amount would be a lower bound presented as the total.
   */
  | { readonly kind: 'incomplete'; readonly missing: readonly (keyof RequestPriceRow)[] }
  /** The provider reported no tokens, so there is nothing to bill. */
  | { readonly kind: 'no-tokens' }

/** One row the page renders: a request plus its derived cost. */
export interface RequestStatsRow extends RequestRecord {
  /** Derived billing for this request under the current price table. */
  readonly cost: RequestCost
}

/** Aggregate figures over the listing the page asked for. */
export interface RequestStatsTotals {
  /** Requests carrying at least one token count. */
  readonly requests: number
  /** Requests whose route has no usable price. */
  readonly unpricedRequests: number
  /** Summed token counts over every listed request. */
  readonly tokens: RequestTokenCounts
  /** Summed cost of the requests that carried one. */
  readonly cost: number
  /** Requests that settled as `ok`. */
  readonly succeeded: number
  /** Requests that settled as `error`. */
  readonly failed: number
  /** Requests that settled as `aborted`. */
  readonly aborted: number
}

/** The document `GET .../requests` answers with. */
export interface RequestStatsListing {
  /** Rows in reverse chronological order, newest first. */
  readonly rows: readonly RequestStatsRow[]
  /** Totals over every request matching the filter, not only the returned page. */
  readonly totals: RequestStatsTotals
  /** Price table the rows were priced with, so the page can edit it in place. */
  readonly prices: RequestPriceTable
  /** How many requests match the filter, which is what the pager counts. */
  readonly stored: number
  /** Every route present in the stored history, for the filter controls. */
  readonly routes: readonly RequestStatsRoute[]
  /** Currency the price table is denominated in. */
  readonly currency: RequestCurrency
  /**
   * The lower bound the Host actually applied, echoed from the query.
   *
   * A Host older than the page ignores a `since` it does not know, and answers as
   * if the whole history had been asked for. Echoing the bound lets the page tell
   * that silent mismatch from a genuinely empty range.
   */
  readonly appliedSince?: number
}

/**
 * The currency a deployment's prices are denominated in.
 *
 * The code travels with the amounts rather than being a display preference: `¥`
 * is both the yuan and the yen sign, so a symbol alone cannot tell a reader which
 * money a figure is in. The symbol is what precedes an amount; the code is what
 * the interface states.
 */
export interface RequestCurrency {
  /** Symbol shown before an amount, e.g. `$`. */
  readonly symbol: string
  /** Code stated in the interface, e.g. `USD`. */
  readonly code: string
}

/** One provider-and-model pair that has appeared in the stored history. */
export interface RequestStatsRoute {
  /** Provider that served the request. */
  readonly provider: string
  /** Model identifier the provider was asked for. */
  readonly model: string
  /** How many stored requests used this route, so the list can lead with the busy ones. */
  readonly count: number
}

/** Which stored requests a listing covers. */
export interface RequestStatsFilter {
  /** Only requests from this provider; omitted means every provider. */
  readonly provider?: string
  /** Only requests for this model; omitted means every model. */
  readonly model?: string
  /**
   * Only requests dispatched at or after this instant, in epoch milliseconds;
   * omitted means the whole retained history.
   *
   * An instant rather than a range name, because the ranges a reader picks are
   * calendar-aligned in their own timezone: "today" begins at the browser's local
   * midnight, which the Host cannot know.
   */
  readonly since?: number
  /**
   * Only requests dispatched before this instant, in epoch milliseconds;
   * omitted means no upper limit.
   *
   * An exclusive upper bound is needed by a range that is a closed calendar day
   * ("yesterday"): a lower bound alone would let today's requests in.
   */
  readonly until?: number
}

/** Query one page of the listing. */
export interface RequestStatsQuery extends RequestStatsFilter {
  /** Maximum rows to return; the Host clamps this to its own ceiling. */
  readonly limit?: number
  /** Rows to skip from the newest end of the matching set. */
  readonly offset?: number
}

/** The document `GET .../prices` answers with, and what a write returns. */
export interface RequestPriceDocument {
  /** The stored price table. */
  readonly prices: RequestPriceTable
  /** Currency the table is denominated in. */
  readonly currency: RequestCurrency
}

/** Price-table write body. */
export interface RequestPriceWrite {
  /** Complete replacement table; an empty row removes the route's price. */
  readonly prices: RequestPriceTable
}

/** Absolute path of the request-stats routes below the shared `/api` channel. */
export const REQUEST_STATS_PATH = '/api/request-stats'

/** Path of the listing route. */
export const REQUEST_STATS_LISTING_PATH = `${REQUEST_STATS_PATH}/requests`

/** Path of the price-table route. */
export const REQUEST_STATS_PRICE_PATH = `${REQUEST_STATS_PATH}/prices`

/** Smallest price a row may carry; zero is a real price, a negative one is not. */
export const MIN_PRICE = 0

/** Largest price a row may carry, per million tokens; guards a typed-in extra digit. */
export const MAX_PRICE = 1_000_000

/**
 * Build the price-table key for one route.
 * @param provider - provider route id.
 * @param model - provider model id.
 * @returns the key both the Host and the page use.
 */
export function priceKey(provider: string, model: string): string {
  return `${provider}/${model}`
}

/** Which token bucket a price field bills. */
const PRICE_BUCKET: Readonly<Record<keyof RequestPriceRow, keyof RequestTokenCounts>> = {
  input: 'input',
  cacheRead: 'cacheRead',
  cacheWrite: 'cacheWrite',
  output: 'output',
}

/**
 * Price one recorded request under a table.
 *
 * A bucket the request used but the row does not price makes the whole amount
 * `incomplete` instead of quietly understating the bill: a reader comparing
 * routes must not read a partial sum as the total.
 * @param record - the recorded request.
 * @param prices - current price table.
 * @returns the billing decision the page renders.
 */
export function costOf(record: RequestRecord, prices: RequestPriceTable): RequestCost {
  const tokens = record.tokens
  if (tokens === undefined) return { kind: 'no-tokens' }
  const row = prices[priceKey(record.provider, record.model)]
  if (row === undefined) return { kind: 'unpriced' }
  const missing: (keyof RequestPriceRow)[] = []
  let amount = 0
  for (const [field, bucket] of Object.entries(PRICE_BUCKET) as [keyof RequestPriceRow, keyof RequestTokenCounts][]) {
    const count = tokens[bucket]
    if (count <= 0) continue
    const price = row[field]
    if (price === undefined) {
      missing.push(field)
      continue
    }
    amount += (count / 1_000_000) * price
  }
  return missing.length > 0 ? { kind: 'incomplete', missing } : { kind: 'priced', amount }
}

/** A token count the caller may accumulate into. */
export type MutableTokens = { -readonly [K in keyof RequestTokenCounts]: RequestTokenCounts[K] }

/** An all-zero token count, safe to accumulate into. */
export function emptyTokens(): MutableTokens {
  return { cacheRead: 0, cacheWrite: 0, input: 0, output: 0 }
}

/**
 * Symbols whose meaning is conventional enough to print without the code.
 *
 * A code missing here is not an error: the amount is prefixed with the code
 * itself, which is unambiguous where a made-up symbol would not be.
 */
const CURRENCY_SYMBOLS: Readonly<Record<string, string>> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  CNY: '¥',
  JPY: '¥',
  KRW: '₩',
  INR: '₹',
  RUB: '₽',
  BRL: 'R$',
  AUD: 'A$',
  CAD: 'C$',
}

/**
 * Resolve the currency a deployment configured.
 *
 * The code is normalized to upper case and the symbol follows from it, so the
 * two can never disagree: a config naming one currency cannot print another's
 * sign. Anything outside three or four letters is not a currency code and falls
 * back to the default rather than prefixing every amount with junk.
 * @param code - configured currency code; absent when a caller built its config by hand.
 * @returns the code to state and the symbol to print.
 */
export function resolveCurrency(code: string | undefined): RequestCurrency {
  const normalized = (code ?? '').trim().toUpperCase()
  if (!/^[A-Z]{3,4}$/u.test(normalized)) return { symbol: '$', code: 'USD' }
  return { symbol: CURRENCY_SYMBOLS[normalized] ?? normalized, code: normalized }
}
