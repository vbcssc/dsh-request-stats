/**
 * Presentation formatters for the request table: token counts, durations,
 * throughput, cost, and timestamps.
 *
 * Every function answers a display string, never a decision: what a value means
 * belongs to the record, and what an absent value means belongs to the caller,
 * which supplies its own localized text.
 */

/**
 * Format a token count with thousands separators.
 * @param count - token count.
 * @returns the grouped decimal digits.
 */
export function formatTokens(count: number): string {
  return Math.round(count).toLocaleString('en-US')
}

/**
 * Count the tokens that made up the prompt.
 *
 * Every prompt token is cached-read, cache-written, or billed at the full input
 * rate, so these three add up to the whole the cache hit rate divides by.
 * Generated output is not part of it.
 * @param tokens - one request's or one history's token counts.
 * @returns the prompt token total.
 */
export function promptTokens(tokens: { cacheRead: number; cacheWrite: number; input: number }): number {
  return tokens.input + tokens.cacheRead + tokens.cacheWrite
}

/**
 * Compute the share of prompt tokens served from the provider cache.
 *
 * A cache write counts as a miss: the provider billed those tokens at the input
 * rate. Dividing by billed input alone would exceed 100% on a cache-heavy
 * session, so the denominator is the whole prompt.
 * @param tokens - one request's or one history's token counts.
 * @returns the percentage, or undefined when no prompt tokens exist.
 */
export function cacheHitRate(
  tokens: { cacheRead: number; cacheWrite: number; input: number },
): number | undefined {
  const prompt = promptTokens(tokens)
  if (prompt <= 0) return undefined
  return (tokens.cacheRead / prompt) * 100
}

/**
 * Format a compact token count, abbreviating above one hundred thousand.
 *
 * The table shows four token lines per row, so the long form would crowd out
 * the model name; the exact figure stays available in the tooltip. The unit
 * follows the magnitude: a cache-heavy history reaches tens of millions, and
 * rendering that as `18885.8K` both overflowed the column and read as a
 * different number.
 * @param count - token count.
 * @returns the short form, such as `93.8K` or `18.9M`.
 */
export function formatTokenCount(count: number): string {
  const rounded = Math.round(count)
  if (Math.abs(rounded) < 100_000) return formatTokens(rounded)
  if (Math.abs(rounded) >= 1_000_000) {
    const millions = rounded / 1_000_000
    return `${millions.toFixed(millions >= 100 ? 0 : 1)}M`
  }
  const thousands = rounded / 1_000
  return `${thousands.toFixed(thousands >= 100 ? 0 : 1)}K`
}

/**
 * Format a duration in milliseconds the way the saved listing shows it.
 *
 * Sub-second durations keep milliseconds because that is the range where the
 * difference between routes actually shows; longer ones use seconds.
 * @param ms - duration in milliseconds.
 * @returns the display text, such as `1.21s` or `874ms`.
 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1_000) return `${Math.round(ms)}ms`
  const seconds = ms / 1_000
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 2 : 1)}s`
  const minutes = Math.floor(seconds / 60)
  return `${minutes}m ${Math.round(seconds - minutes * 60)}s`
}

/**
 * Format a throughput value.
 * @param tps - tokens per second.
 * @returns the display text, such as `102.6 tok/s`.
 */
export function formatThroughput(tps: number): string {
  if (!Number.isFinite(tps) || tps <= 0) return '—'
  return `${tps.toFixed(tps < 100 ? 1 : 0)} tok/s`
}

/**
 * Format a billed amount.
 *
 * Six decimals keep one cheap cached request from rounding to zero and reading as
 * free, which is what the provider itself displays.
 * @param amount - amount in the deployment's currency.
 * @param symbol - what precedes the digits, e.g. `$`.
 * @returns the display text, such as `$0.020594`.
 */
export function formatCost(amount: number, symbol: string): string {
  if (!Number.isFinite(amount)) return '—'
  if (amount === 0) return `${symbol}0`
  if (amount < 0.01) return `${symbol}${amount.toFixed(6)}`
  if (amount < 1) return `${symbol}${amount.toFixed(4)}`
  return `${symbol}${amount.toFixed(2)}`
}

/**
 * Format one timestamp as a local date.
 * @param time - epoch milliseconds.
 * @returns the date, such as `2026/12/06`.
 */
export function formatDate(time: number): string {
  const date = new Date(time)
  if (Number.isNaN(time) || Number.isNaN(date.getTime())) return '—'
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`
}

/**
 * Format a local wall-clock time.
 * @param time - epoch milliseconds.
 * @returns the time, such as `09:29:06`.
 */
export function formatClock(time: number): string {
  const date = new Date(time)
  if (Number.isNaN(time) || Number.isNaN(date.getTime())) return '—'
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
