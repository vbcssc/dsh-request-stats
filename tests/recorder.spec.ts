/**
 * Recorder behaviour: what one measured request reports.
 *
 * These cases pin the measurements the page displays: first-token latency, total
 * time, and the decode-window throughput — including the streams that have no
 * meaningful rate and must therefore report none.
 */
import { describe, expect, it } from 'vitest'
import type { GenerateOptions, ReplayEnvelope, StreamChunk } from '@deepseek-ai/dsh-llm'
import { completeRequest, measureRequest, reportedModel, startRequest, tokenCounts, usableUsage } from '../src/recorder.ts'
import type { PendingRequest } from '../src/recorder.ts'
import type { RequestRecord } from '../src/types.ts'

/** The request options one measurement starts from. */
const OPTIONS: GenerateOptions = {
  provider: 'deepseek',
  model: 'deepseek-v4.1-flash',
  messages: [],
  sessionId: 'session-1',
} as GenerateOptions

/** A finish chunk reporting a normal stop. */
const STOP: Extract<StreamChunk, { type: 'finish' }> = { type: 'finish', reason: { kind: 'stop' } }

/** A pi-ai finish chunk's replay state naming a different upstream model. */
const PI_AI_REPLAY: ReplayEnvelope = {
  response: {
    kind: 'pi-ai',
    version: 2,
    api: 'openai-completions',
    provider: 'commandcode',
    model: 'deepseek-v4.1-flash',
    responseModel: 'deepseek-v4.1-flash-dedicated',
  },
  blocks: [],
}

/**
 * Build a pending measurement that started at a fixed instant.
 * @param overrides - fields to replace.
 * @returns the pending measurement.
 */
function pending(overrides: Partial<PendingRequest> = {}): PendingRequest {
  return { ...startRequest(OPTIONS, 1_000), ...overrides }
}

/**
 * Collect a stream's measurement without consuming the chunks' content.
 *
 * The clock advances by one reading per observation, so the Nth `now()` call
 * returns the Nth time in `times`. That makes each measured instant explicit
 * instead of tying it to how many records were settled.
 * @param chunks - the underlying stream.
 * @param times - clock readings, one per observation.
 * @returns the chunks forwarded and the records settled.
 */
async function drain(
  chunks: StreamChunk[],
  times: number[],
): Promise<{ forwarded: StreamChunk[]; records: Omit<RequestRecord, 'id'>[] }> {
  const forwarded: StreamChunk[] = []
  const records: Omit<RequestRecord, 'id'>[] = []
  let reads = 0
  const clock = (): number => {
    const value = times[Math.min(reads, times.length - 1)] ?? 0
    reads += 1
    return value
  }
  const generator = measureRequest(pending(), (async function* () {
    yield* chunks
  })(), clock, (record) => { records.push(record) })
  for await (const chunk of generator) forwarded.push(chunk)
  return { forwarded, records }
}

describe('startRequest', () => {
  it('carries the route and session off the request', () => {
    expect(startRequest(OPTIONS, 5)).toEqual({
      provider: 'deepseek',
      model: 'deepseek-v4.1-flash',
      sessionId: 'session-1',
      startedAt: 5,
    })
  })

  it('omits a purpose the caller did not declare', () => {
    expect(startRequest(OPTIONS, 5)).not.toHaveProperty('purpose')
  })
})

describe('usableUsage', () => {
  it('rejects a negative count', () => {
    expect(usableUsage({ inputTokens: -1, outputTokens: 10 })).toBe(false)
  })

  it('rejects a non-finite count', () => {
    expect(usableUsage({ inputTokens: Number.NaN, outputTokens: 10 })).toBe(false)
  })

  it('accepts a report with optional cache fields absent', () => {
    expect(usableUsage({ inputTokens: 1, outputTokens: 2 })).toBe(true)
  })
})

describe('tokenCounts', () => {
  it('fills absent cache buckets with zero', () => {
    expect(tokenCounts({ inputTokens: 7, outputTokens: 9 })).toEqual({
      input: 7, output: 9, cacheRead: 0, cacheWrite: 0,
    })
  })
})

describe('completeRequest', () => {
  it('measures first-token latency from dispatch', () => {
    const record = completeRequest(pending({ firstTokenAt: 1_210 }), 5_000, STOP)
    expect(record.firstTokenMs).toBe(210)
  })

  it('measures total time from dispatch to settlement', () => {
    expect(completeRequest(pending(), 4_000, STOP).totalMs).toBe(3_000)
  })

  it('measures throughput over the decode window, not the whole call', () => {
    const record = completeRequest(
      pending({ firstTokenAt: 2_000, usage: { inputTokens: 10, outputTokens: 1_000 } }),
      3_000,
      STOP,
    )
    // 1000 tokens over the one second between first token and settlement.
    expect(record.outputTps).toBeCloseTo(1_000)
  })

  it('reports no throughput when no token ever arrived', () => {
    const record = completeRequest(pending({ usage: { inputTokens: 10, outputTokens: 0 } }), 3_000, STOP)
    expect(record).not.toHaveProperty('outputTps')
    expect(record).not.toHaveProperty('firstTokenMs')
  })

  it('reports no throughput when the decode window is empty', () => {
    const record = completeRequest(
      pending({ firstTokenAt: 3_000, usage: { inputTokens: 10, outputTokens: 50 } }),
      3_000,
      STOP,
    )
    expect(record).not.toHaveProperty('outputTps')
  })

  it('reports no throughput when the decode window is too short to resolve', () => {
    // One millisecond with four tokens worked out to 4000 tok/s on a real run:
    // that figure described the clock, not the provider.
    const record = completeRequest(
      pending({ firstTokenAt: 6_136, usage: { inputTokens: 12, outputTokens: 4 } }),
      6_137,
      STOP,
    )
    expect(record).not.toHaveProperty('outputTps')
    expect(record.totalMs).toBe(5_137)
  })

  it('measures end-to-end throughput over dispatch to settlement', () => {
    const record = completeRequest(
      pending({ firstTokenAt: 2_000, usage: { inputTokens: 10, outputTokens: 1_000 } }),
      3_000,
      STOP,
    )
    // The same 1000 tokens over the two seconds from dispatch (1000) to settlement.
    expect(record.endToEndTps).toBeCloseTo(500)
    // Waiting for the first token can only widen the window, so this rate is
    // never the larger of the two.
    expect(record.endToEndTps!).toBeLessThan(record.outputTps!)
  })

  it('reports no end-to-end throughput without output tokens', () => {
    const record = completeRequest(pending({ usage: { inputTokens: 10, outputTokens: 0 } }), 3_000, STOP)
    expect(record).not.toHaveProperty('endToEndTps')
  })

  it('still reports end-to-end throughput when the decode window was too short', () => {
    // A one-millisecond decode window says nothing about the model, but the whole
    // call lasted over five seconds, which is a window a rate can describe.
    const record = completeRequest(
      pending({ firstTokenAt: 6_136, usage: { inputTokens: 12, outputTokens: 4 } }),
      6_137,
      STOP,
    )
    expect(record).not.toHaveProperty('outputTps')
    expect(record.endToEndTps).toBeCloseTo((4 / 5_137) * 1_000)
  })

  it('carries the provider failure code of a failed call', () => {
    const record = completeRequest(pending(), 2_000, {
      type: 'finish',
      reason: { kind: 'error', failure: { message: 'boom', code: 'RATE_LIMIT' } },
    })
    expect(record).toMatchObject({ outcome: 'error', errorCode: 'RATE_LIMIT' })
  })

  it('marks an aborted call as aborted', () => {
    const record = completeRequest(pending(), 2_000, {
      type: 'finish',
      reason: { kind: 'aborted', failure: { message: 'user', code: 'ABORTED' } },
    })
    expect(record.outcome).toBe('aborted')
  })
})

describe('measureRequest', () => {
  it('forwards every chunk unchanged and in order', async () => {
    const chunks: StreamChunk[] = [
      { type: 'text-delta', text: 'he' },
      { type: 'usage', usage: { inputTokens: 3, outputTokens: 2 } },
      { type: 'text-delta', text: 'llo' },
      STOP,
    ]
    const { forwarded } = await drain(chunks, [1_000, 1_100, 1_200, 1_300])
    expect(forwarded).toEqual(chunks)
  })

  it('settles once, on the terminal chunk', async () => {
    const { records } = await drain([{ type: 'text-delta', text: 'x' }, STOP], [1_000, 1_500])
    expect(records).toHaveLength(1)
    expect(records[0]?.outcome).toBe('ok')
  })

  it('takes the first visible delta as the first token, not a later one', async () => {
    // The clock is read once for the first visible delta and once at settlement;
    // the reasoning delta is visible, so it is the instant that gets recorded.
    const { records } = await drain([
      { type: 'reasoning-delta', text: 'thinking' },
      { type: 'text-delta', text: 'answer' },
      STOP,
    ], [1_400, 1_900])
    expect(records[0]?.firstTokenMs).toBe(400)
  })

  it('ignores an empty delta as a first token', async () => {
    // The empty delta is not visible, so the clock is only read on the second
    // one — which is what makes the later timestamp the first-token instant.
    const { records } = await drain([
      { type: 'text-delta', text: '' },
      { type: 'text-delta', text: 'answer' },
      STOP,
    ], [1_800, 2_000])
    expect(records[0]?.firstTokenMs).toBe(800)
  })

  it('keeps the last usage report the provider emitted', async () => {
    const { records } = await drain([
      { type: 'usage', usage: { inputTokens: 1, outputTokens: 2 } },
      { type: 'usage', usage: { inputTokens: 5, outputTokens: 9 } },
      STOP,
    ], [1_000, 1_100, 1_200, 1_300])
    expect(records[0]?.tokens).toEqual({ input: 5, output: 9, cacheRead: 0, cacheWrite: 0 })
  })

  it('records a truncated stream that ended without a terminal chunk', async () => {
    const { records } = await drain([{ type: 'text-delta', text: 'half' }], [1_000, 1_500])
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ outcome: 'error', errorCode: 'STREAM_TRUNCATED' })
  })

  it('records the model the provider reported alongside the requested one', async () => {
    const { records } = await drain([
      { type: 'text-delta', text: 'ok' },
      { type: 'finish', reason: { kind: 'stop' }, replayState: PI_AI_REPLAY },
    ], [1_000, 1_500])
    expect(records[0]).toMatchObject({
      model: 'deepseek-v4.1-flash',
      responseModel: 'deepseek-v4.1-flash-dedicated',
    })
  })

  it('omits the reported model when the provider echoed the requested id', async () => {
    const { records } = await drain([STOP], [1_000, 1_500])
    expect(records[0]).not.toHaveProperty('responseModel')
  })

  it('omits the reported model when the stream was truncated before a finish chunk', async () => {
    const { records } = await drain([{ type: 'text-delta', text: 'half' }], [1_000, 1_500])
    expect(records[0]).not.toHaveProperty('responseModel')
  })
})

describe('reportedModel', () => {
  it('reads the model a pi-ai response reported', () => {
    expect(reportedModel(PI_AI_REPLAY)).toBe('deepseek-v4.1-flash-dedicated')
  })

  it('reports nothing when the response carried no different model', () => {
    expect(reportedModel({
      response: { kind: 'pi-ai', version: 2, model: 'deepseek-v4.1-flash' },
    })).toBeUndefined()
  })

  it('reports nothing for a non-pi-ai adapter envelope', () => {
    expect(reportedModel({
      response: { kind: 'deepseek-messages', version: 1, model: 'deepseek-chat', responseModel: 'x' },
    })).toBeUndefined()
  })

  it('reports nothing for an absent or malformed replay state', () => {
    expect(reportedModel(undefined)).toBeUndefined()
    expect(reportedModel({ response: null })).toBeUndefined()
    expect(reportedModel({ response: 'text' })).toBeUndefined()
    expect(reportedModel({ response: { kind: 'pi-ai', responseModel: '' } })).toBeUndefined()
    expect(reportedModel({ response: { kind: 'pi-ai', responseModel: 5 } })).toBeUndefined()
  })
})
