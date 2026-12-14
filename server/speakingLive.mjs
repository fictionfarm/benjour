// 口语答辩 (练习 › 写与说) with the live examiner (server/liveExaminer.mjs), when 设置 › 语音与朗读 › 口语考官 is
// Google (用户 2026-12-13 提出). Same key, token and failure rules as the exam's oral; only the instruction differs.
//
// Where the debate material comes from, and so what the examiner may be told (checked 2026-12-13):
// - content/speaking/documents.json (练习 › 口语答辩 的 20 份「答辩材料」): written for the app, drafted by DeepSeek from
//   the task sheet docs/tasks/speaking-content.md (« 20 份原创答辩材料 », commit a0a265d, sheet removed later in 24efb90)
//   and reviewed by Claude (commit 1c7a1cb); invented news items, in the public repository. Not from a textbook, an exam paper or a magazine → its title, text and question go into the instruction.
// - content/mainline/prompts.json units (主线「今天」的口语): one-line prompts Claude wrote 2026-10-29 from the unit titles
//   of L'atelier A1/A2, not text from the book → the prompt goes in as the question.
// - Material prompts (?prompt=…, 从书库/教材/杂志/RFI 材料出的口语题): the question was drafted from a passage of those
//   sources and is kept in this profile's own cache with the sentences it rests on (server/materialPrompts.mjs).
//   Since 2026-12-13 (用户定：为了让对话者知道内容，题目和材料文字可以由服务端取出写进指令) the question, the
//   material's label and those sentences go into the instruction; the passage as a whole and any audio do not.
// The page names only which material it is (an id); the text itself is looked up here, so nothing the page writes
// reaches the instruction.
import documentsFile from '../content/speaking/documents.json' with { type: 'json' }
import prompts from '../content/mainline/prompts.json' with { type: 'json' }
import { createLearnStore, learnDirectory } from './learn.mjs'
import { cleanLiveTurns, createLiveExaminerToken, debateInstruction, debatePlan, LiveExaminerError, liveTranscriptText } from './liveExaminer.mjs'
import { readMaterialPrompt } from './materialPrompts.mjs'
import { debateRubric, OralScoringError, scoreOral } from './oralScoring.mjs'
import { copyAudioAnalysis, validAudioAnalysis } from './audioAnalysisShape.mjs'
import { SpeakingError } from './speaking.mjs'
import { oralExaminerServiceOf } from './voicePreferences.mjs'

const LEVELS = ['A1', 'A2', 'B1', 'B2']
export const LIVE_OFF_MESSAGE = '实时口语考官没有开启。请在「设置 › 语音与朗读」把口语考官改为 Google。'

/** { level, topic? } for a debate the page names: { documentId } | { bookId, unit, level } | { level } (no topic: the examiner asks). A material prompt ({ promptId }) is read by liveScene. */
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

/** As debateScene, and a material prompt by its id: read from this profile's cache, never taken from the page. */
export async function liveScene(input, { directory = learnDirectory(), readPrompt = readMaterialPrompt } = {}) {
  if (input?.promptId === undefined) return debateScene(input)
  let prompt
  try { prompt = await readPrompt(input.promptId, { directory }) } catch { throw new SpeakingError('这道材料口语题在本机找不到了，考官没有接通。请回到材料重新出题。', 404) }
  if (prompt.kind !== 'speaking') throw new SpeakingError('答辩材料无效，考官没有接通。')
  return { level: LEVELS.includes(prompt.level) ? prompt.level : 'B2', topic: { titleFr: prompt.material.label, textFr: (prompt.evidence ?? []).join(' '), questionFr: prompt.questionFr } }
}

/** One single-use token for a 口语答辩 conversation; the page never receives the key. A failure is a fixed reason, nothing else is tried. */
export async function speakingLiveToken(input, { directory = learnDirectory(), liveToken = createLiveExaminerToken, readPrompt } = {}) {
  if (input?.handle !== undefined && typeof input.handle !== 'string') throw new SpeakingError('考官会话的续接信息无效，请重新开始对话。')
  const settings = await createLearnStore(directory).settings()
  if (oralExaminerServiceOf(settings) !== 'google') throw new SpeakingError(LIVE_OFF_MESSAGE, 409)
  const scene = await liveScene(input, { directory, ...(readPrompt ? { readPrompt } : {}) })
  try { return await liveToken({ level: scene.level, instruction: debateInstruction(scene), plan: debatePlan(scene.level), ...(input.handle === undefined ? {} : { handle: input.handle }) }) }
  catch (error) { throw new SpeakingError(error instanceof LiveExaminerError ? error.message : '考官没有接通，请稍后重试。', error instanceof LiveExaminerError ? error.statusCode : 502) }
}

/**
 * The examiner's mark after a 口语答辩 held with the live examiner (用户 2026-12-13 定). There is no official rubric for
 * it: the items of « expression d'un point de vue + discussion » for the level, out of 20 (server/oralScoring.mjs),
 * by Google Gemini. `input`: the scene as for the token, `turns` (both sides, as the page kept them) and the recording's
 * `audioAnalysis` when there is one; `wave` is the learner's recording of the conversation, heard by the model itself
 * (uploaded through Google's Files API and deleted there once the mark is over). → { level, points, maxPoints, model,
 * criteria, adviceZh, heard }. A failure is a fixed reason.
 */
export async function speakingLiveScore(input, { directory = learnDirectory(), score = scoreOral, scoringDeps = {}, readPrompt, wave, signal } = {}) {
  const settings = await createLearnStore(directory).settings()
  if (oralExaminerServiceOf(settings) !== 'google') throw new SpeakingError(LIVE_OFF_MESSAGE, 409)
  const scene = await liveScene(input, { directory, ...(readPrompt ? { readPrompt } : {}) }), turns = cleanLiveTurns(input.turns)
  if (!turns?.some((turn) => turn.role === 'candidate')) throw new SpeakingError('对话里没有你的发言，考官没有评分。')
  if (input.audioAnalysis !== undefined && input.audioAnalysis !== null && !validAudioAnalysis(input.audioAnalysis)) throw new SpeakingError('录音分析无效，考官没有评分。')
  const rubric = debateRubric(scene.level)
  try {
    const output = await score({ level: rubric.level, items: rubric.items, official: rubric.official,
      promptText: [scene.topic?.titleFr, scene.topic?.textFr, scene.topic?.questionFr].filter(Boolean).join('\n'),
      transcript: liveTranscriptText(turns).slice(0, 60000), audioAnalysis: input.audioAnalysis ? copyAudioAnalysis(input.audioAnalysis) : null, waves: wave ? [wave] : [], effort: settings.reasoningEffort }, { signal }, scoringDeps)
    const exercise = output.exercises[0]
    return { level: rubric.level, points: exercise.criteria.reduce((sum, criterion) => sum + criterion.points, 0), maxPoints: exercise.maxPoints, model: output.model, criteria: exercise.criteria, adviceZh: exercise.adviceZh, heard: (output.heard ?? 0) > 0 }
  } catch (error) { throw new SpeakingError(error instanceof OralScoringError ? error.message : '考官评分失败，请重试。', error instanceof OralScoringError ? error.statusCode : 502) }
}

export const SCORE_WAVE_MAX_BYTES = 121 * 1024 * 1024
/**
 * The body of POST /api/speaking/live-score: JSON, or (Content-Type application/octet-stream) the same JSON and the
 * recording in one body: 4 bytes (the JSON's length, big-endian), the JSON in UTF-8, then the WAVE.
 * → { input, wave } (`wave` undefined when there is none).
 */
export function readScoreBody(bytes, contentType) {
  const bad = () => new SpeakingError('评分请求格式无效，考官没有评分。')
  try {
    if (!/^application\/octet-stream/iu.test(String(contentType ?? ''))) return { input: JSON.parse(bytes.toString('utf8')) }
    const length = bytes.readUInt32BE(0)
    if (length > 2_000_000 || 4 + length > bytes.length) throw bad()
    const wave = bytes.subarray(4 + length)
    return { input: JSON.parse(bytes.toString('utf8', 4, 4 + length)), ...(wave.length ? { wave: Buffer.from(wave) } : {}) }
  } catch { throw bad() }
}
