import { expect, test } from 'vitest'
import { commonMistakes, weakPoints } from './practiceDiagnosis'
import type { Attempt, BankItem, WritingRecord } from './types'

test('weak points: enough first answers, lowest accuracy first, never a point answered right every time', () => {
  const items = new Map([['a', { id: 'a', point: 'articles' }], ['b', { id: 'b', point: 'negation' }], ['c', { id: 'c', point: 'present' }]] as [string, BankItem][])
  const answer = (itemId: string, correct: boolean, kind = 'first') => ({ itemId, correct, kind, at: '2026-12-01T10:00:00Z' }) as Attempt
  const attempts = [answer('a', false), answer('a', false), answer('a', true), answer('a', true), answer('b', false), answer('b', false), answer('b', false), answer('b', true),
    answer('c', true), answer('c', true), answer('c', true), answer('c', true), answer('b', false, 'review')]
  expect(weakPoints(attempts, items)).toEqual([{ point: 'negation', total: 4, right: 1 }, { point: 'articles', total: 4, right: 2 }])
  expect(weakPoints(attempts, items, new Set(['b']))).toEqual([{ point: 'articles', total: 4, right: 2 }])
})

test('common mistakes: counted by kind, most frequent first, with the latest of each', () => {
  const piece = (at: string, corrections: [string, string, string][]) => ({ at, corrections: corrections.map(([type, original, corrected]) => ({ type, original, corrected, explanationZh: '', accepted: true })) }) as unknown as WritingRecord
  const result = commonMistakes([piece('2026-12-01T10:00:00Z', [['accord', 'la petit maison', 'la petite maison'], ['conjugaison', 'je suis aller', 'je suis allé']]),
    piece('2026-12-10T10:00:00Z', [['accord', 'des jardin', 'des jardins']]), piece('2026-12-11T10:00:00Z', [])])
  expect(result).toMatchObject({ pieces: 2, total: 3 })
  expect(result.kinds.map((kind) => [kind.type, kind.count])).toEqual([['accord', 2], ['conjugaison', 1]])
  expect(result.kinds[0].latest[0]).toEqual({ original: 'des jardin', corrected: 'des jardins' })
})
