import { createLearnStore, learnDirectory } from './learn.mjs'
import { preferredInstalledModelId, TranscriptionNoSpeechError, transcribeWaveBuffer } from './transcription.mjs'
import { googleTranscribeWave } from './googleVoice.mjs'
import { transcriptionServiceOf } from './voicePreferences.mjs'

const MAX_SPEECH_SECONDS = 10 * 60
export const MAX_SPEECH_BYTES = 44 + 16_000 * 4 * MAX_SPEECH_SECONDS

export class SpeakingError extends Error {
  constructor(message, statusCode = 400) {
    super(message)
    this.statusCode = statusCode
  }
}

export async function readSpeechBody(request, limit = MAX_SPEECH_BYTES) {
  const type = String(request.headers['content-type'] ?? '')
  if (!type.startsWith('audio/wav')) throw new SpeakingError('录音格式不对：需要单声道 16 kHz WAVE。', 415)
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw new SpeakingError('录音超过 10 分钟，请分段录。', 413)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

// Whisper invents subtitle credits over silence or noise at the edges (« Sous-titrage MFP. »,
// « Sous-titres réalisés par la communauté d'Amara.org »). A learner never says them, so a leading or
// trailing sentence that is only such a credit is dropped; text in the middle is never touched.
const creditWords = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? ''
const SUBTITLE_CREDIT = /^(?:sous titr(?:age|es?)(?: [a-z0-9 ]{0,48})?|(?:[a-z ]{0,48} )?amara org)$/u
export function stripSubtitleCredits(text) {
  let rest = String(text ?? '').trim(), changed = true
  while (changed && rest) {
    changed = false
    // A full stop inside a word (« Amara.org ») is not a sentence end.
    const head = /^(?:[^.!?]|[.!?](?=\S)){1,80}[.!?]*(?:\s+|$)/u.exec(rest)
    if (head && SUBTITLE_CREDIT.test(creditWords(head[0]))) { rest = rest.slice(head[0].length).trim(); changed = true; continue }
    const tail = /(?:^|[.!?]\s+)((?:[^.!?]|[.!?](?=\S)){1,80}[.!?]*)$/u.exec(rest)
    if (tail && SUBTITLE_CREDIT.test(creditWords(tail[1]))) { rest = rest.slice(0, rest.length - tail[1].length).trim(); changed = true }
  }
  return /[\p{L}\p{N}]/u.test(rest) ? rest : ''
}

/** The learner's own recording only: 设置 › 语音与朗读 › 语音转写 decides between this Mac and Google.
    `settingsDirectory`: the learn folder whose settings to read; `service` overrides it (tests). A Google failure is
    reported as is, never retried on this Mac. Textbook, Édito and library audio never comes through here. */
export async function transcribeSpeech(buffer, { service, settingsDirectory, google = googleTranscribeWave, ...options } = {}) {
  const chosen = service ?? transcriptionServiceOf(await createLearnStore(settingsDirectory ?? learnDirectory()).settings().catch(() => ({})))
  if (chosen === 'google') {
    const result = await google(buffer, { signal: options.signal })
    const text = stripSubtitleCredits(result.text)
    if (!text) return { text: '', segments: [], noSpeech: true, modelId: result.model, modelLabel: `Google ${result.model}`, truncated: false }
    return { text, segments: [], modelId: result.model, modelLabel: `Google ${result.model}`, audioSeconds: result.audioSeconds, truncated: false }
  }
  const modelId = options.modelId ?? preferredInstalledModelId()
  if (!modelId) throw new SpeakingError('还没有安装本机转写模型。请到 设置 → 语音转写 下载或导入。', 409)
  let result
  try { result = await transcribeWaveBuffer(buffer, modelId, options) } catch (error) {
    // Silence, noise or music: say so instead of showing text Whisper invented.
    if (error instanceof TranscriptionNoSpeechError) return { text: '', segments: [], noSpeech: true, modelId, truncated: false }
    throw error
  }
  return {
    text: stripSubtitleCredits(result.text),
    segments: result.segments.map((segment) => ({ ...segment, text: stripSubtitleCredits(segment.text) })).filter((segment) => segment.text),
    modelId: result.modelId,
    modelLabel: result.modelLabel,
    audioSeconds: result.audioSeconds,
    inferenceMs: result.inferenceMs,
    truncated: result.truncated,
  }
}
