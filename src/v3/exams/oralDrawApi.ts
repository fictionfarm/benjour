import { fetchJson } from '../api'
import type { ExamPage, ExamSection } from './types'

/** 口语抽题（docs/oral-draw.md）。题池不发给页面，只有抽到的几项。 */
export type OralDrawKind = 'interview' | 'cards' | 'situations' | 'topics' | 'documents'
export interface OralDrawRule { count: number; choose: number }
export interface OralDrawPart { id: string; number: number; titleFr: string; kind: OralDrawKind; draw: OralDrawRule | null; instructionFr?: string; note?: string }
export interface OralDrawPage { file: string; number: number; examId?: string }
export interface OralDrawItem { id: string; title?: string; text?: string; role?: string; pages?: OralDrawPage[] }
export interface OralDrawnPart { partId: string; items: OralDrawItem[]; chosen: string | null }
export type OralDrawState = { available: false; drawn: null } | {
  available: true; parts: OralDrawPart[]; locked: boolean; choiceLocked: boolean; stale?: boolean
  drawn: { at: string; parts: OralDrawnPart[] } | null
}

export const oralDrawApi = {
  state: (activityId: string, signal?: AbortSignal) => fetchJson<OralDrawState>(`/api/learn/exams/oral-draw?activity=${encodeURIComponent(activityId)}`, { signal }),
  draw: (activityId: string) => fetchJson<OralDrawState>('/api/learn/exams/oral-draw', { method: 'POST', body: JSON.stringify({ activityId }) }),
  choose: (activityId: string, partId: string, itemId: string) => fetchJson<OralDrawState>('/api/learn/exams/oral-choose', { method: 'POST', body: JSON.stringify({ activityId, partId, itemId }) }),
}

const nouns: Record<OralDrawKind, string> = { interview: '', cards: '张卡片', situations: '个情景', topics: '个题目', documents: '份文档' }
/** 「抽 6 张卡片」「抽 2 个情景，选 1 个」「不抽题」。 */
export function drawRuleLabel(part: Pick<OralDrawPart, 'kind' | 'draw'>) {
  if (!part.draw) return '不抽题'
  const noun = nouns[part.kind]
  return part.draw.choose < part.draw.count ? `抽 ${part.draw.count} ${noun}，选 1 ${noun.slice(0, 1)}` : `抽 ${part.draw.count} ${noun}`
}

/** Where an item's page sits in the reader: the candidate pages or the rubric column, and its index there. */
export function locatePage(section: Pick<ExamSection, 'pages' | 'rubricPages'>, examId: string, page: OralDrawPage): { tab: 'candidate' | 'rubric'; index: number } | null {
  const same = (p: ExamPage) => p.file === page.file && p.number === page.number && (p.examId ?? examId) === (page.examId ?? examId)
  const rubric = section.rubricPages.findIndex(same)
  if (rubric >= 0) return { tab: 'rubric', index: rubric }
  const candidate = section.pages.findIndex(same)
  return candidate >= 0 ? { tab: 'candidate', index: candidate } : null
}
