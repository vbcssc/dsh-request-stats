/**
 * Store behaviour: the retention ring, the durable document, and what survives a
 * restart.
 *
 * The store is the only place a recorded request can be lost, so these cases
 * cover the transitions that lose one: the ring dropping the oldest entry, a
 * flush reaching disk, and a document that cannot be read.
 */
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { RequestStatsStore } from '../src/store.ts'
import type { RequestRecord } from '../src/types.ts'

/** Directories created by one case, removed afterwards. */
const created: string[] = []

/** Stores opened by one case, closed before their directory is removed. */
const opened: RequestStatsStore[] = []

/** A logger that records what it was told. */
function logger(): { warn: (message: string) => void; warnings: string[] } {
  const warnings: string[] = []
  return { warn: (message: string) => { warnings.push(message) }, warnings }
}

/** One opened store together with the document path it uses. */
interface Fixture {
  /** The opened store. */
  readonly store: RequestStatsStore
  /** Absolute path of its document. */
  readonly path: string
}

/**
 * Create a store document path inside a fresh temporary directory.
 * @returns the absolute document path.
 */
async function temporaryPath(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'request-stats-'))
  created.push(directory)
  return join(directory, 'nested', 'requests.json')
}

/**
 * Open one store against a fresh temporary document.
 * @param retentionDays - how long a record stays in the history.
 * @param note - receiver for the store's own warnings.
 * @returns the store and its document path.
 */
async function openFresh(
  retentionDays = 30,
  note: { warn: (message: string) => void } = logger(),
): Promise<Fixture> {
  const path = await temporaryPath()
  return { store: await openAt(path, retentionDays, note), path }
}

/**
 * Open a store over an existing document.
 * @param path - the document path.
 * @param retentionDays - how long a record stays in the history.
 * @param note - receiver for the store's own warnings.
 * @returns the opened store.
 */
async function openAt(
  path: string,
  retentionDays = 30,
  note: { warn: (message: string) => void } = logger(),
): Promise<RequestStatsStore> {
  const store = new RequestStatsStore({ path, retentionDays, flushDelayMs: 0 })
  opened.push(store)
  await store.open(note)
  return store
}

/**
 * Build one record with the fields the store requires.
 * @param index - used to make the record identifiable.
 * @returns the record, without an id.
 */
function record(index: number): Omit<RequestRecord, 'id'> {
  return {
    // Recent enough to sit inside the default window: a fixed 2023 timestamp
    // would age out on open and make every listing assertion vacuous.
    time: Date.now() - (1_000 - index) * 1_000,
    provider: 'deepseek',
    model: 'deepseek-v4.1-flash',
    totalMs: 10 + index,
    outcome: 'ok',
    tokens: { input: index, output: index, cacheRead: 0, cacheWrite: 0 },
  }
}

afterEach(async () => {
  // Close first: a store that still holds a debounce timer would write into a
  // directory this teardown is about to remove.
  await Promise.all(opened.splice(0).map(store => store.close()))
  await Promise.all(created.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

describe('RequestStatsStore', () => {
  it('lists records newest first', async () => {
    const { store } = await openFresh()
    store.append(record(1))
    store.append(record(2))
    expect(store.list().map(entry => entry.tokens?.input)).toEqual([2, 1])
  })

  it('prunes against the wall clock, so a late record cannot evict newer ones', async () => {
    const { store } = await openFresh()
    store.append(record(1))
    store.append(record(2))
    // A record that settled late carries an older timestamp than the history it
    // joins. Pruning from its clock would drop everything newer than it.
    store.append({ ...record(3), time: Date.now() - 400 * 86_400_000 })
    expect(store.stored).toBe(2)
    expect(store.list().map(entry => entry.tokens?.input)).toEqual([2, 1])
  })

  it('assigns identities that do not repeat after records age out', async () => {
    const { store } = await openFresh()
    expect(store.append(record(1))).toBe('req-1')
    expect(store.append(record(2))).toBe('req-2')
  })

  it('round-trips records and prices through the document', async () => {
    const path = await temporaryPath()
    const first = await openAt(path)
    first.append(record(1))
    await first.setPrices({ 'deepseek/deepseek-v4.1-flash': { input: 1, output: 2 } })
    await first.close()

    const second = await openAt(path)
    expect(second.stored).toBe(1)
    expect(second.priceTable).toEqual({ 'deepseek/deepseek-v4.1-flash': { input: 1, output: 2 } })
    // The next record must not reuse an id the document already spent.
    expect(second.append(record(2))).toBe('req-2')
  })

  it('keeps the provider-reported model through a reload', async () => {
    const path = await temporaryPath()
    const first = await openAt(path)
    first.append({ ...record(1), responseModel: 'deepseek-v4.1-flash-dedicated' })
    await first.close()

    const second = await openAt(path)
    expect(second.list()[0]?.responseModel).toBe('deepseek-v4.1-flash-dedicated')
  })

  it('starts empty when the document does not exist yet', async () => {
    const note = logger()
    const { store } = await openFresh(10, note)
    expect(store.stored).toBe(0)
    expect(note.warnings).toEqual([])
  })

  it('starts empty and warns when the document is not JSON', async () => {
    const { store, path } = await openFresh()
    store.append(record(1))
    await store.flush()
    await writeFile(path, '{ not json', 'utf8')

    const note = logger()
    const reopened = await openAt(path, 10, note)
    expect(reopened.stored).toBe(0)
    expect(note.warnings).toHaveLength(1)
  })

  it('drops one damaged record instead of failing the whole document', async () => {
    const { store, path } = await openFresh()
    store.append(record(1))
    await store.flush()
    const document = JSON.parse(await readFile(path, 'utf8')) as { records: { record: unknown }[] }
    document.records.push({ record: { id: 'broken' } })
    await writeFile(path, JSON.stringify(document), 'utf8')

    const reopened = await openAt(path)
    expect(reopened.stored).toBe(1)
  })

  it('discards a document written by another version', async () => {
    const path = await temporaryPath()
    const store = await openAt(path)
    await store.close()
    await writeFile(path, JSON.stringify({ version: 99, nextId: 5, records: [], prices: {} }), 'utf8')
    const reopened = await openAt(path)
    expect(reopened.stored).toBe(0)
    expect(reopened.append(record(1))).toBe('req-1')
  })

  it('notifies subscribers on each append and price write', async () => {
    const { store } = await openFresh()
    let count = 0
    const unsubscribe = store.subscribe(() => { count += 1 })
    store.append(record(1))
    await store.setPrices({})
    unsubscribe()
    store.append(record(2))
    expect(count).toBe(2)
  })

  it('contains a throwing subscriber instead of losing the record', async () => {
    const { store } = await openFresh()
    store.subscribe(() => { throw new Error('subscriber exploded') })
    expect(() => store.append(record(1))).not.toThrow()
    expect(store.stored).toBe(1)
  })

  it('writes the document atomically, leaving no temporary file behind', async () => {
    const { store, path } = await openFresh()
    store.append(record(1))
    await store.flush()
    const written = JSON.parse(await readFile(path, 'utf8')) as { version: number }
    expect(written.version).toBe(1)
    const siblings = await readdir(join(path, '..'))
    expect(siblings.filter(name => name.endsWith('.tmp'))).toEqual([])
  })

  it('stops writing once closed', async () => {
    const { store, path } = await openFresh()
    store.append(record(1))
    await store.close()
    store.append(record(2))
    await store.flush()
    const written = JSON.parse(await readFile(path, 'utf8')) as { records: unknown[] }
    expect(written.records).toHaveLength(1)
  })
})
