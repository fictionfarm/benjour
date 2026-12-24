import type { LevelProgress } from './types'
export function levelLine(progress?: LevelProgress) {
  // A mock of fewer than four parts has no total out of 100 and is never judged: it is counted, apart.
  const partial = progress?.partial ? `不满四项的模拟考 ${progress.partial} 套` : ''
  if (!progress?.completed) return partial || '还没做过模拟考'
  const date = progress.passedAt ? new Date(progress.passedAt) : null
  const day = date ? `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` : ''
  return `模拟考 ${progress.completed} 套 · ${progress.bestTotal === null ? '待自评' : `最好 ${progress.bestTotal}/100`}${day ? ` · 已于 ${day} 通过` : ''}${partial ? ` · ${partial}` : ''}`
}
