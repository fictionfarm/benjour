import { expect, test } from 'vitest'
import { personalBests } from './personalBests'
import type { LearnRecords } from './types'

const records = (over: object) => ({ attempts: [], fluency: [], reading: [], listening: [], writing: [], speaking: [], textbook: [], mainline: [], flags: [], ...over }) as unknown as LearnRecords
const at = (day: number, hour = 10) => `2026-12-${String(day).padStart(2, '0')}T${hour}:00:00Z`
const best = (over: object) => Object.fromEntries(personalBests(records(over)).map((row) => [row.key, row.value]))

test('nothing set yet leaves nothing to show', () => expect(personalBests(records({}))).toEqual([]))
test('a day of reading is the sum of its records', () => {
  expect(best({ reading: [{ at: at(1), words: 300 }, { at: at(1, 11), words: 400 }, { at: at(5), words: 600 }] }).words).toBe('700')
})
test('a run of right answers stops at a wrong one and ignores the order in the file', () => {
  const grade = (day: number, correct: boolean) => ({ at: at(day), kind: 'first', itemId: 'x', correct })
  expect(best({ attempts: [grade(6, true), grade(1, true), grade(2, true), grade(3, false), grade(4, true), grade(5, true)] }).grammar).toBe('3')
})
test('the fastest conjugation is a right one, and a slip of the key does not count', () => {
  const answer = (ms: number, correct: boolean) => ({ at: at(1), kind: 'conjugation', correct, ms })
  expect(best({ fluency: [answer(90, true), answer(900, false), answer(2400, true), answer(3100, true)] }).verb).toBe('2.4')
})
test('the longest streak may be over', () => {
  expect(best({ reading: [1, 2, 3, 7, 8].map((day) => ({ at: at(day), words: 10 })) }).streak).toBe('3')
})
