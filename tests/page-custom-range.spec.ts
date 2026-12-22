// @vitest-environment jsdom
/**
 * The custom period controls on the page: the bounds they compute reach the
 * listing request, and an impossible pair is reported without a request.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { RequestStatsPage } from '../src/client/RequestStatsPage.tsx'
import { zh } from '../src/client/locales.ts'
import type { RequestStatsKey } from '../src/client/locales.ts'

const requested: string[] = []

function translate(key: string, params?: Record<string, unknown>): string {
  let text = zh[key as RequestStatsKey] ?? key
  for (const [name, value] of Object.entries(params ?? {})) text = text.replaceAll('{' + name + '}', String(value))
  return text
}

function stubListing(): void {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    requested.push(String(input))
    return new Response(JSON.stringify({
      rows: [],
      totals: {
        requests: 0, unpricedRequests: 0,
        tokens: { cacheRead: 0, cacheWrite: 0, input: 0, output: 0 },
        cost: 0, succeeded: 0, failed: 0, aborted: 0,
      },
      prices: {}, stored: 0, routes: [], currency: { symbol: '$', code: 'USD' },
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  })
}

function lastQuery(): URLSearchParams {
  return new URL(requested.at(-1) ?? '', 'http://localhost').searchParams
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  requested.length = 0
  vi.unstubAllGlobals()
})

describe('custom range on the page', () => {
  it('sends the entered bounds as epoch milliseconds', async () => {
    stubListing()
    render(createElement(RequestStatsPage, { t: translate }))
    await waitFor(() => { expect(requested.length).toBeGreaterThan(0) })

    fireEvent.change(screen.getByLabelText('统计区间'), { target: { value: 'custom' } })
    fireEvent.change(screen.getByLabelText('从'), { target: { value: '2026-12-22T15:00' } })
    fireEvent.change(screen.getByLabelText('到'), { target: { value: '2026-12-22T18:30' } })

    const since = new Date(2026, 11, 22, 15, 0, 0).getTime()
    const until = new Date(2026, 11, 22, 18, 30, 0).getTime()
    await waitFor(() => {
      expect(lastQuery().get('since')).toBe(String(since))
      expect(lastQuery().get('until')).toBe(String(until))
    })
  })

  it('leaves an empty end open', async () => {
    stubListing()
    render(createElement(RequestStatsPage, { t: translate }))
    await waitFor(() => { expect(requested.length).toBeGreaterThan(0) })

    fireEvent.change(screen.getByLabelText('统计区间'), { target: { value: 'custom' } })
    fireEvent.change(screen.getByLabelText('从'), { target: { value: '2026-12-22T15:00' } })

    const since = new Date(2026, 11, 22, 15, 0, 0).getTime()
    await waitFor(() => {
      expect(lastQuery().get('since')).toBe(String(since))
      expect(lastQuery().has('until')).toBe(false)
    })
  })

  it('reports a reversed pair instead of requesting an empty span', async () => {
    stubListing()
    localStorage.setItem('dsh.request-stats.view', JSON.stringify({
      version: 1, range: 'custom', provider: '', model: '', pageSize: 20,
      customFrom: '2026-12-22T15:00', customTo: '2026-12-22T14:00',
    }))
    render(createElement(RequestStatsPage, { t: translate }))

    await waitFor(() => { expect(screen.getByText('截止时间必须晚于起始时间')).toBeTruthy() })
    expect(requested).toEqual([])
  })
})
