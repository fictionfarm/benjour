// 口语答辩 (练习 › 写与说) with the live examiner (server/liveExaminer.mjs), when 设置 › 语音与朗读 › 口语考官 is
// Google (用户 2026-12-13 提出). Same key, token and failure rules as the exam's oral; only the instruction differs.
//
// Where the debate material comes from, and so what the examiner may be told (checked 2026-12-13):
// - content/speaking/documents.json (练习 › 口语答辩 的 20 份「答辩材料」): written for the app, drafted by DeepSeek from
//   the task sheet docs/tasks/speaking-content.md (« 20 份原创答辩材料 », commit a0a265d, sheet removed later in 24efb90)
//   and reviewed by Claude (commit 1c7a1cb); invented news items, in the public repository. Not from a textbook, an exam paper or a magazine → its title, text and question go into the instruction.
// - content/mainline/prompts.json units (主线「今天」的口语): one-line prompts Claude wrote 2026-10-29 from the unit titles
//   of L'atelier A1/A2, not text from the book → the prompt goes in as the question.
// - Material prompts (?prompt=…, 从书库/教材/杂志/RFI 材料出的口语题): built on passages of those sources (literature,
//   cahiers, textbooks, magazines, RFI) → nothing of them is sent; the examiner asks the candidate what the question is.
// The page names only which material it is (an id); the text itself is looked up here, so nothing the page writes
// reaches the instruction.
import documentsFile from '../content/speaking/documents.json' with { type: 'json' }
import prompts from '../content/mainline/prompts.json' with { type: 'json' }
import { createLearnStore, learnDirectory } from './learn.mjs'
import { createLiveExaminerToken, debateInstruction, debatePlan, LiveExaminerError } from './liveExaminer.mjs'
import { SpeakingError } from './speaking.mjs'
import { oralExaminerServiceOf } from './voicePreferences.mjs'

const LEVELS = ['A1', 'A2', 'B1', 'B2']
export const LIVE_OFF_MESSAGE = '实时口语考官没有开启。请在「设置 › 语音与朗读」把口语考官改为 Google。'

/** { level, topic? } for a debate the page names: { documentId } | { bookId, unit, level } | { level } (material prompt, no topic). */
export function debateScene(input) {
  if (input?.documentId !== undefined) {
    const doc = documentsFile.documents.find((item) => item.id === input.documentId)
    if (!doc) throw new SpeakingError('答辩材料无效，考官没有接通。')
    return { level: doc.level, topic: { titleFr: doc.titleFr, textFr: doc.textFr, questionFr: doc.questionFr } }
  }
  const level = LEVELS.includes(input?.level) ? input.level : undefined
  if (!level) throw new SpeakingError('答辩等级无效，考官没有接通。')
  if (input.bookId !== undefined || input.unit !== undefined) {
    const speak = typeof input.bookId === 'string' && typeof input.unit === 'string' ? prompts.units[input.bookId]?.[input.unit]?.speak : undefined
    if (typeof speak !== 'string' || !speak) throw new SpeakingError('答辩材料无效，考官没有接通。')
    return { level, topic: { questionFr: speak } }
  }
  return { level }
}

/** One single-use token for a 口语答辩 conversation; the page never receives the key. A failure is a fixed reason, nothing else is tried. */
export async function speakingLiveToken(input, { directory = learnDirectory(), liveToken = createLiveExaminerToken } = {}) {
  const scene = debateScene(input)
  if (input.handle !== undefined && typeof input.handle !== 'string') throw new SpeakingError('考官会话的续接信息无效，请重新开始对话。')
  const settings = await createLearnStore(directory).settings()
  if (oralExaminerServiceOf(settings) !== 'google') throw new SpeakingError(LIVE_OFF_MESSAGE, 409)
  try { return await liveToken({ level: scene.level, instruction: debateInstruction(scene), plan: debatePlan(scene.level), ...(input.handle === undefined ? {} : { handle: input.handle }) }) }
  catch (error) { throw new SpeakingError(error instanceof LiveExaminerError ? error.message : '考官没有接通，请稍后重试。', error instanceof LiveExaminerError ? error.statusCode : 502) }
}
