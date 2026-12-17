/**
 * The Host recorder: one waterfall listener around every model call, turning it
 * into one {@link RequestRecord}.
 *
 * The listener sits on `llm/stream`, so it sees every request the process
 * makes — conversation steps, title generators, compaction probes, and plugin
 * one-shots alike — without either participating in the call or changing what
 * the model receives. It delegates with `next()`, forwards chunks untouched,
 * and measures; the only thing it adds is one record per settled call.
 *
 * Measurement happens at the chunk boundaries the stream protocol already
 * defines: dispatch to first non-empty token, and dispatch to the terminal
 * finish. A call that never settles (the carrier abandons it) records nothing,
 * because a duration is only meaningful once the stream ends.
 */

import type { GenerateOptions, ReplayEnvelope, StreamChunk, TokenUsage } from '@deepseek-ai/dsh-llm'
import type { RequestRecord, RequestTokenCounts } from './types.ts'

/**
 * Shortest decode window that can carry a throughput figure, in milliseconds.
 *
 * A provider that delivers its whole completion in one tick leaves a window the
 * clock cannot resolve, and dividing by it reports the resolution rather than
 * the rate. Below this floor the record keeps its latency and drops the rate.
 */
const MIN_DECODE_MS = 100

/** One in-flight request being measured. */
export interface PendingRequest {
  /** Provider route the request targets. */
  readonly provider: string
  /** Model the request targets. */
  readonly model: string
  /** Session the request belongs to, when the caller stamped one. */
  readonly sessionId?: string
  /** Declared auxiliary purpose, when the caller is not the conversation loop. */
  readonly purpose?: string
  /** Dispatch instant, epoch milliseconds. */
  readonly startedAt: number
  /** Provider-reported usage, absent until the adapter emits its `usage` chunk. */
  usage?: TokenUsage
  /** Instant of the first non-empty delta, absent until one arrives. */
  firstTokenAt?: number
  /** Model the provider reported for this call, absent until a finish chunk carries one. */
  responseModel?: string
}

/**
 * Start measuring one dispatched request.
 * @param options - the request as the waterfall received it.
 * @param now - dispatch instant in epoch milliseconds.
 * @returns the pending measurement the chunk loop updates.
 */
export function startRequest(options: GenerateOptions, now: number): PendingRequest {
  return {
    provider: options.provider,
    model: options.model,
    ...options.sessionId === undefined ? {} : { sessionId: options.sessionId },
    ...options.purpose === undefined ? {} : { purpose: options.purpose },
    startedAt: now,
  }
}

/**
 * Read the model the provider reported for one call out of its replay state.
 *
 * The reported model rides in the adapter-private replay envelope, where pi-ai
 * records it only when the upstream answered with a different id than the one
 * asked for (an alias such as `auto` routed to a concrete model). The envelope
 * is opaque to the harness, so its kind tag decides whether the field exists;
 * any other shape reports no model rather than a guessed one.
 * @param replayState - the finish chunk's adapter-private replay state.
 * @returns the provider-reported model id, or undefined when none was reported.
 */
export function reportedModel(replayState: ReplayEnvelope | undefined): string | undefined {
  if (replayState === undefined) return undefined
  const response = replayState.response
  if (typeof response !== 'object' || response === null) return undefined
  const candidate = response as { kind?: unknown; responseModel?: unknown }
  if (candidate.kind !== 'pi-ai') return undefined
  return typeof candidate.responseModel === 'string' && candidate.responseModel !== ''
    ? candidate.responseModel
    : undefined
}

/**
 * Whether one chunk carries model output the user is waiting for.
 *
 * Only text and reasoning deltas count: a tool-call delta is an argument
 * fragment, and treating it as the first token would report a latency for a
 * response whose visible answer had not started.
 * @param chunk - one chunk from the stream.
 * @returns whether this chunk is the first visible token candidate.
 */
function isVisibleDelta(chunk: StreamChunk): boolean {
  if (chunk.type === 'text-delta') return chunk.text !== ''
  if (chunk.type === 'reasoning-delta') return chunk.text !== ''
  return false
}

/** Normalize one provider usage record into the token counts a record keeps. */
export function tokenCounts(usage: TokenUsage): RequestTokenCounts {
  return {
    cacheRead: usage.cacheReadTokens ?? 0,
    cacheWrite: usage.cacheWriteTokens ?? 0,
    input: usage.inputTokens,
    output: usage.outputTokens,
  }
}

/**
 * Whether a usage record is safe to bill and display.
 *
 * A provider that reported a negative or non-finite count would otherwise
 * poison every aggregate the page sums, so such a report is dropped instead of
 * being propagated.
 * @param usage - provider usage record.
 * @returns whether every count is a usable non-negative number.
 */
export function usableUsage(usage: TokenUsage | undefined): usage is TokenUsage {
  if (usage === undefined) return false
  const counts = [usage.inputTokens, usage.outputTokens, usage.cacheReadTokens, usage.cacheWriteTokens]
  return counts.every(count => count === undefined
    || (Number.isFinite(count) && count >= 0))
}

/**
 * Read the settlement outcome a terminal chunk reports.
 *
 * `FinishReason` is merge-extensible, so an unrecognized kind is treated as a
 * completed call: only the two failure kinds the protocol defines mean the
 * request did not deliver what it was asked for.
 * @param chunk - the stream's `finish` chunk.
 * @returns the outcome plus the provider failure code when the call failed.
 */
export function settleOutcome(chunk: Extract<StreamChunk, { type: 'finish' }>): {
  outcome: RequestRecord['outcome']
  errorCode?: string
} {
  switch (chunk.reason.kind) {
    case 'aborted':
      return { outcome: 'aborted' }
    case 'error':
      return { outcome: 'error', errorCode: chunk.reason.failure.code }
    default:
      return { outcome: 'ok' }
  }
}

/**
 * Complete one measurement into a record.
 *
 * Throughput divides output tokens by the decode window — first token to
 * settlement — because that window is what the rate describes. A window too
 * short to carry a rate reports none: a stream whose only token arrived in the
 * same millisecond it settled would otherwise divide by one and report a
 * throughput in the thousands, which describes the clock's resolution rather
 * than the provider.
 * @param pending - the measurement the chunk loop filled in.
 * @param settledAt - settlement instant in epoch milliseconds.
 * @param finish - the terminal finish chunk.
 * @returns the completed record, without the identity the store assigns.
 */
export function completeRequest(
  pending: PendingRequest,
  settledAt: number,
  finish: Extract<StreamChunk, { type: 'finish' }>,
): Omit<RequestRecord, 'id'> {
  const usage = usableUsage(pending.usage) ? pending.usage : undefined
  const tokens = usage === undefined ? undefined : tokenCounts(usage)
  const firstTokenMs = pending.firstTokenAt === undefined
    ? undefined
    : Math.max(0, pending.firstTokenAt - pending.startedAt)
  const totalMs = Math.max(0, settledAt - pending.startedAt)
  const decodeMs = pending.firstTokenAt === undefined ? undefined : Math.max(0, settledAt - pending.firstTokenAt)
  const outputTokens = tokens?.output
  const outputTps = decodeMs === undefined || decodeMs < MIN_DECODE_MS || outputTokens === undefined || outputTokens <= 0
    ? undefined
    : (outputTokens / decodeMs) * 1_000
  // The same tokens over dispatch to settlement. A request that produced no token
  // still has a rate against the total window, so it reports undefined here too:
  // zero output over any window is not a rate.
  const endToEndTps = totalMs < MIN_DECODE_MS || outputTokens === undefined || outputTokens <= 0
    ? undefined
    : (outputTokens / totalMs) * 1_000
  return {
    time: pending.startedAt,
    provider: pending.provider,
    model: pending.model,
    ...pending.responseModel === undefined ? {} : { responseModel: pending.responseModel },
    ...pending.sessionId === undefined ? {} : { sessionId: pending.sessionId },
    ...pending.purpose === undefined ? {} : { purpose: pending.purpose },
    ...tokens === undefined ? {} : { tokens },
    ...firstTokenMs === undefined ? {} : { firstTokenMs },
    totalMs,
    ...outputTps === undefined ? {} : { outputTps },
    ...endToEndTps === undefined ? {} : { endToEndTps },
    ...settleOutcome(finish),
  }
}

/**
 * Wrap one request's chunk stream in a measurement.
 *
 * A stream the consumer abandons records nothing: it never settled, so its
 * duration would describe the abandonment rather than the request. A stream
 * that ends without a terminal chunk did settle — the consumer saw it end — and
 * records as truncated, so a provider that drops the connection does not
 * vanish from the statistics.
 * @param pending - the measurement, updated in place as chunks arrive.
 * @param chunks - the underlying stream.
 * @param now - clock read per observation.
 * @param settle - receiver for the completed record.
 * @returns the same chunks, unchanged and in order.
 */
export async function* measureRequest(
  pending: PendingRequest,
  chunks: AsyncIterable<StreamChunk>,
  now: () => number,
  settle: (record: Omit<RequestRecord, 'id'>) => void,
): AsyncGenerator<StreamChunk> {
  let finished = false
  for await (const chunk of chunks) {
    if (pending.firstTokenAt === undefined && isVisibleDelta(chunk)) pending.firstTokenAt = now()
    if (chunk.type === 'usage') {
      pending.usage = chunk.usage
    } else if (chunk.type === 'finish') {
      finished = true
      const responseModel = reportedModel(chunk.replayState)
      if (responseModel !== undefined) pending.responseModel = responseModel
      settle(completeRequest(pending, now(), chunk))
    }
    yield chunk
  }
  if (!finished) {
    const truncated: Extract<StreamChunk, { type: 'finish' }> = {
      type: 'finish',
      reason: { kind: 'error', failure: { message: 'the stream ended without a terminal chunk', code: 'STREAM_TRUNCATED' } },
    }
    settle(completeRequest(pending, now(), truncated))
  }
}
