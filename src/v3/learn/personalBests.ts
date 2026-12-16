import { wordsPerMinute } from './fluency'
import { skillDays } from './pig'
import { localDate } from './schedule'
import type { LearnRecords } from './types'

/* 我的 › 进步 › 最好成绩: the best single day, round or answer so far, with the day it was set. 里程碑 counts how much in
   all; the calendar's head has the streak running now. A best that nothing has set yet is left out. */
export interface PersonalBest { key: string; name: string; value: string; unit: string; day: string }

/** The longest run of right answers, in the order they were given. */
function longestRun(answers: { at: string; correct: boolean }[]) {
  let run = 0, best = { count: 0, at: '' }
  for (const answer of [...answers].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    run = answer.correct ? run + 1 : 0
    if (run > best.count) best = { count: run, at: answer.at }
  }
  return best
}
const top = <T>(list: T[], score: (item: T) => number) => list.reduce<{ item: T; score: number } | undefined>((best, item) => {
  const value = score(item)
  return Number.isFinite(value) && value > 0 && (!best || value > best.score) ? { item, score: value } : best
}, undefined)

export function personalBests(records: LearnRecords): PersonalBest[] {
  const rows: PersonalBest[] = []
  const add = (key: string, name: string, value: number | string, unit: string, at: string) => rows.push({ key, name, value: typeof value === 'number' ? value.toLocaleString('en-US') : value, unit, day: localDate(at) })

  let run = 0, before = '', longest = { count: 0, day: '' }
  for (const day of [...skillDays(records).keys()].sort()) {
    const next = before && new Date(`${before}T12:00:00`)
    if (next) next.setDate(next.getDate() + 1)
    run = next && localDate(next) === day ? run + 1 : 1
    before = day
    if (run > longest.count) longest = { count: run, day }
  }
  if (longest.count > 1) rows.push({ key: 'streak', name: '连续学习', value: String(longest.count), unit: '天', day: longest.day })

  const read = new Map<string, { at: string; words: number }>()
  for (const record of records.reading) if (record.words > 0) { const day = localDate(record.at); read.set(day, { at: record.at, words: (read.get(day)?.words ?? 0) + record.words }) }
  const words = top([...read.values()], (day) => day.words)
  if (words) add('words', '一天读得最多', words.score, '词', words.item.at)

  const aloud = top(records.fluency.filter((record) => record.kind === 'reread'), (record) => wordsPerMinute(record.words, record.seconds))
  if (aloud) add('aloud', '朗读最快', Math.round(aloud.score), '词 / 分', aloud.item.at)

  const conjugation = records.fluency.filter((record) => record.kind === 'conjugation')
  // Under half a second is a slip of the key, not an answer.
  const fastest = top(conjugation.filter((record) => record.correct && record.ms >= 500), (record) => 1 / record.ms)
  if (fastest) add('verb', '变位答得最快', (fastest.item.ms / 1000).toFixed(1), '秒', fastest.item.at)
  const verbs = longestRun(conjugation)
  if (verbs.count > 1) add('verbs', '变位连对', verbs.count, '题', verbs.at)
  const grammar = longestRun(records.attempts.filter((attempt) => attempt.kind === 'first'))
  if (grammar.count > 1) add('grammar', '语法首答连对', grammar.count, '题', grammar.at)

  const heard = top(records.listening.filter((record) => record.total > 0), (record) => record.correct / record.total + record.total / 1e6)
  if (heard) add('listening', '盲听最好', `${heard.item.correct} / ${heard.item.total}`, '题', heard.item.at)
  const spoken = top(records.speaking.filter((record) => record.score && record.score.maxPoints > 0), (record) => record.score!.points / record.score!.maxPoints)
  if (spoken) add('speaking', '口语答辩最高', `${Math.round(spoken.score * 100)}%`, '', spoken.item.at)
  return rows
}
