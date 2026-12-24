import { afterEach, expect, it } from 'vitest'
import { unitProgress } from './mainline.mjs'
import { makeSession, sessionProgress } from './coreSession.mjs'
import { registerUnitExerciseSource } from './unitExercises.mjs'
import { emptyRecords, fixtureBook } from './mainlineFixture'
import { candidatesFor, exerciseSummary, REVIEWS_A_ROUND } from '../v3/learn/mainline'
import type { UnitExercise } from './unitExercises.mjs'

const removers: (() => void)[] = []
afterEach(() => removers.splice(0).forEach((remove) => remove()))
function fixture(total: number, done: number) {
  const book = fixtureBook('latelier-b1', ['1']), records = emptyRecords()
  const items: UnitExercise[] = Array.from({ length: total }, (_, i) => ({ id: `bk-invente-${i}`, level: 'B1', point: '', type: 'cloze', prompt: 'Elle visite ___.', answer: 'Oslo', accept: [], source: 'books', sourceRef: { kind: 'book', id: 'invented', label: 'Inventé' }, exerciseKind: 'external', explanationZh: '' }))
  removers.push(registerUnitExerciseSource('books-limit', () => items))
  records.attempts = items.slice(0, done).map((item) => ({ itemId: item.id, kind: 'first', sourceRef: item.sourceRef, unitRef: { ...book.sourceRef, unit: '1' }, at: '2026-10-29T10:00:00Z', sessionId: 'invented', answer: 'wrong', correct: false, ms: 100 }))
  return { items, records, current: unitProgress(book, book.units[0], [book], records, []), book }
}
it.each([[75, 59, 'active'], [75, 60, 'complete'], [7, 6, 'active'], [7, 7, 'complete']] as const)('completes at min(all,60): %i / %i', (total, done, status) => {
  const { current, records } = fixture(total, done), snapshot = JSON.stringify(records)
  expect(current.focusTarget).toBe(Math.min(total, 60)); expect(current.steps[1].status).toBe(status)
  candidatesFor(current, records, '2026-10-29')
  expect(JSON.stringify(records)).toBe(snapshot)
})
it('takes the next unseen items in order, stops at 60, and reserves the rest for extras', () => {
  const { current, records, items } = fixture(75, 59)
  expect(candidatesFor(current, records, '2026-10-29').itemIds).toEqual([items[59].id])
  expect(candidatesFor(current, records, '2026-10-29', 'extra').itemIds).toEqual(items.slice(59, 69).map((i) => i.id))
})
it('does not block the core after focus completion and still offers remaining book questions in extras', () => {
  const { current, records, items, book } = fixture(75, 60)
  // Keep old items out of the due review window in this particular case.
  const candidates = candidatesFor(current, records, '2026-10-29'); candidates.reviewIds = []
  expect(candidates.itemIds).toEqual([])
  const session = makeSession({ current, records, today: '2026-10-29', at: '2026-10-29T10:00:00Z', candidates })!
  expect(session.tasks[1].kind).toBe('focus-complete')
  expect(sessionProgress(session, records, [book]).tasks[1].included).toBe(false)
  expect(candidatesFor(current, records, '2026-10-29', 'extra').itemIds).toEqual(items.slice(60, 70).map((i) => i.id))
  expect(exerciseSummary(items)).toContain('练习书 75 题')
})
it('a round takes twenty reviews at most: what was missed first, then the longest due; the rest stay due', () => {
  // Fifty missed on the 20th and nine on the 26th: all of them are due by the 29th.
  const { current, records, items } = fixture(75, 59)
  records.attempts = records.attempts.map((attempt, at) => ({ ...attempt, at: at < 9 ? '2026-10-26T10:00:00Z' : '2026-10-20T10:00:00Z' }))
  const { reviewIds = [], itemIds } = candidatesFor(current, records, '2026-10-29')
  expect(itemIds).toEqual([items[59].id])
  expect(reviewIds).toHaveLength(REVIEWS_A_ROUND)
  expect(reviewIds.every((id) => items.slice(9, 59).some((item) => item.id === id))).toBe(true)
  expect(candidatesFor(current, records, '2026-10-29', 'extra').reviewIds).toHaveLength(REVIEWS_A_ROUND)
  // Forty of the old ones were answered right: due for longer than the nine misses of the 26th, and still after them.
  records.attempts = records.attempts.map((attempt, at) => ({ ...attempt, correct: at >= 9 && at < 49 }))
  const mixed = candidatesFor(current, records, '2026-10-29').reviewIds ?? []
  expect(mixed).toHaveLength(REVIEWS_A_ROUND)
  expect(mixed.slice(0, 10).sort()).toEqual(items.slice(49, 59).map((item) => item.id).sort())
  expect(mixed.slice(10, 19).sort()).toEqual(items.slice(0, 9).map((item) => item.id).sort())
  expect(items.slice(9, 49).some((item) => item.id === mixed[19])).toBe(true)
})
