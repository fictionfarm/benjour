import type { Tense } from '@/learn/conjugation.mjs'
import { cellKey, missedConjugations, pickCell } from './fluency'
import type { ConjugationCell, FluencyRecord } from './types'

/* 顺手练变位 (pages/TodayQuick.tsx): how many lines its room holds, and which cells go on the sheet. */

const ROW = 42, HEAD = 34, FOOT = 34, PAD = 26

/** How many lines fit: nothing under one line's height, then a line every 42 px (eight at most), two columns from 820 px. */
export function sheetSize(width: number, height: number) {
  const rows = Math.min(8, Math.floor((height - HEAD - PAD) / ROW))
  if (rows < 1) return { count: 0, columns: 1, accents: false }
  // The accent strip takes a line's height of its own: it shows once two lines and the strip fit.
  const accents = height - HEAD - PAD - FOOT >= ROW * Math.min(2, rows) && rows > 1
  const fit = accents ? Math.min(8, Math.floor((height - HEAD - PAD - FOOT) / ROW)) : rows
  const columns = width >= 820 && fit >= 2 ? 2 : 1
  return { count: fit * columns, columns, accents }
}

/** `count` cells with no repeat: the ones last answered wrong first, then drawn like 变位速答 draws, from `verbs` when given. */
export function drawSheet(count: number, tenses: Tense[], history: FluencyRecord[], random: () => number, taken: ConjugationCell[] = [], verbs?: string[]): ConjugationCell[] {
  const cells = [...taken], keys = new Set(cells.map(cellKey))
  for (const missed of missedConjugations(history)) {
    if (cells.length >= count) break
    if (!keys.has(cellKey(missed))) { cells.push({ verb: missed.verb, tense: missed.tense, person: missed.person, ...(missed.gender ? { gender: missed.gender } : {}) }); keys.add(cellKey(missed)) }
  }
  for (let tries = 0; cells.length < count && tries < count * 12; tries++) {
    let cell: ConjugationCell
    try { cell = pickCell(tenses, history, random, cells.at(-1)?.verb, verbs) } catch { break }
    if (!keys.has(cellKey(cell))) { cells.push(cell); keys.add(cellKey(cell)) }
  }
  return cells
}
