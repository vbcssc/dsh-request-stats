/**
 * The configured-route query widens pricing beyond what was already spent.
 *
 * These cases pin the three facts the price page depends on: a configured route
 * is offered before its first request, a provider that cannot enumerate models is
 * still named rather than dropped, and a deployment without a model runtime still
 * lists history instead of failing.
 */

import { describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { configuredRoutes } from '../src/index.ts'

/** A logger that records what the query reports. */
function recorder(): { logger: Context['logger']; warnings: string[] } {
  const warnings: string[] = []
  const logger = {
    warn: (message: string) => { warnings.push(message) },
  } as unknown as Context['logger']
  return { logger, warnings }
}

/** A context exposing one model runtime, or none. */
function contextWith(llm: unknown): Context {
  return { get: (name: string) => (name === 'llm' ? llm : undefined) } as unknown as Context
}

describe('configured routes', () => {
  it('offers every advertised model before it is ever used', async () => {
    const llm = {
      listProviders: () => [{ id: 'alpha', name: 'Alpha' }, { id: 'beta', name: 'Beta' }],
      listModels: async (provider: string) => provider === 'alpha'
        ? [{ id: 'alpha-one' }, { id: 'alpha-two' }]
        : [{ id: 'beta-one' }],
    }
    const { logger } = recorder()

    expect(await configuredRoutes(contextWith(llm), logger)).toEqual([
      { provider: 'alpha', model: 'alpha-one', count: 0 },
      { provider: 'alpha', model: 'alpha-two', count: 0 },
      { provider: 'beta', model: 'beta-one', count: 0 },
    ])
  })

  it('names a provider whose catalog fails, rather than dropping it', async () => {
    const llm = {
      listProviders: () => [{ id: 'broken', name: 'Broken' }],
      listModels: async () => { throw new Error('catalog unavailable') },
    }
    const { logger, warnings } = recorder()

    expect(await configuredRoutes(contextWith(llm), logger)).toEqual([
      { provider: 'broken', model: '', count: 0 },
    ])
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('broken')
  })

  it('names a provider that advertises no models at all', async () => {
    const llm = {
      listProviders: () => [{ id: 'empty', name: 'Empty' }],
      listModels: async () => [],
    }
    const { logger } = recorder()

    expect(await configuredRoutes(contextWith(llm), logger)).toEqual([
      { provider: 'empty', model: '', count: 0 },
    ])
  })

  it('lists nothing when the deployment has no model runtime', async () => {
    const { logger } = recorder()

    expect(await configuredRoutes(contextWith(undefined), logger)).toEqual([])
  })

  it('reports no template route for providers with no models', async () => {
    const llm = {
      listProviders: () => [],
      listModels: async () => [],
    }
    const { logger } = recorder()

    expect(await configuredRoutes(contextWith(llm), logger)).toEqual([])
  })
})
