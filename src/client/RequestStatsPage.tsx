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
import { priceKey } from '../types.ts'
import type {
  RequestPriceRow, RequestPriceTable, RequestRecord, RequestStatsListing, RequestStatsRow, RequestStatsTotals,
} from '../types.ts'
import { fetchListing, savePrices } from './request.ts'
import { cacheHitRate, formatClock, formatCost, formatDate, formatDuration, formatTokenCount, formatTokens, formatThroughput } from './format.ts'
import { css } from './styles.ts'

/** Row counts the reader can choose between. */
const PAGE_SIZES = [10, 20, 50] as const

/** Rows per page before the reader picks another size. */
const DEFAULT_PAGE_SIZE = 20

/** Relaxed poll interval while the page is open, in milliseconds. */
const POLL_INTERVAL_MS = 5_000

/** The page's translate function. */
type Translate = TranslateNS<'requestStats'>

/** Props of the page body: the section's owner share plus the framework `t` seat. */
export type RequestStatsProps = PropsLocale<'requestStats'>

/** One page-load outcome. */
type LoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly listing: RequestStatsListing }
  | { readonly kind: 'failed'; readonly message: string }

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
 * @param props - the row's record, its derived cost, and the translate face.
 * @returns the amount, or why no amount exists.
 */
function CostCell({ row, t }: { row: RequestStatsRow; t: Translate }): ReactNode {
  const cost = row.cost
  switch (cost.kind) {
    case 'priced':
      return <span className={css.cost} title={formatCost(cost.amount)}>{formatCost(cost.amount)}</span>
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
    </div>
  )
}

/**
 * Render the aggregate figures above the table.
 * @param props - totals plus the translate face.
 * @returns the statistic cards.
 */
function Totals({ totals, stored, t }: { totals: RequestStatsTotals; stored: number; t: Translate }): ReactNode {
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
        <span className={css.statLabel}>{t('stats.cost')}</span>
        <span className={css.statValue}>{formatCost(totals.cost)}</span>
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
 * Render the price editor: one row per route the recorder has seen.
 * @param props - routes, the current table, the save callback, and the translate face.
 * @returns the editor block.
 */
function PriceEditor({
  routes, prices, busy, notice, onChange, onSave, onClear, t,
}: {
  routes: readonly string[]
  prices: RequestPriceTable
  busy: boolean
  notice: 'saved' | 'failed' | undefined
  onChange: (key: string, field: keyof RequestPriceRow, value: string) => void
  onSave: () => void
  onClear: (key: string) => void
  t: Translate
}): ReactNode {
  const fields: readonly (keyof RequestPriceRow)[] = ['input', 'cacheRead', 'cacheWrite', 'output']
  // Collapsed by default: the table is what the page is for, and an open price
  // editor pushes it below the fold. `<details>` keeps the disclosure keyboard
  // accessible without state of its own; the page already has plenty.
  return (
    <details className={css.prices}>
      <summary className={css.pricesSummary}>
        <span className={css.pricesTitle}>{t('prices.title')}</span>
        <span className={css.pricesHint}>{t('prices.description')}</span>
      </summary>
      <div className={css.pricesBody}>
        {routes.length === 0
          ? <p className={css.empty}>{t('prices.empty')}</p>
          : routes.map(key => (
            <div key={key} className={css.priceRow}>
              <span className={css.priceRoute} title={key}>{key}</span>
              {fields.map(field => (
                <label key={field} className={css.priceField}>
                  <span className={css.priceLabel}>{t(`prices.${field}`)}</span>
                  <input
                    className={css.priceInput}
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    value={prices[key]?.[field] ?? ''}
                    onChange={(event) => { onChange(key, field, event.target.value) }}
                  />
                </label>
              ))}
              <button
                type="button"
                className={css.pagerButton}
                onClick={() => { onClear(key) }}
              >
                {t('prices.remove')}
              </button>
            </div>
          ))}
        <div className={css.toolbar}>
          <button type="button" className={css.button} disabled={busy || routes.length === 0} onClick={onSave}>
            {busy ? t('prices.saving') : t('prices.save')}
          </button>
          {notice === 'saved' ? <span className={css.pricesSaved}>{t('prices.saved')}</span> : null}
          {notice === 'failed' ? <span className={css.error}>{t('prices.failed')}</span> : null}
        </div>
      </div>
    </details>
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
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE)
  const [provider, setProvider] = useState('')
  const [model, setModel] = useState('')
  const [draft, setDraft] = useState<RequestPriceTable>({})
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<'saved' | 'failed' | undefined>(undefined)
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
    try {
      const listing = await fetchListing({
        limit: pageSize,
        offset: nextOffset,
        ...provider === '' ? {} : { provider },
        ...model === '' ? {} : { model },
      })
      if (generation !== sequence.current) return
      setState({ kind: 'ready', listing })
      // The Host's table is authoritative: a save elsewhere must not leave this
      // page editing a stale copy.
      setDraft(listing.prices)
    } catch (error) {
      if (generation !== sequence.current) return
      setState({ kind: 'failed', message: error instanceof Error ? error.message : String(error) })
    }
  }, [pageSize, provider, model])

  useEffect(() => {
    void load(offset)
  }, [load, offset])

  useEffect(() => {
    const timer = setInterval(() => { void load(offset) }, POLL_INTERVAL_MS)
    return () => { clearInterval(timer) }
  }, [load, offset])

  const listing = state.kind === 'ready' ? state.listing : undefined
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
  // Priced routes come from the whole history, not from the current page: a
  // model whose requests fell on another page would otherwise have no row to
  // type a price into, and could never be priced at all.
  const routes = useMemo(() => {
    const seen = new Set<string>()
    for (const route of knownRoutes) seen.add(priceKey(route.provider, route.model))
    for (const key of Object.keys(draft)) seen.add(key)
    return [...seen].sort()
  }, [knownRoutes, draft])

  const pages = listing === undefined ? 1 : Math.max(1, Math.ceil(listing.stored / pageSize))
  const page = Math.floor(offset / pageSize) + 1

  const changePrice = useCallback((key: string, field: keyof RequestPriceRow, value: string): void => {
    setNotice(undefined)
    setDraft((current) => {
      const next: Record<string, RequestPriceRow> = { ...current }
      const row: Record<string, number> = { ...(next[key] ?? {}) }
      const parsed = Number.parseFloat(value)
      if (value.trim() === '' || !Number.isFinite(parsed)) delete row[field]
      else row[field] = parsed
      if (Object.keys(row).length === 0) delete next[key]
      else next[key] = row
      return next
    })
  }, [])

  const clearPrice = useCallback((key: string): void => {
    setNotice(undefined)
    setDraft((current) => {
      const next: Record<string, RequestPriceRow> = { ...current }
      delete next[key]
      return next
    })
  }, [])

  const save = useCallback(async (): Promise<void> => {
    setSaving(true)
    setNotice(undefined)
    try {
      const stored = await savePrices(draft)
      setDraft(stored)
      setNotice('saved')
      // Re-read so every row reprices against what the Host actually stored.
      await load(offset)
    } catch {
      setNotice('failed')
    } finally {
      setSaving(false)
    }
  }, [draft, load, offset])

  return (
    <div className={css.page}>
      <header className={css.head}>
        <p className={css.description}>{t('description')}</p>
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

      {listing !== undefined
        ? (
          <>
            <Totals totals={listing.totals} stored={listing.stored} t={t} />

            <PriceEditor
              routes={routes}
              prices={draft}
              busy={saving}
              notice={notice}
              onChange={changePrice}
              onSave={() => { void save() }}
              onClear={clearPrice}
              t={t}
            />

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
                        <th>{t('column.cost')}</th>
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
                            </div>
                          </td>
                          <td><TokenCell record={row} t={t} /></td>
                          <td><CostCell row={row} t={t} /></td>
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

