import { expect, test } from 'vitest'
import { milestones } from './milestones'
import type { LearnRecords } from './types'

const records = (over: Partial<LearnRecords>) => ({ attempts: [], fluency: [], reading: [], listening: [], writing: [], speaking: [], textbook: [], mainline: [], flags: [], ...over }) as unknown as LearnRecords

test('each count stands against its next round number, and the bar starts again after each step', () => {
  const reading = [{ at: '2026-12-01T10:00:00Z', words: 3000 }] as LearnRecords['reading']
  const listening = Array.from({ length: 12 }, (_, i) => ({ at: `2026-12-0${(i % 9) + 1}T10:00:00Z` })) as LearnRecords['listening']
  const all = milestones(records({ reading, listening }))
  expect(all.find((row) => row.key === 'words')).toMatchObject({ value: 3000, reached: 1000, next: 5000, share: 0.5 })
  expect(all.find((row) => row.key === 'listening')).toMatchObject({ value: 12, reached: 10, next: 20, share: 0.2 })
  expect(all.find((row) => row.key === 'writing')).toMatchObject({ value: 0, reached: undefined, next: 3, share: 0 })
})
