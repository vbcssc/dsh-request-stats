/**
 * The request statistics settings page.
 *
 * Three parts, top to bottom: aggregate figures over everything the Host
 * records, one row per request in reverse chronological order, and the unit
 * price editor that bills those rows. The page polls the listing rather than
 * subscribing to a Host event, because the recorder lives on the Host and the
 * page is only open while a reader is looking at it.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { PropsLocale, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type {
  RequestCurrency, RequestRecord, RequestStatsListing, RequestStatsRow, RequestStatsTotals,
} from '../types.ts'
import { fetchListing } from './request.ts'
import { RANGE_OPTIONS, customRangeBounds, isRangeId, periodIgnored, rangeBounds } from './ranges.ts'
import type { CustomRangeProblem, CustomRangeResolution, RangeId } from './ranges.ts'
import type { RequestStatsKey } from './locales.ts'
import { PAGE_SIZES, readRequestStatsView, writeRequestStatsView } from './viewState.ts'
import { cacheHitRate, formatClock, formatCost, formatDate, formatDuration, formatTokenCount, formatTokens, formatThroughput } from './format.ts'
import { css } from './styles.ts'

/** Locale key for each range's option label; exhaustive over the range set. */
const RANGE_LABELS: Readonly<Record<RangeId, RequestStatsKey>> = {
  all: 'range.all',
  hour: 'range.hour',
  day: 'range.day',
  week: 'range.week',
  month: 'range.month',
  today: 'range.today',
  yesterday: 'range.yesterday',
  thisWeek: 'range.thisWeek',
  thisMonth: 'range.thisMonth',
  custom: 'range.custom',
}

/** Relaxed poll interval while the page is open, in milliseconds. */
const POLL_INTERVAL_MS = 5_000

/** The page's translate function. */
type Translate = TranslateNS<'requestStats'>

/** Props of the page body: the section's owner share plus the framework `t` seat. */
export type RequestStatsProps = PropsLocale<'requestStats'>

/** One page-load outcome. */
type LoadState =
  | { readonly kind: 'loading' }
  | {
    readonly kind: 'ready'
    readonly listing: RequestStatsListing
    /**
     * Whether the response answered a period it did not apply.
     *
     * Decided by the load that produced this listing, not at render time: the
     * range state changes the moment the reader picks, while the listing still
     * belongs to the previous request, so comparing the two would report a stale
     * Host for as long as the new response is in flight.
     */
    readonly rangeIgnored: boolean
  }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'invalid-range'; readonly problem: CustomRangeProblem }

/**
 * Render one row's token column: the three input buckets and the output count.
 * @param props - the row's record and translate face.
 * @returns the four lines, or the no-usage note.
 */
function TokenCell({ record, t }: { record: RequestRecord; t: Translate }): ReactNode {
  const tokens = record.tokens
  if (tokens === undefined) return <span className={css.muted}>{t('cost.noTokens')}</span>
  const total = tokens.input + tokens.cacheRead + tokens.cacheWrite + tokens.output
  const hitRate = cacheHitRate(tokens)
  // Named labels rather than arrows: an arrow needed a legend, and the reader
  // could not tell which of the three figures was the cache read. The label
  // column is fixed-width so the five numbers line up down the page.
  return (
    <div className={css.tokens}>
      <TokenRow label={t('tokens.input')} value={tokens.input} title={formatTokens(tokens.input)} />
      <TokenRow label={t('tokens.output')} value={tokens.output} title={formatTokens(tokens.output)} />
      <TokenRow label={t('tokens.cacheRead')} value={tokens.cacheRead} title={formatTokens(tokens.cacheRead)}>
        {hitRate === undefined
          ? undefined
          : <span className={css.tokenShare}>{t('tokens.hitShare', { share: `${hitRate.toFixed(1)}%` })}</span>}
      </TokenRow>
      {tokens.cacheWrite === 0
        ? null
        : <TokenRow label={t('tokens.cacheWrite')} value={tokens.cacheWrite} title={formatTokens(tokens.cacheWrite)} muted />}
      <TokenRow label={t('tokens.total')} value={total} title={formatTokens(total)} muted />
    </div>
  )
}

/**
 * Render one labelled token figure.
 * @param props - the label, the count, the exact-count tooltip, and an optional
 * trailing element such as the cache hit share.
 * @returns the label-and-value line.
 */
function TokenRow(
  { label, value, title, muted = false, children }: {
    label: string
    value: number
    title: string
    muted?: boolean
    children?: ReactNode
  },
): ReactNode {
  return (
    <div className={css.tokenLine} title={`${label}: ${title}`}>
      <span className={css.tokenLabel}>{label}</span>
      <span className={muted ? css.tokenTotal : css.tokenValue}>{formatTokenCount(value)}</span>
      {children}
    </div>
  )
}

/**
 * Render one row's cost cell.
 * @param props - the row's record, its derived cost, the currency symbol, and the translate face.
 * @returns the amount, or why no amount exists.
 */
function CostCell({ row, symbol, t }: { row: RequestStatsRow; symbol: string; t: Translate }): ReactNode {
  const cost = row.cost
  switch (cost.kind) {
    case 'priced':
      return <span className={css.cost} title={formatCost(cost.amount, symbol)}>{formatCost(cost.amount, symbol)}</span>
    case 'incomplete':
      return <span className={css.warn} title={t('prices.description')}>{t('cost.incomplete')}</span>
    case 'no-tokens':
      return <span className={css.muted}>—</span>
    case 'unpriced':
      return <span className={css.muted} title={t('cost.hint')}>{t('cost.unpriced')}</span>
    default:
      return <span className={css.muted}>—</span>
  }
}

/**
 * Render one row's latency column: first token, total time, output throughput.
 * @param props - the row's record and the translate face.
 * @returns the measured lines.
 */
function LatencyCell({ record, t }: { record: RequestRecord; t: Translate }): ReactNode {
  return (
    <div className={css.latency}>
      <div className={css.latencyLine}>
        <span className={css.latencyMark} aria-hidden="true">│</span>
        <span className={css.muted}>{t('latency.firstToken')}</span>
        <span className={css.latencyValue}>{record.firstTokenMs === undefined ? '—' : formatDuration(record.firstTokenMs)}</span>
      </div>
      <div className={css.latencyLine}>
        <span className={css.latencyMark} aria-hidden="true">⏱</span>
        <span className={css.muted}>{t('latency.total')}</span>
        <span className={css.latencyValue}>{formatDuration(record.totalMs)}</span>
      </div>
      <div className={css.latencyLine}>
        <span className={css.latencyMark} aria-hidden="true">⚡</span>
        <span className={css.muted}>{t('latency.tps')}</span>
        <span className={css.latencyNote}>{record.outputTps === undefined ? '—' : formatThroughput(record.outputTps)}</span>
      </div>
      <div className={css.latencyLine}>
        <span className={css.latencyMark} aria-hidden="true">Σ</span>
        <span className={css.muted}>{t('latency.endToEndTps')}</span>
        <span className={css.latencyNote}>
          {record.endToEndTps === undefined ? '—' : formatThroughput(record.endToEndTps)}
        </span>
      </div>
    </div>
  )
}

/**
 * Render the aggregate figures above the table.
 * @param props - totals plus the translate face.
 * @returns the statistic cards.
 */
function Totals({ totals, stored, currency, t }: { totals: RequestStatsTotals; stored: number; currency: RequestCurrency; t: Translate }): ReactNode {
  const tokenTotal = totals.tokens.input + totals.tokens.cacheRead + totals.tokens.cacheWrite + totals.tokens.output
  // Every prompt token is either read from the provider cache, written into it,
  // or billed at the full input rate. The rate is the share of that whole the
  // cache served, which is the figure that explains a low bill on a long
  // conversation.
  const hitRate = cacheHitRate(totals.tokens)
  return (
    <div className={css.stats}>
      <div className={css.stat}>
        <span className={css.statLabel}>{t('stats.requests')}</span>
        <span className={css.statValue}>{formatTokens(totals.requests)}</span>
        <span className={css.statNote}>{t('stats.outcomes', {
          ok: formatTokens(totals.succeeded),
          failed: formatTokens(totals.failed),
          aborted: formatTokens(totals.aborted),
        })}</span>
      </div>
      <div className={css.stat}>
        <span className={css.statLabel}>{t('stats.tokens')}</span>
        <span className={css.statValue}>{formatTokenCount(tokenTotal)}</span>
        <span className={css.statNote}>
          {t('tokens.input')} {formatTokenCount(totals.tokens.input)}
          {' · '}{t('tokens.output')} {formatTokenCount(totals.tokens.output)}
          {' · '}{t('tokens.cacheRead')} {formatTokenCount(totals.tokens.cacheRead)}
        </span>
      </div>
      <div className={css.stat}>
        <span className={css.statLabel}>{t('stats.cacheHitRate')}</span>
        <span className={css.statValue}>
          {hitRate === undefined ? '—' : `${hitRate.toFixed(1)}%`}
        </span>
        <span className={css.statNote}>
          {hitRate === undefined
            ? t('stats.cacheHitNone')
            : t('stats.cacheHitNote', {
              hit: formatTokenCount(totals.tokens.cacheRead),
              miss: formatTokenCount(totals.tokens.input),
            })}
        </span>
      </div>
      <div className={css.stat}>
        <span className={css.statLabel}>{t('stats.costCurrency', { currency: currency.code })}</span>
        <span className={css.statValue}>{formatCost(totals.cost, currency.symbol)}</span>
        <span className={css.statNote}>
          {totals.unpricedRequests === 0
            ? t('stats.stored') + ' ' + formatTokens(stored)
            : t('stats.coverage', { count: formatTokens(totals.unpricedRequests) })}
        </span>
      </div>
    </div>
  )
}

/**
 * The request statistics page body.
 * @param props - injected translate face plus the section's `close`.
 * @returns the page.
 */
export function RequestStatsPage({ t }: RequestStatsProps): ReactNode {
  const [state, setState] = useState<LoadState>({ kind: 'loading' })
  const [offset, setOffset] = useState(0)
  const [initialView] = useState(readRequestStatsView)
  const [pageSize, setPageSize] = useState<number>(initialView.pageSize)
  const [provider, setProvider] = useState(initialView.provider)
  const [model, setModel] = useState(initialView.model)
  const [range, setRange] = useState<RangeId>(initialView.range)
  const [customFrom, setCustomFrom] = useState(initialView.customFrom)
  const [customTo, setCustomTo] = useState(initialView.customTo)
  const sequence = useRef(0)
  // A filter or page-size edit changes which rows a page offset addresses, so
  // the old offset can point past the end. Returning to the first page on the
  // same commit keeps the table from showing "no rows" while the pager still
  // claims a later page.
  const applyView = useCallback((next: () => void): void => {
    next()
    setOffset(0)
  }, [])

  const load = useCallback(async (nextOffset: number): Promise<void> => {
    const generation = sequence.current + 1
    sequence.current = generation
    // Resolved per load rather than once per choice: a rolling window has to keep
    // ending at the moment the figures were fetched, or it would freeze at the
    // instant the reader picked it.
    const resolved: CustomRangeResolution = range === 'custom'
      ? customRangeBounds({ from: customFrom, to: customTo })
      : { kind: 'bounds', bounds: rangeBounds(range, new Date()) }
    if (resolved.kind === 'invalid') {
      setState({ kind: 'invalid-range', problem: resolved.problem })
      return
    }
    const bounds = resolved.bounds
    try {
      const listing = await fetchListing({
        limit: pageSize,
        offset: nextOffset,
        ...provider === '' ? {} : { provider },
        ...model === '' ? {} : { model },
        ...bounds.since === undefined ? {} : { since: bounds.since },
        ...bounds.until === undefined ? {} : { until: bounds.until },
      })
      if (generation !== sequence.current) return
      setState({ kind: 'ready', listing, rangeIgnored: periodIgnored(bounds.since, listing.appliedSince) })
    } catch (error) {
      if (generation !== sequence.current) return
      setState({ kind: 'failed', message: error instanceof Error ? error.message : String(error) })
    }
  }, [pageSize, provider, model, range, customFrom, customTo])

  useEffect(() => {
    void load(offset)
  }, [load, offset])

  useEffect(() => {
    const timer = setInterval(() => { void load(offset) }, POLL_INTERVAL_MS)
    return () => { clearInterval(timer) }
  }, [load, offset])

  useEffect(() => {
    writeRequestStatsView({ range, provider, model, pageSize, customFrom, customTo })
  }, [range, provider, model, pageSize, customFrom, customTo])

  const listing = state.kind === 'ready' ? state.listing : undefined
  // No currency before the first listing arrives; the header states that rather
  // than assuming one.
  const currency = listing?.currency ?? { symbol: '', code: '?' }

  const rows = listing?.rows ?? []
  const knownRoutes = listing?.routes ?? []
  const providers = useMemo(
    () => [...new Set(knownRoutes.map(route => route.provider))].sort(),
    [knownRoutes],
  )
  // Narrowing to one provider leaves only the models it actually serves, which
  // is what stops the second control from offering a combination that has no
  // matching request.
  const models = useMemo(
    () => [...new Set(
      knownRoutes.filter(route => provider === '' || route.provider === provider).map(route => route.model),
    )].sort(),
    [knownRoutes, provider],
  )
  const pages = listing === undefined ? 1 : Math.max(1, Math.ceil(listing.stored / pageSize))
  const page = Math.floor(offset / pageSize) + 1

  return (
    <div className={css.page}>
      <header className={css.head}>
        <p className={css.description}>{t('description')}</p>
        {/* Above the figures rather than beside the table: the range decides what
            every card below it counts, so it has to be read before them. */}
        <div className={css.rangeControl}>
          <label className={css.rangeSelect}>
            <span className={css.filterLabel}>{t('filter.range')}</span>
            <select
              className={css.select}
              value={range}
              onChange={(event) => {
                const next = event.target.value
                if (isRangeId(next)) applyView(() => { setRange(next) })
              }}
            >
              {RANGE_OPTIONS.map(option => (
                <option key={option.id} value={option.id}>{t(RANGE_LABELS[option.id])}</option>
              ))}
            </select>
          </label>
          {range === 'custom'
            ? (
              <div className={css.rangeCustom} title={t('range.customHint')}>
                <label className={css.filter}>
                  <span className={css.filterLabel}>{t('filter.rangeFrom')}</span>
                  <input
                    type="datetime-local"
                    className={css.rangeInput}
                    step={60}
                    value={customFrom}
                    onChange={(event) => {
                      const next = event.target.value
                      applyView(() => { setCustomFrom(next) })
                    }}
                  />
                </label>
                <label className={css.filter}>
                  <span className={css.filterLabel}>{t('filter.rangeTo')}</span>
                  <input
                    type="datetime-local"
                    className={css.rangeInput}
                    step={60}
                    value={customTo}
                    onChange={(event) => {
                      const next = event.target.value
                      applyView(() => { setCustomTo(next) })
                    }}
                  />
                </label>
              </div>
            )
            : null}
        </div>
      </header>

      {state.kind === 'loading' ? <p className={css.empty}>{t('loading')}</p> : null}
      {state.kind === 'failed'
        ? (
          <p className={css.error}>
            {t('failed')}：{state.message}
            <button type="button" className={css.pagerButton} onClick={() => { void load(offset) }}>
              {t('retry')}
            </button>
          </p>
        )
        : null}

      {state.kind === 'invalid-range'
        ? (
          <p className={css.warn}>
            {t(state.problem === 'order' ? 'range.customOrder' : 'range.customFormat')}
          </p>
        )
        : null}
      {state.kind === 'ready' && state.rangeIgnored ? <p className={css.warn}>{t('range.hostStale')}</p> : null}
      {listing !== undefined
        ? (
          <>
            <Totals totals={listing.totals} stored={listing.stored} currency={listing.currency} t={t} />

            <div className={css.toolbar}>
              <label className={css.filter}>
                <span className={css.filterLabel}>{t('filter.provider')}</span>
                <select
                  className={css.select}
                  value={provider}
                  onChange={(event) => {
                    const next = event.target.value
                    applyView(() => {
                      setProvider(next)
                      // A model belongs to one provider, so keeping it would
                      // silently intersect to nothing after the provider changes.
                      setModel('')
                    })
                  }}
                >
                  <option value="">{t('filter.anyProvider')}</option>
                  {providers.map(option => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
              <label className={css.filter}>
                <span className={css.filterLabel}>{t('filter.model')}</span>
                <select
                  className={css.select}
                  value={model}
                  onChange={(event) => {
                    const next = event.target.value
                    applyView(() => { setModel(next) })
                  }}
                >
                  <option value="">{t('filter.anyModel')}</option>
                  {models.map(option => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
              <span className={css.toolbarSpacer} />
              <label className={css.filter}>
                <span className={css.filterLabel}>{t('filter.pageSize')}</span>
                <select
                  className={css.select}
                  value={String(pageSize)}
                  onChange={(event) => {
                    const next = Number.parseInt(event.target.value, 10)
                    applyView(() => { setPageSize(next) })
                  }}
                >
                  {PAGE_SIZES.map(size => (
                    <option key={size} value={String(size)}>{t('filter.pageSizeOption', { count: String(size) })}</option>
                  ))}
                </select>
              </label>
              <button type="button" className={css.pagerButton} onClick={() => { void load(offset) }}>
                {t('refresh')}
              </button>
            </div>

            {rows.length === 0
              ? <p className={css.empty}>{t('empty')}</p>
              : (
                <div className={css.tableWrap}>
                  <table className={css.table}>
                    <thead>
                      <tr>
                        <th>{t('column.model')}</th>
                        <th>{t('column.tokens')}</th>
                        <th>{t('column.costCurrency', { currency: currency.code })}</th>
                        <th>{t('column.latency')}</th>
                        <th>{t('column.time')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(row => (
                        <tr key={row.id} className={css.row}>
                          <td>
                            <div className={css.model}>
                              <span className={css.modelName}>{row.model}</span>
                              <span className={css.modelRoute}>{row.provider}</span>
                              {row.responseModel === undefined
                                ? null
                                : <span className={css.modelRoute}>{t('model.upstream', { model: row.responseModel })}</span>}
                            </div>
                          </td>
                          <td><TokenCell record={row} t={t} /></td>
                          <td><CostCell row={row} symbol={currency.symbol} t={t} /></td>
                          <td><LatencyCell record={row} t={t} /></td>
                          <td>
                            <div className={css.time}>
                              <span className={css.timeLine}>{formatDate(row.time)}</span>
                              <span className={css.timeLine}>{formatClock(row.time)}</span>
                              {row.outcome === 'ok'
                                ? null
                                : (
                                  <span className={row.outcome === 'error' ? css.error : css.warn}>
                                    {t(`outcome.${row.outcome}`)}
                                    {row.errorCode === undefined ? '' : ` · ${row.errorCode}`}
                                  </span>
                                )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

            <div className={css.pager}>
              <span className={css.pagerLabel}>{t('page.position', { page, pages })}</span>
              <button
                type="button"
                className={css.pagerButton}
                disabled={offset === 0}
                onClick={() => { setOffset(Math.max(0, offset - pageSize)) }}
              >
                {t('page.prev')}
              </button>
              <button
                type="button"
                className={css.pagerButton}
                disabled={offset + pageSize >= listing.stored}
                onClick={() => { setOffset(offset + pageSize) }}
              >
                {t('page.next')}
              </button>
            </div>
          </>
        )
        : null}
    </div>
  )
}

