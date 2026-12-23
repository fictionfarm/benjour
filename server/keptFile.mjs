import { createHash } from 'node:crypto'
import { lstat } from 'node:fs/promises'

/* A content file read many times a minute (the exercise banks, once per unit for every request that asks where the
   learner is): its text and its SHA-256 are kept for as long as its size and modification time stay the same.
   Hashing the banks again for each unit made every such request take about a second (2026-12-15). The file is still
   opened by the caller's own reader, so its link and path checks apply to every fresh read. */
const kept = new Map()
/** @returns {Promise<{ raw: string, sha256: string }>} */
export async function keptFile(path, read) {
  const info = await lstat(path), stamp = `${info.size}:${info.mtimeMs}:${info.ino}`
  const known = kept.get(path)
  if (known?.stamp === stamp) return known.value
  const raw = await read()
  const value = { raw, sha256: createHash('sha256').update(raw).digest('hex') }
  kept.set(path, { stamp, value })
  return value
}
