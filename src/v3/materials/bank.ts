/** 题库（预先出好的题）的页面侧类型和请求。接口见 server/questionBank.mjs。 */
export type BankKind = 'literature' | 'cahiers' | 'textbook' | 'edito'
export type BankLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1'
export type BankLocator = { unit: 'paragraph' | 'page' | 'unit'; from: number; to: number } | { unit: 'track'; track: string }
export interface BankSetSummary {
  id: string; level: BankLevel; modality: 'reading' | 'listening'; titleZh?: string; points: number
  material: { kind: BankKind; id: string; label: string; locator?: BankLocator }
  counts: { choice: number; trueFalse: number; open: number; dictation: number }
}
export type BankQuestion = { id: string; points: number; promptFr: string } & (
  | { type: 'choice'; skill: 'comprehension' | 'vocabulary'; options: string[] }
  | { type: 'trueFalse' }
  | { type: 'open'; length: 'short' | 'long' }
  | { type: 'dictation'; audio?: { start: number; end: number } })
export interface BankSet extends BankSetSummary { audio?: { src: string }; questions: BankQuestion[] }
export interface DictationWord { op: 'ok' | 'accent' | 'missing' | 'extra'; expected?: string; written?: string }
export type BankGrading =
  | { by: 'local'; score: number; correct: boolean; verdictCorrect?: boolean; quoteMatched?: boolean }
  | { by: 'local'; score: number; accuracy: number; counts: { total: number; ok: number; accent: number; missing: number; extra: number }; words: DictationWord[] }
  | { by: 'model'; score: number; keyPoints: boolean[]; feedbackZh: string; languageZh: string; service: string; model?: string }
export interface BankAttempt { id: string; at: string; questionId: string; type: BankQuestion['type']; points: number; answer: string; grading: BankGrading }
export interface BankSolution {
  answer?: number | boolean; evidence?: string[]; justifications?: string[]; referenceAnswer?: string; keyPoints?: string[]; transcript?: string; explanationZh: string
}
export interface BankResult { record: BankAttempt; solution: BankSolution }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try { response = await fetch(path, init) } catch (error) {
    if (init?.signal?.aborted) throw error
    throw new Error('本机服务没有响应，请稍后再试。', { cause: error })
  }
  const payload = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) throw new Error(payload.error ?? `请求失败（${response.status}）。`)
  return payload
}
const query = (values: Record<string, string>) => new URLSearchParams(values).toString()

export const listBankSets = async (kind: BankKind, material: string, signal?: AbortSignal) =>
  (await request<{ sets: BankSetSummary[] }>(`/api/question-bank/sets?${query({ kind, material })}`, { signal })).sets
export const readBankSet = (kind: BankKind, material: string, id: string, signal?: AbortSignal) =>
  request<BankSet>(`/api/question-bank/set?${query({ kind, material, id })}`, { signal })
export const submitBankAnswer = (set: BankSetSummary, questionId: string, sessionId: string, answer: string) =>
  request<BankResult>('/api/question-bank/attempt', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: set.material.kind, material: set.material.id, set: set.id, questionId, sessionId, answer }) })

/** 题组是否落在当前这一节（段落或页）里；没有定位信息的题组算整份材料的。 */
export function bankSetCovers(set: BankSetSummary, range?: { unit: 'paragraph' | 'page'; from: number; to: number }) {
  const locator = set.material.locator
  if (!range || !locator || locator.unit !== range.unit) return true
  return locator.from <= range.to && locator.to >= range.from
}
