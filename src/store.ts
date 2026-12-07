/**
 * The durable side of the recorder: an append-only ring of records, its price
 * table, and the JSON document both live in.
 *
 * The store keeps the requests that fall inside a retention window and drops the
 * rest, so an unbounded history cannot grow a file the page would never be able
 * to read. The window is measured in time, not in record count: a count cap
 * shortens the window precisely when traffic rises, which is when the history
 * matters most.
 * Writes are debounced and atomic (write a sibling, then rename), because the
 * record stream commits on every settled request and a torn file would cost the
 * whole history rather than its newest entry.
 */

import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { RequestPriceTable, RequestRecord } from './types.ts'

/** On-disk document version; a differing version is discarded rather than misread. */
const DOCUMENT_VERSION = 1

/** One entry of the persisted ring. */
interface StoredRecord {
  readonly record: RequestRecord
}

/** The persisted document. */
interface StoredDocument {
  readonly version: number
  readonly nextId: number
  readonly records: readonly StoredRecord[]
  readonly prices: RequestPriceTable
}

/** How long records stay before they age out of the history. */
export interface StoreOptions {
  /**
   * Age at which a record is dropped, in days.
   *
   * Age rather than count: a count cap silently shortens the window when traffic
   * rises, which is exactly when the history is worth reading. A day cap keeps the
   * promise "the last N days" independent of how busy those days were.
   */
  readonly retentionDays: number
  /** Delay before a settled record reaches disk, in milliseconds. */
  readonly flushDelayMs: number
}

/** Where the store keeps its document and how much it retains. */
export type StoreConfig = StoreOptions & {
  /** Absolute path of the JSON document. */
  readonly path: string
}

/** Milliseconds in one day. */
const DAY_MS = 86_400_000

/**
 * Drop records older than the retention window.
 *
 * The cut-off is relative to the newest record rather than to the wall clock when
 * appending: replaying an old document must not delete history that was written
 * under a correct clock, and a clock that jumps backwards must not erase a valid
 * window. A future-dated record is kept, because its age is not a fact.
 * @param records - records in append order.
 * @param retentionDays - window width in days.
 * @param reference - the instant the window ends, in epoch milliseconds.
 * @returns the records inside the window, in the same order.
 */
export function withinRetention(
  records: readonly RequestRecord[],
  retentionDays: number,
  reference: number,
): RequestRecord[] {
  const cutoff = reference - retentionDays * DAY_MS
  return records.filter(record => record.time >= cutoff)
}

/**
 * Validate one persisted document into the records the store serves.
 *
 * A record that does not parse is dropped individually rather than failing the
 * file: the statistics are an audit trail, and one damaged row must not cost
 * every other one.
 * @param raw - parsed document, of unknown provenance.
 * @returns the usable records, the next id, and the price table.
 */
function readDocument(raw: unknown): { records: RequestRecord[]; nextId: number; prices: RequestPriceTable } {
  if (typeof raw !== 'object' || raw === null) return { records: [], nextId: 1, prices: {} }
  const document = raw as Partial<StoredDocument>
  if (document.version !== DOCUMENT_VERSION) return { records: [], nextId: 1, prices: {} }
  const records = (Array.isArray(document.records) ? document.records : []).flatMap((entry): RequestRecord[] => {
    if (typeof entry !== 'object' || entry === null) return []
    const record = (entry as Partial<StoredRecord>).record
    if (typeof record !== 'object' || record === null) return []
    const candidate = record as Partial<RequestRecord>
    if (typeof candidate.id !== 'string' || typeof candidate.time !== 'number') return []
    if (typeof candidate.provider !== 'string' || typeof candidate.model !== 'string') return []
    if (typeof candidate.totalMs !== 'number') return []
    if (candidate.outcome !== 'ok' && candidate.outcome !== 'error' && candidate.outcome !== 'aborted') return []
    return [candidate as RequestRecord]
  })
  const nextId = typeof document.nextId === 'number' && Number.isSafeInteger(document.nextId) && document.nextId > 0
    ? document.nextId
    : records.length + 1
  const prices = typeof document.prices === 'object' && document.prices !== null
    ? document.prices as RequestPriceTable
    : {}
  return { records, nextId, prices }
}

/**
 * The ring of recorded requests plus the price table, with debounced durable
 * writes.
 *
 * Every mutation updates memory first and schedules a flush; a reader therefore
 * always sees the newest settled records, and a crash costs at most the flush
 * window.
 */
export class RequestStatsStore {
  private records: RequestRecord[] = []
  private prices: RequestPriceTable = {}
  private nextId = 1
  /** Monotonic counter that names each temporary file uniquely. */
  private writeSequence = 0
  private timer: NodeJS.Timeout | undefined
  private chain: Promise<void> = Promise.resolve()
  private closed = false
  private readonly listeners = new Set<() => void>()

  /**
   * @param config - document path, retention, and flush cadence.
   * @param onChange - notified after each settled record and price write.
   */
  constructor(
    private readonly config: StoreConfig,
    private readonly onChange: () => void = () => {},
  ) {}

  /**
   * Load the document, dropping anything it cannot read.
   *
   * A missing file is the first run, not a failure; an unreadable or malformed
   * one is reported and treated as empty, so a damaged history cannot stop the
   * recorder from collecting new requests.
   * @param logger - receiver for the reason a discarded document was unreadable.
   * @returns when the in-memory state matches the document.
   */
  async open(logger: { warn: (message: string) => void }): Promise<void> {
    let text: string
    try {
      text = await readFile(this.config.path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        logger.warn(`request-stats: cannot read ${this.config.path}; starting empty (${String(error)})`)
      }
      return
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch (error) {
      logger.warn(`request-stats: ${this.config.path} is not valid JSON; starting empty (${String(error)})`)
      return
    }
    const document = readDocument(parsed)
    this.records = withinRetention(document.records, this.config.retentionDays, Date.now())
    this.prices = document.prices
    this.nextId = document.nextId
  }

  /**
   * Subscribe to settled-record and price notifications.
   * @param listener - called after each mutation.
   * @returns the disposer removing this listener.
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /**
   * Append one settled request and schedule a flush.
   * @param record - the measurement, without its identity.
   * @returns the identity the record was stored under.
   */
  append(record: Omit<RequestRecord, 'id'>): string {
    const id = `req-${this.nextId}`
    this.nextId += 1
    this.records.push({ ...record, id })
    // Prune against the wall clock, not against the record just appended: a
    // record arriving out of order (a late settlement, a backfill) would
    // otherwise shift the window back and delete newer history.
    this.records = withinRetention(this.records, this.config.retentionDays, Date.now())
    this.schedule()
    this.notify()
    return id
  }

  /**
   * Stored records, newest first.
   * @returns a detached array of the retained records.
   */
  list(): readonly RequestRecord[] {
    return [...this.records].reverse()
  }

  /** How many records the store currently holds. */
  get stored(): number {
    return this.records.length
  }

  /** The current price table. */
  get priceTable(): RequestPriceTable {
    return this.prices
  }

  /**
   * Replace the price table and flush it.
   * @param prices - complete replacement table.
   * @returns when the write is durable.
   */
  async setPrices(prices: RequestPriceTable): Promise<void> {
    this.prices = prices
    this.notify()
    await this.flush()
  }

  /** Notify listeners after one mutation, containing their failures. */
  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch {
        // A listener is an observer: its failure cannot cost the record.
      }
    }
    this.onChange()
  }

  /** Debounce the next flush, keeping one timer at a time. */
  private schedule(): void {
    if (this.timer !== undefined || this.closed) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.flush()
    }, this.config.flushDelayMs)
    this.timer.unref()
  }

  /**
   * Write the document now, serialized behind any earlier flush.
   * @returns when this flush is durable.
   */
  async flush(): Promise<void> {
    if (this.closed) return
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    const run = this.chain.then(() => this.write())
    // Keep the chain alive after a failed write so a later flush can retry.
    this.chain = run.catch(() => {})
    return run
  }

  /** Write the current state atomically. */
  private async write(): Promise<void> {
    const document: StoredDocument = {
      version: DOCUMENT_VERSION,
      nextId: this.nextId,
      records: this.records.map(record => ({ record })),
      prices: this.prices,
    }
    const text = `${JSON.stringify(document, null, 2)}\n`
    // The counter, not the next id, makes the name unique: two flushes can run
    // for the same document state, and a shared temporary name would let the
    // first rename remove the second one's file.
    this.writeSequence += 1
    const temporary = join(dirname(this.config.path), `.${process.pid}-${this.writeSequence}.tmp`)
    await mkdir(dirname(this.config.path), { recursive: true })
    await writeFile(temporary, text, 'utf8')
    await this.replace(temporary)
  }

  /**
   * Move the temporary document onto the store path.
   *
   * Windows refuses the rename while another handle holds either file — an
   * antivirus scan, a reader, or the file being opened during this very write —
   * so a transient refusal is retried briefly before it fails the flush. The
   * temporary file is removed on the failure path, because leaving it behind
   * would make the next run see a stale sibling.
   * @param temporary - path of the freshly written document.
   */
  private async replace(temporary: string): Promise<void> {
    const attempt = 5
    for (let index = 0; index < attempt; index += 1) {
      try {
        await rename(temporary, this.config.path)
        return
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        const transient = code === 'EBUSY' || code === 'EPERM' || code === 'EACCES'
        if (!transient || index === attempt - 1) {
          await unlink(temporary).catch(() => {})
          throw error
        }
        await new Promise(resolve => setTimeout(resolve, 10 * (index + 1)))
      }
    }
  }

  /**
   * Flush what is pending, then refuse later writes.
   *
   * The flush runs while the store is still writable: marking it closed first
   * would make the queued write observe the flag and skip, losing the records
   * that had not reached disk yet.
   * @returns when the final flush settled.
   */
  async close(): Promise<void> {
    if (this.closed) return
    await this.flush()
    this.closed = true
  }
}
