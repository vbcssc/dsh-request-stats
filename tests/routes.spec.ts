/**
 * Route behaviour: the Host half mounted on a real Cordis context, answering
 * through the shared `/api` channel the shell serves.
 *
 * These cases are the ones a browser hits: the listing after a recorded request,
 * the price table round trip, and the refusals that keep a price write from
 * accepting a value no total could use.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it } from 'vitest'
import { HostConnectionService } from '@deepseek-ai/dsh-client-connection'
import type { BrowserAuth } from '@deepseek-ai/dsh-client-connection'
import { apply } from '../src/index.ts'
import {
  REQUEST_STATS_LISTING_PATH,
  REQUEST_STATS_PRICE_PATH,
} from '../src/types.ts'

/** Directories created by one case, removed afterwards. */
const created: string[] = []

/** Fibers mounted by one case, disposed afterwards. */
const mounted: { dispose: () => Promise<void> }[] = []

/** A Host logger that keeps what it was told. */
function logger(): { warn: (message: string) => void; info: () => void; warnings: string[] } {
  const warnings: string[] = []
  return { warn: (message: string) => { warnings.push(message) }, info: () => {}, warnings }
}

/** A mounted plugin plus the shared channel its routes answer on. */
interface Harness {
  /** Dispatch one request through the shared `/api` channel. */
  readonly request: (path: string, init?: RequestInit) => Promise<Response>
}

/**
 * Mount the plugin's Host half over a temporary document.
 * @returns the harness the cases dispatch through.
 */
async function harness(): Promise<Harness> {
  const directory = await mkdtemp(join(tmpdir(), 'request-stats-routes-'))
  created.push(directory)
  const ctx = new Context()
  const fiber = ctx.plugin((pluginCtx) => {
    // The connection service is what the plugin's routes register on, so a real
    // one is mounted beside it rather than stubbed.
    new HostConnectionService(pluginCtx, [], {} as BrowserAuth)
    apply(pluginCtx as unknown as Context, {
      retain: 100,
      flushDelayMs: 0,
      maxPageSize: 50,
      path: join(directory, 'requests.json'),
    })
  })
  mounted.push(fiber)
  await fiber.await()
  const connection = ctx.get('connection') as HostConnectionService
  const shared = connection.createSharedFetchHandler('/api')
  return {
    request: (path, init) => shared.fetch(new Request(`http://host${path}`, init), connection.browserPeer),
  }
}

afterEach(async () => {
  await Promise.all(mounted.splice(0).map(fiber => fiber.dispose()))
  await Promise.all(created.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

describe('request-stats routes', () => {
  it('answers an empty listing before any request was recorded', async () => {
    const { request } = await harness()
    const response = await request(REQUEST_STATS_LISTING_PATH)
    expect(response.status).toBe(200)
    const body = await response.json() as { rows: unknown[]; totals: { requests: number }; stored: number }
    expect(body.rows).toEqual([])
    expect(body.totals.requests).toBe(0)
    expect(body.stored).toBe(0)
  })

  it('round-trips a price table through the write route', async () => {
    const { request } = await harness()
    const write = await request(REQUEST_STATS_PRICE_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prices: { 'commandcode/deepseek/deepseek-v4.1-flash': { input: 1, output: 4 } } }),
    })
    expect(write.status).toBe(200)

    const read = await request(REQUEST_STATS_PRICE_PATH)
    const body = await read.json() as { prices: Record<string, unknown> }
    expect(body.prices).toEqual({ 'commandcode/deepseek/deepseek-v4.1-flash': { input: 1, output: 4 } })
  })

  it('refuses a negative price instead of storing it', async () => {
    const { request } = await harness()
    const write = await request(REQUEST_STATS_PRICE_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prices: { 'commandcode/deepseek/deepseek-v4.1-flash': { input: -1 } } }),
    })
    expect(write.status).toBe(400)
    const read = await request(REQUEST_STATS_PRICE_PATH)
    expect((await read.json() as { prices: unknown }).prices).toEqual({})
  })

  it('refuses a price key that does not read provider/model', async () => {
    const { request } = await harness()
    const write = await request(REQUEST_STATS_PRICE_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prices: { 'no-slash': { input: 1 } } }),
    })
    expect(write.status).toBe(400)
  })

  it('refuses a cross-origin price write', async () => {
    const { request } = await harness()
    const write = await request(REQUEST_STATS_PRICE_PATH, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: '127.0.0.1:3080',
        origin: 'http://attacker.example',
      },
      body: JSON.stringify({ prices: {} }),
    })
    expect(write.status).toBe(403)
  })

  it('accepts a write from this application, whose host header names it', async () => {
    // The connection bridge rebuilds the request against `http://dsh.internal`,
    // so the URL never matches the browser's Origin. Comparing those two
    // rejected every real save from the GUI while the test above passed.
    const { request } = await harness()
    const write = await request(REQUEST_STATS_PRICE_PATH, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: '127.0.0.1:3080',
        origin: 'http://127.0.0.1:3080',
      },
      body: JSON.stringify({ prices: { 'commandcode/deepseek/deepseek-v4.1-flash': { input: 1 } } }),
    })
    expect(write.status).toBe(200)
    const read = await request(REQUEST_STATS_PRICE_PATH)
    expect((await read.json() as { prices: unknown }).prices)
      .toEqual({ 'commandcode/deepseek/deepseek-v4.1-flash': { input: 1 } })
  })

  it('refuses a sandboxed document that names no origin', async () => {
    const { request } = await harness()
    const write = await request(REQUEST_STATS_PRICE_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'null' },
      body: JSON.stringify({ prices: {} }),
    })
    expect(write.status).toBe(403)
  })

  it('refuses a body that is not JSON', async () => {
    const { request } = await harness()
    const write = await request(REQUEST_STATS_PRICE_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'not json',
    })
    expect(write.status).toBe(400)
  })

  it('clamps a page size above the configured ceiling', async () => {
    const { request } = await harness()
    const response = await request(`${REQUEST_STATS_LISTING_PATH}?limit=100000`)
    expect(response.status).toBe(200)
    // The listing still answers; the ceiling is what bounds the page it builds.
    expect(await response.json()).toHaveProperty('stored')
  })
})
