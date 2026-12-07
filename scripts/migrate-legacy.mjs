/**
 * Move the legacy single-document history into one profile's directory.
 *
 * Before the store was split per profile, every profile appended to
 * `request-stats/requests.json`. That file cannot be split after the fact: no
 * record names the profile that wrote it, and the two profiles' requests look
 * identical. So the split happens by assigning the whole legacy document to one
 * profile, chosen here, rather than by guessing per record.
 *
 * Run with `node scripts/migrate-legacy.mjs <profile>`; the migration is a copy,
 * and the legacy file is left in place so the choice can be revised.
 */
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

const profile = process.argv[2]
if (profile === undefined || profile === '') {
  console.error('usage: node scripts/migrate-legacy.mjs <profile>')
  process.exit(2)
}

const home = process.env.DSH_HOME ?? join(homedir(), '.dsh')
const legacy = join(home, 'request-stats', 'requests.json')
const target = join(home, 'request-stats', profile, 'requests.json')

const document = JSON.parse(await readFile(legacy, 'utf8'))
const count = Array.isArray(document.records) ? document.records.length : 0
await mkdir(dirname(target), { recursive: true })
await copyFile(legacy, target)
console.log(`copied ${count} records -> ${target}`)
console.log(`left ${legacy} in place; delete it once the copy looks right`)
