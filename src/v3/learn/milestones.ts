import { skillDays } from './pig'
import type { LearnRecords } from './types'

/* 我的 › 进步: what has piled up since the first day, each count against its next round number.
   The calendar says which days, the table how well; neither says how much in all. */

export interface Milestone { key: string; name: string; unit: string; value: number; reached?: number; next?: number; share: number }

const TRACKS: { key: string; name: string; unit: string; steps: number[]; count: (records: LearnRecords) => number }[] = [
  { key: 'days', name: '学习', unit: '天', steps: [7, 30, 60, 100, 200, 365, 500, 730, 1000], count: (records) => skillDays(records).size },
  { key: 'words', name: '读过', unit: '词', steps: [1000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000], count: (records) => records.reading.reduce((sum, record) => sum + (Number.isFinite(record.words) ? record.words : 0), 0) },
  { key: 'listening', name: '盲听', unit: '期', steps: [5, 10, 20, 50, 100, 200, 500], count: (records) => records.listening.length },
  { key: 'writing', name: '习作', unit: '篇', steps: [3, 10, 20, 50, 100, 200], count: (records) => records.writing.length },
  { key: 'speaking', name: '口语', unit: '次', steps: [3, 10, 20, 50, 100, 200], count: (records) => records.speaking.length },
  { key: 'aloud', name: '跟读与朗读', unit: '次', steps: [5, 10, 20, 50, 100, 200, 500], count: (records) => records.fluency.filter((record) => record.kind === 'shadow' || record.kind === 'reread').length },
  { key: 'conjugation', name: '变位', unit: '题', steps: [50, 100, 200, 500, 1000, 2000, 5000, 10000], count: (records) => records.fluency.filter((record) => record.kind === 'conjugation').length },
  { key: 'grammar', name: '语法题', unit: '题', steps: [50, 100, 200, 500, 1000, 2000, 5000, 10000], count: (records) => records.attempts.filter((attempt) => attempt.kind === 'first').length },
]

export function milestones(records: LearnRecords): Milestone[] {
  return TRACKS.map(({ key, name, unit, steps, count }) => {
    const value = count(records)
    const reached = steps.filter((step) => step <= value).at(-1), next = steps.find((step) => step > value)
    // The bar runs from the step already reached to the next one, so it starts again after each.
    const from = reached ?? 0
    return { key, name, unit, value, reached, next, share: next === undefined ? 1 : Math.max(0, Math.min(1, (value - from) / (next - from))) }
  })
}
