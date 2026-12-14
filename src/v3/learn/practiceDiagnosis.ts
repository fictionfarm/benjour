import type { Attempt, BankItem, CorrectionType, WritingRecord } from './types'

/* 练习's two diagnoses: the grammar points whose first answers go wrong most, and the kinds of
   correction a learner's writing keeps getting. Both read the records only. */

export interface WeakPoint { point: string; total: number; right: number }
/** Points with at least `least` first answers, lowest accuracy first; a point answered right every time is not weak. */
export function weakPoints(attempts: Attempt[], items: Map<string, BankItem>, excluded: Set<string> = new Set(), least = 4, most = 8): WeakPoint[] {
  const points = new Map<string, WeakPoint>()
  for (const attempt of attempts) {
    if (attempt.kind !== 'first' || excluded.has(attempt.itemId)) continue
    const item = items.get(attempt.itemId), point = item?.practicePoint ?? item?.point
    if (!point) continue
    const entry = points.get(point) ?? { point, total: 0, right: 0 }
    entry.total += 1
    if (attempt.correct) entry.right += 1
    points.set(point, entry)
  }
  return [...points.values()].filter((entry) => entry.total >= least && entry.right < entry.total)
    .sort((a, b) => a.right / a.total - b.right / b.total || b.total - a.total).slice(0, most)
}

export interface MistakeKind { type: CorrectionType; count: number; latest: { original: string; corrected: string }[] }
/** Corrections of every piece, counted by kind (most frequent first), each with its latest few. */
export function commonMistakes(writing: WritingRecord[], examples = 4): { pieces: number; total: number; kinds: MistakeKind[] } {
  const kinds = new Map<CorrectionType, MistakeKind>()
  const pieces = [...writing].filter((piece) => piece.corrections.length > 0).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  for (const piece of pieces) for (const fix of piece.corrections) {
    const entry = kinds.get(fix.type) ?? { type: fix.type, count: 0, latest: [] }
    entry.count += 1
    if (entry.latest.length < examples && fix.original.trim() && fix.corrected.trim() && !entry.latest.some((shown) => shown.original === fix.original && shown.corrected === fix.corrected)) entry.latest.push({ original: fix.original, corrected: fix.corrected })
    kinds.set(fix.type, entry)
  }
  const sorted = [...kinds.values()].sort((a, b) => b.count - a.count)
  return { pieces: pieces.length, total: sorted.reduce((sum, kind) => sum + kind.count, 0), kinds: sorted }
}
