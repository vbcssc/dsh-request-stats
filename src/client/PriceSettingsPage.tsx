/**
 * The price settings page: one collapsible group per provider, holding that
 * provider's models.
 *
 * It stands apart from the statistics view because pricing is a configuration
 * act, not a reading act: a reader checks the table, an owner sets rates. Grouping
 * by provider keeps a long history's route list navigable — one provider with a
 * dozen models stays one closed line until it is opened.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { fetchPrices, savePrices } from './request.ts'
import { css } from './styles.ts'
import { priceKey } from '../types.ts'
import type { RequestCurrency, RequestPriceRow, RequestPriceTable, RequestStatsRoute } from '../types.ts'

/**
 * Every price dimension, in the order the table shows them: the two per-token
 * rates a reader thinks in first, then the cache dimensions that discount them.
 */
const FIELDS: readonly (keyof RequestPriceRow)[] = ['input', 'output', 'cacheRead', 'cacheWrite']

/** What the page knows while it loads. */
type LoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'ready'; readonly routes: readonly RequestStatsRoute[]; readonly currency: RequestCurrency }

/** One provider's worth of routes, with the models it served. */
interface ProviderGroup {
  readonly provider: string
  readonly models: readonly string[]
  /** How many stored requests this provider accounts for, across its models. */
  readonly count: number
  /**
   * The provider is configured but its catalog advertised no model names, so
   * there is nothing to price by model. It is listed anyway: seeing the provider
   * with an explanation beats having it silently absent.
   */
  readonly modelsUnknown: boolean
}

/**
 * Group the route list by provider, busiest provider first.
 * @param routes - every route in the stored history.
 * @returns the groups in descending request count.
 */
function groupByProvider(routes: readonly RequestStatsRoute[]): ProviderGroup[] {
  const groups = new Map<string, { models: string[]; count: number; modelsUnknown: boolean }>()
  for (const route of routes) {
    const existing = groups.get(route.provider)
    // An empty model id is the Host's way of naming a provider whose catalog it
    // could not enumerate; it is not a model to price.
    const unnamed = route.model === ''
    if (existing === undefined) {
      groups.set(route.provider, { models: unnamed ? [] : [route.model], count: route.count, modelsUnknown: unnamed })
    } else {
      if (!unnamed) existing.models.push(route.model)
      existing.count += route.count
      existing.modelsUnknown = existing.modelsUnknown || (unnamed && existing.models.length === 0)
    }
  }
  return [...groups.entries()]
    .map(([provider, group]) => ({
      provider,
      models: group.models.sort(),
      count: group.count,
      modelsUnknown: group.modelsUnknown,
    }))
    .sort((left, right) => right.count - left.count || left.provider.localeCompare(right.provider))
}

/**
 * The price settings page body.
 * @param props - injected translate face.
 * @returns the page.
 */
export function PriceSettingsPage({ t }: PropsLocale<'requestStats'>): ReactNode {
  const [state, setState] = useState<LoadState>({ kind: 'loading' })
  const [draft, setDraft] = useState<RequestPriceTable>({})
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<'saved' | 'failed' | undefined>(undefined)
  const sequence = useRef(0)

  const load = useCallback(async (): Promise<void> => {
    const generation = sequence.current + 1
    sequence.current = generation
    try {
      const document = await fetchPrices()
      if (generation !== sequence.current) return
      setState({ kind: 'ready', routes: document.routes, currency: document.currency })
      // The Host's table is authoritative: a save elsewhere must not leave this
      // page editing a stale copy.
      setDraft(document.prices)
    } catch (error) {
      if (generation !== sequence.current) return
      setState({ kind: 'failed', message: error instanceof Error ? error.message : String(error) })
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const groups = useMemo(
    () => groupByProvider(state.kind === 'ready' ? state.routes : []),
    [state],
  )

  const change = useCallback((key: string, field: keyof RequestPriceRow, value: string): void => {
    setNotice(undefined)
    setDraft((current) => {
      const next: Record<string, RequestPriceRow> = { ...current }
      const row: Record<string, number> = { ...(next[key] ?? {}) }
      const parsed = Number.parseFloat(value)
      // An empty or unusable field drops the dimension rather than guessing a
      // number: a blank rate means unpriced, which the listing reports as such.
      if (value.trim() === '' || !Number.isFinite(parsed)) delete row[field]
      else row[field] = parsed
      if (Object.keys(row).length === 0) delete next[key]
      else next[key] = row
      return next
    })
  }, [])

  const clear = useCallback((key: string): void => {
    setNotice(undefined)
    setDraft((current) => {
      const next: Record<string, RequestPriceRow> = { ...current }
      delete next[key]
      return next
    })
  }, [])

  const save = useCallback(async (): Promise<void> => {
    setSaving(true)
    try {
      const stored = await savePrices(draft)
      setDraft(stored)
      setNotice('saved')
    } catch {
      setNotice('failed')
    } finally {
      setSaving(false)
    }
  }, [draft])

  return (
    <div className={css.pricingPage}>
      <header className={css.head}>
        <p className={css.description}>
          {t('prices.description', { currency: state.kind === 'ready' ? state.currency.code : '?' })}
        </p>
      </header>

      {state.kind === 'loading' ? <p className={css.empty}>{t('loading')}</p> : null}
      {state.kind === 'failed' ? <p className={css.error}>{state.message}</p> : null}

      {state.kind === 'ready'
        ? (groups.length === 0
          ? <p className={css.empty}>{t('prices.empty')}</p>
          : (
            <>
              {groups.map(group => (
                <details key={group.provider} className={css.providerGroup}>
                  <summary className={css.providerSummary}>
                    <span className={css.providerName}>{group.provider}</span>
                    <span className={css.providerCount}>
                      {group.modelsUnknown
                        ? t('prices.providerUnknown')
                        : t('prices.providerModels', { count: String(group.models.length) })}
                    </span>
                  </summary>
                  <div className={css.providerBody}>
                    {group.modelsUnknown
                      ? <p className={css.empty}>{t('prices.providerUnknownHint')}</p>
                      : null}
                    {group.models.map(model => {
                      const key = priceKey(group.provider, model)
                      return (
                        <div key={key} className={css.priceRow}>
                          <span className={css.priceRoute} title={key}>{model}</span>
                          <div className={css.priceFields}>
                            {FIELDS.map(field => (
                              <label key={field} className={css.priceField}>
                                <span className={css.priceLabel}>{t(`prices.${field}`)}</span>
                                <input
                                  className={css.priceInput}
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  inputMode="decimal"
                                  value={draft[key]?.[field] ?? ''}
                                  onChange={(event) => { change(key, field, event.target.value) }}
                                />
                              </label>
                            ))}
                            <button
                              type="button"
                              className={css.pagerButton}
                              onClick={() => { clear(key) }}
                            >
                              {t('prices.remove')}
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </details>
              ))}
              <div className={css.toolbar}>
                <button type="button" className={css.button} disabled={saving} onClick={() => { void save() }}>
                  {saving ? t('prices.saving') : t('prices.save')}
                </button>
                {notice === 'saved' ? <span className={css.pricesSaved}>{t('prices.saved')}</span> : null}
                {notice === 'failed' ? <span className={css.error}>{t('prices.failed')}</span> : null}
              </div>
            </>
          ))
        : null}
    </div>
  )
}
