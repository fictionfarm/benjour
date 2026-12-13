// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { AudioAnalysisError } from './audioAnalysis.mjs'
import { analyzeLongRecording, LONG_CONTEXT, longAnalysisRoute, mergeAnalyses, readPcm16Wave, splitWave } from './audioAnalysisLong.mjs'

// Generated tones and silence; the sentences are invented. Nothing here goes on the network.
const RATE = 16000
/** `spans`: [seconds, amplitude] in order. */
function wave(spans) {
  const total = spans.reduce((sum, [seconds]) => sum + seconds, 0) * RATE
  const data = Buffer.alloc(total * 2)
  let at = 0
  for (const [seconds, amplitude] of spans) for (let i = 0; i < seconds * RATE; i += 1, at += 1) data.writeInt16LE(i % 2 ? amplitude : -amplitude, at * 2)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22)
  head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}
const seconds = (buffer) => readPcm16Wave(buffer).data.length / 2 / RATE
const piece = (n, extra = {}) => ({ transcript: `Phrase inventée ${n}.`, wordsPerMinute: 100, pauses: { count: n, longestSeconds: n, fillers: ['euh'] },
  pronunciation: [{ word: `mot${n}`, heard: 'a', expected: 'b', noteZh: '注意。' }], referenceDiffs: null, suggestionsZh: [`建议 ${n}`], model: 'gemini-fixture', analyzedAt: `t${n}`, ...extra })

describe('cutting a long recording', () => {
  it('leaves a short one whole and cuts a long one at a quiet moment, losing nothing', () => {
    expect(splitWave(wave([[5, 3000]]), 10)).toHaveLength(1)
    // 8 s of voice, 1 s of silence, 11 s of voice; pieces of at most 10 s.
    const parts = splitWave(wave([[8, 3000], [1, 0], [11, 3000]]), 10)
    expect(parts.length).toBeGreaterThanOrEqual(2)
    for (const part of parts) { expect(part.seconds).toBeLessThanOrEqual(11); expect(seconds(part.wave)).toBeCloseTo(part.seconds, 3) }
    expect(parts.reduce((sum, part) => sum + part.seconds, 0)).toBeCloseTo(20, 3)
    // The first cut falls in the silence, not in the middle of the voice.
    expect(parts[0].seconds).toBeGreaterThanOrEqual(8); expect(parts[0].seconds).toBeLessThanOrEqual(9)
  })
  it('refuses what is not the app’s own PCM wave', () => {
    expect(() => readPcm16Wave(Buffer.from('not a wave at all, only invented bytes.............'))).toThrow(AudioAnalysisError)
  })
})

describe('one result for the whole session', () => {
  it('weights the speed by length, adds the pauses, keeps the longest and takes issues from every piece in turn', () => {
    const merged = mergeAnalyses([{ analysis: piece(1, { wordsPerMinute: 60 }), seconds: 300 }, { analysis: piece(2, { wordsPerMinute: 120 }), seconds: 100 }], { pronunciationLimit: 30, suggestionLimit: 6 })
    expect(merged.wordsPerMinute).toBe(75)
    expect(merged.pauses).toEqual({ count: 3, longestSeconds: 2, fillers: ['euh'] })
    expect(merged.pronunciation.map((item) => item.word)).toEqual(['mot1', 'mot2'])
    expect(merged.suggestionsZh).toEqual(['建议 1', '建议 2'])
    expect(merged.transcript).toBe('Phrase inventée 1. Phrase inventée 2.')
    expect(merged.referenceDiffs).toBeNull(); expect(merged.model).toBe('gemini-fixture')
  })
})

describe('analysing every piece or none', () => {
  const long = () => wave([[8, 3000], [1, 0], [8, 3000], [1, 0], [6, 3000]])
  it('sends each piece once with the fixed note, and says how much was analysed', async () => {
    let n = 0
    const analyze = vi.fn(async () => piece(n += 1))
    const result = await analyzeLongRecording({ waves: [long()], segmentSeconds: 10 }, {}, { analyze })
    expect(result.segments).toBe(analyze.mock.calls.length); expect(result.segments).toBeGreaterThanOrEqual(3)
    expect(result.audioSeconds).toBe(24)
    for (const [payload] of analyze.mock.calls) { expect(payload.mode).toBe('speaking'); expect(payload.mimeType).toBe('audio/wav'); expect(payload.prompt.startsWith(LONG_CONTEXT)).toBe(true); expect(payload).not.toHaveProperty('referenceText') }
    const sent = analyze.mock.calls.reduce((sum, [payload]) => sum + seconds(Buffer.from(payload.audioBase64, 'base64')), 0)
    expect(sent).toBeCloseTo(24, 3)
    expect(result.analysis.transcript).toContain('Phrase inventée 1.'); expect(result.analysis.transcript).toContain(`Phrase inventée ${result.segments}.`)
  })
  it('one failed piece fails the whole analysis; the retry only sends what is missing', async () => {
    const cache = new Map()
    let n = 0
    const analyze = vi.fn(async () => { n += 1; if (n === 2) throw new AudioAnalysisError('录音分析失败：Google 暂时不可用。', 503, 'unavailable'); return piece(n) })
    await expect(analyzeLongRecording({ waves: [long()], cache, cacheKey: 'k', segmentSeconds: 10 }, {}, { analyze })).rejects.toMatchObject({ message: '录音分析失败：Google 暂时不可用。' })
    const before = analyze.mock.calls.length
    const result = await analyzeLongRecording({ waves: [long()], cache, cacheKey: 'k', segmentSeconds: 10 }, {}, { analyze })
    expect(analyze.mock.calls.length - before).toBe(result.segments - 1)
  })
  it('a recording longer than the limit is refused whole, never cut short', async () => {
    const analyze = vi.fn()
    await expect(analyzeLongRecording({ waves: [long()], maxSeconds: 20 }, {}, { analyze })).rejects.toMatchObject({ code: 'audio_too_long' })
    expect(analyze).not.toHaveBeenCalled()
  })
})

describe('the route', () => {
  it('takes only a wave, and answers failures with the fixed reason', async () => {
    const analyze = vi.fn(async () => piece(1))
    const body = wave([[3, 3000]])
    const ok = await longAnalysisRoute({ contentType: 'audio/wav', readRawBody: async () => body }, { analyze })
    expect(ok).toMatchObject({ status: 200, payload: { segments: 1, transcript: 'Phrase inventée 1.' } })
    expect(ok.payload.audioSeconds).toBe(3)
    expect(await longAnalysisRoute({ contentType: 'application/json', readRawBody: async () => body }, { analyze })).toMatchObject({ status: 415 })
    analyze.mockRejectedValueOnce(new AudioAnalysisError('还没有 Gemini 密钥。', 503, 'missing_key'))
    expect(await longAnalysisRoute({ contentType: 'audio/wav', readRawBody: async () => body }, { analyze })).toEqual({ status: 503, payload: { error: '还没有 Gemini 密钥。', code: 'missing_key' } })
  })
})
