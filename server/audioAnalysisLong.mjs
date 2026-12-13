// A whole conversation's recording, analysed after a live examiner conversation ends (用户 2026-12-13 定：考试结束后
// 的分析自动做). The service and model are the existing recording analysis (server/audioAnalysis.mjs: Gemini
// generateContent with inline audio), whose one request carries at most 20 MB, about 7 minutes of this app's WAVE.
//
// Limits read in the official docs 2026-12-13 (aistudio.google.com/docs/audio, /docs/files.md): a prompt may hold
// 9.5 hours of audio at 32 tokens a second, but an inline request is capped at 20 MB in all; longer audio is meant to
// go through the Files API (resumable upload, kept 48 hours on Google's side). This module does not use the Files API:
// nothing of the learner's stays stored at Google, and no request shape is used that the app has not already run.
// Instead a long recording is cut into pieces of at most LONG_SEGMENT_SECONDS at a quiet moment, each piece is analysed
// by the existing request, and the results are put together. Every piece is analysed or the whole analysis fails with
// that piece's reason: nothing is dropped silently, and the result says how long the audio was and how many pieces.
import { analyzeRecording, AudioAnalysisError } from './audioAnalysis.mjs'
import { MAX_FILLERS, MAX_PRONUNCIATION_ISSUES, MAX_SUGGESTIONS } from './audioAnalysisShape.mjs'

export const LONG_SEGMENT_SECONDS = 6.5 * 60
/** An oral lasts 30 minutes at most (DALF C1); several conversations of one oral may add up to more. */
export const LONG_MAX_SECONDS = 60 * 60
export const LONG_MAX_BYTES = 120 * 1024 * 1024
const QUIET_SEARCH_SECONDS = 15
const QUIET_WINDOW_SECONDS = 0.3
const TRANSCRIPT_LIMIT = 12_000

/** The learner's side of a conversation: the other voice is silence on this recording. Fixed text, written here. */
export const LONG_CONTEXT = '这是一场口语对话里学习者一侧的录音；考官说话时这一侧是静音。考官说话期间的静音不算停顿，语速只按学习者开口的时段估算。'

/** A mono 16-bit PCM WAVE as the app records it → { sampleRate, data } (the samples' bytes). */
export function readPcm16Wave(buffer) {
  const bad = () => new AudioAnalysisError('录音格式不支持：需要应用录制的 WAVE（PCM）音频。', 415, 'unsupported_format')
  if (!Buffer.isBuffer(buffer) || buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') throw bad()
  let format, data
  for (let offset = 12; offset + 8 <= buffer.length;) {
    const id = buffer.toString('ascii', offset, offset + 4), size = buffer.readUInt32LE(offset + 4), start = offset + 8, end = start + size
    if (end > buffer.length) throw bad()
    if (id === 'fmt ' && size >= 16) format = { encoding: buffer.readUInt16LE(start), channels: buffer.readUInt16LE(start + 2), sampleRate: buffer.readUInt32LE(start + 4), bits: buffer.readUInt16LE(start + 14) }
    else if (id === 'data') data = buffer.subarray(start, end)
    offset = end + (size % 2)
  }
  if (!format || format.encoding !== 1 || format.bits !== 16 || format.channels !== 1 || format.sampleRate < 8_000 || format.sampleRate > 96_000 || !data?.length || data.length % 2) throw bad()
  return { sampleRate: format.sampleRate, data }
}

function pcm16Wave(data, sampleRate) {
  const out = Buffer.allocUnsafe(44 + data.length)
  out.write('RIFF', 0, 'ascii'); out.writeUInt32LE(36 + data.length, 4); out.write('WAVE', 8, 'ascii'); out.write('fmt ', 12, 'ascii')
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(sampleRate, 24)
  out.writeUInt32LE(sampleRate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36, 'ascii'); out.writeUInt32LE(data.length, 40)
  data.copy(out, 44)
  return out
}

/** The quietest moment in the last seconds before `limit` (a sample index), so a word is not cut in two. */
function quietCut(data, from, limit, sampleRate) {
  const window = Math.max(1, Math.round(QUIET_WINDOW_SECONDS * sampleRate))
  // Never in the first half of the piece: a cut placed in a silence must not be followed by another in the same silence.
  const first = Math.max(from + Math.ceil((limit - from) / 2), limit - Math.round(QUIET_SEARCH_SECONDS * sampleRate))
  let best = limit, lowest = Infinity
  for (let start = first; start + window <= limit; start += window) {
    let energy = 0
    for (let index = start; index < start + window; index += 8) { const sample = data.readInt16LE(index * 2); energy += sample * sample }
    if (energy < lowest) { lowest = energy; best = start + Math.floor(window / 2) }
  }
  return best
}

/** One recording → pieces of at most `maxSeconds`, in order, each a WAVE of its own: [{ wave, seconds }]. */
export function splitWave(buffer, maxSeconds = LONG_SEGMENT_SECONDS) {
  const { sampleRate, data } = readPcm16Wave(buffer)
  const total = data.length / 2, most = Math.floor(maxSeconds * sampleRate), pieces = []
  for (let from = 0; from < total;) {
    // A last piece a little over the length is kept whole rather than leaving a second of audio on its own.
    const rest = total - from
    const to = rest <= most + sampleRate ? total : quietCut(data, from, from + most, sampleRate)
    pieces.push({ wave: pcm16Wave(data.subarray(from * 2, to * 2), sampleRate), seconds: (to - from) / sampleRate })
    from = to
  }
  return pieces
}

const interleave = (lists, limit) => {
  const out = []
  for (let index = 0; out.length < limit && lists.some((list) => index < list.length); index += 1) for (const list of lists) if (index < list.length && out.length < limit) out.push(list[index])
  return out
}

/** The pieces' results as one: speed weighted by length, pauses added up, the first issues of every piece in turn. */
export function mergeAnalyses(parts, { pronunciationLimit = MAX_PRONUNCIATION_ISSUES, suggestionLimit = MAX_SUGGESTIONS } = {}) {
  const timed = parts.filter((part) => part.analysis.wordsPerMinute !== null)
  const weight = timed.reduce((sum, part) => sum + part.seconds, 0)
  const paused = parts.map((part) => part.analysis.pauses).filter(Boolean)
  const counts = paused.map((item) => item.count).filter((value) => value !== null), longest = paused.map((item) => item.longestSeconds).filter((value) => value !== null)
  const transcripts = parts.map((part) => part.analysis.transcript).filter(Boolean)
  const transcript = transcripts.join(' ')
  const seen = new Set()
  const suggestions = interleave(parts.map((part) => part.analysis.suggestionsZh), 60).filter((tip) => !seen.has(tip) && seen.add(tip)).slice(0, suggestionLimit)
  return {
    // The joined transcript is kept only whole: a cut one would read as if the learner had stopped there.
    transcript: transcript && transcript.length <= TRANSCRIPT_LIMIT ? transcript : null,
    wordsPerMinute: weight ? Math.round(timed.reduce((sum, part) => sum + part.analysis.wordsPerMinute * part.seconds, 0) / weight) : null,
    pauses: paused.length ? {
      count: counts.length ? counts.reduce((sum, value) => sum + value, 0) : null,
      longestSeconds: longest.length ? Math.max(...longest) : null,
      fillers: [...new Set(paused.flatMap((item) => item.fillers))].slice(0, MAX_FILLERS),
    } : null,
    pronunciation: interleave(parts.map((part) => part.analysis.pronunciation), pronunciationLimit),
    referenceDiffs: null,
    suggestionsZh: suggestions,
    model: parts[0].analysis.model,
    analyzedAt: parts.at(-1).analysis.analyzedAt,
  }
}

/**
 * Recordings of one conversation (16-bit mono WAVE, in order) → { analysis, audioSeconds, segments }.
 * `cache` (a Map) keeps the pieces already analysed, so a retry after one failed piece does not send the others again.
 * `limits` widens the merged lists for a caller that stores the result itself.
 */
export async function analyzeLongRecording({ waves, cache, cacheKey = '', limits, segmentSeconds = LONG_SEGMENT_SECONDS, maxSeconds = LONG_MAX_SECONDS }, options = {}, deps = {}) {
  if (!Array.isArray(waves) || !waves.length) throw new AudioAnalysisError('缺少录音内容。', 400, 'invalid_input')
  // A recording of under a second (a conversation ended as soon as it began) holds nothing to analyse and is left out;
  // every other second is sent.
  const pieces = waves.map((wave) => splitWave(wave, segmentSeconds)).filter((list) => list.reduce((sum, piece) => sum + piece.seconds, 0) >= 1).flat()
  const audioSeconds = pieces.reduce((sum, piece) => sum + piece.seconds, 0)
  if (!pieces.length) throw new AudioAnalysisError('录音太短，没有检测到有效音频。', 400, 'invalid_input')
  if (audioSeconds > maxSeconds) throw new AudioAnalysisError('录音超过 60 分钟，整段分析没有进行。', 413, 'audio_too_long')
  const analyze = deps.analyze ?? analyzeRecording
  const parts = []
  for (const [index, piece] of pieces.entries()) {
    options.signal?.throwIfAborted()
    const key = `${cacheKey}:${pieces.length}:${index}:${piece.wave.length}`
    let analysis = cache?.get(key)
    if (!analysis) {
      const prompt = pieces.length > 1 ? `${LONG_CONTEXT}这是整场录音的第 ${index + 1} 段，共 ${pieces.length} 段。` : LONG_CONTEXT
      analysis = await analyze({ audioBase64: piece.wave.toString('base64'), mimeType: 'audio/wav', mode: 'speaking', prompt }, options, deps)
      cache?.set(key, analysis)
    }
    parts.push({ seconds: piece.seconds, analysis })
  }
  for (const key of [...(cache?.keys() ?? [])]) if (key.startsWith(`${cacheKey}:`)) cache.delete(key)
  return { analysis: mergeAnalyses(parts, limits), audioSeconds: Math.round(audioSeconds), segments: pieces.length }
}

/**
 * POST /api/audio/analyze-long: the raw WAVE of one live conversation (口语答辩) → the merged analysis, in the shape a
 * practice record keeps, with `audioSeconds` and `segments`. Returns `{ status, payload }`.
 */
export async function longAnalysisRoute({ contentType, readRawBody, signal }, deps = {}) {
  try {
    if (!/^audio\/(?:wav|wave|x-wav)(?:\s*;|\s*$)/iu.test(String(contentType ?? ''))) throw new AudioAnalysisError('录音格式不支持：需要应用录制的 WAVE（PCM）音频。', 415, 'unsupported_format')
    const wave = await readRawBody(LONG_MAX_BYTES, () => new AudioAnalysisError('录音超过 60 分钟，整段分析没有进行。', 413, 'audio_too_long'))
    const result = await analyzeLongRecording({ waves: [wave] }, { signal, directory: deps.directory, model: deps.model, effort: deps.effort, timeoutMs: deps.timeoutMs }, deps)
    return { status: 200, payload: { ...result.analysis, audioSeconds: result.audioSeconds, segments: result.segments } }
  } catch (error) {
    if (error instanceof AudioAnalysisError) return { status: error.statusCode, payload: { error: error.message, code: error.code } }
    throw error
  }
}
