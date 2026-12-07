/**
 * Browser half of the request statistics plugin: one Conversation View tab
 * beside Chat and Trajectory, plus the page's stylesheet.
 *
 * The page reads its data from the Host's two routes, so this half never imports
 * a Host module. The view is registered on the `conversation.view` seat the
 * Conversation shell declares; `inject` here is the plugin's service list, which
 * is why the page's own face is empty and its `t` arrives through `locale: NS`.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: pulls the ctx.slots merge (the renderer owns the slot registry).
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { PriceSettingsPage } from './PriceSettingsPage.tsx'
import { RequestStatsPage } from './RequestStatsPage.tsx'
import { NS, en, zh } from './locales.ts'
import { stylesheet } from './styles.ts'

/** Services this plugin reads: the slot registry and the dictionaries. */
export const inject = ['slots', 'locale']

/** View tab position: after Chat (0) and Trajectory (10). */
const VIEW_ORDER = 20

/** Settings position: after the model section, alongside the other operator pages. */
const SETTINGS_ORDER = 70

/**
 * Inject the page stylesheet once.
 * @returns the disposer removing the injected element.
 */
function injectStyles(): () => void {
  const element = document.createElement('style')
  element.dataset['dshRequestStats'] = ''
  element.textContent = stylesheet()
  document.head.append(element)
  return () => { element.remove() }
}

/**
 * Client plugin body: register dictionaries, inject the stylesheet, seat the view.
 * @param ctx - the client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'request-stats: dictionaries')
  ctx.effect(injectStyles, 'request-stats: stylesheet')

  ctx.slots.inject('conversation.view', () => ctx.slots.register({
    name: 'conversation.view',
    id: 'request-stats',
    order: VIEW_ORDER,
    label: () => ctx.locale.bind(NS)('view.label'),
    locale: NS,
  }, RequestStatsPage))

  // Pricing is configuration, not reading, so it lives where configuration does.
  // The request table answers "what did I spend"; this page answers "what does a
  // token cost", which is a decision the reader makes once and rarely revisits.
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'request-stats-prices',
    order: SETTINGS_ORDER,
    label: () => ctx.locale.bind(NS)('nav.prices'),
    locale: NS,
  }, PriceSettingsPage))
}
