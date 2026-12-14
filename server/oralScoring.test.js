// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { GeminiFileError } from './geminiFiles.mjs'
import { candidateLines, DEBATE_POINTS, debateRubric, LEVEL_ORAL_ITEMS, levelCriteria, quoteErrors, reviewErrors, SCORE_FORMAT_ERROR, scoreOral, sharePoints } from './oralScoring.mjs'

// Invented sentences, rubric and key; the connection is a stand-in and nothing goes on the network.
const KEY = 'test-key-not-real-0123456789'
const transcript = 'Examinateur : Bonjour. Parlez-moi de votre quartier inventé.\nCandidat : J’habite près d’un marché aux nuages, c’est très calme.\nExaminateur : Et le week-end ?\nCandidat : Le samedi je vends des parapluies imaginaires.'
const rubricText = 'Grille inventée. Respect de la consigne imaginaire 2 points. Capacité à décrire son quartier 4 points. Lexique inventé 2 points. Morphosyntaxe inventée 2 points.'
const items = [{ itemId: 'po-1', exercise: '1', points: 10 }]
const marked = (override = {}) => ({ exercises: [{ itemId: 'po-1', exercise: '1', maxPoints: 10, adviceZh: '多给一个例子。', criteria: [
  { nameFr: 'Respect de la consigne imaginaire', nameZh: '切题', maxPoints: 2, points: 1.5, reasonZh: '回答了问题：「J’habite près d’un marché aux nuages」。' },
  { nameFr: 'Capacité à décrire son quartier', nameZh: '描述', maxPoints: 4, points: 2, reasonZh: '描述较短。' },
  { nameFr: 'Lexique inventé', nameZh: '词汇', maxPoints: 2, points: 1, reasonZh: '词汇够用。' },
  { nameFr: 'Morphosyntaxe inventée', nameZh: '语法', maxPoints: 2, points: 1, reasonZh: '句子简单。' }], ...override }] })
const structure = { position: true, positionFr: 'J’habite près d’un marché aux nuages', arguments: [{ summaryZh: '住处安静', evidenceFr: 'c’est très calme', hasExample: false }], conclusion: false, connecteurs: [], adviceZh: '加一个结尾。' }
const speech = { wordsPerMinute: 88.4, pauses: { count: 3, longestSeconds: 2, fillers: ['euh'] }, pronunciation: [{ word: 'marché', heard: 'marche', expected: 'maʁʃe', noteZh: '词尾。' }], suggestionsZh: ['放慢。'] }
/** The whole result as the model gives it: `heard` when a recording came with the request. */
const whole = (override = {}, heard = false) => ({ ...marked(override), summaryZh: '能回答问题，句子偏短。', structure, speech: heard ? speech : null })
const reply = (value) => ({ choices: [{ message: { content: typeof value === 'string' ? value : JSON.stringify(value) }, finish_reason: 'stop' }] })
const connectionOf = (...replies) => { const complete = vi.fn(); for (const item of replies) complete.mockResolvedValueOnce(reply(item)); return { model: 'gemini-4-carbon', complete } }

describe('the items used when a paper has no rubric text', () => {
  it('gives out the whole of the points in half points, with the parts of the level’s oral and the language items', () => {
    for (const level of Object.keys(LEVEL_ORAL_ITEMS)) for (const points of [25, 10, 8.5, 4]) {
      const list = levelCriteria(level, points)
      expect(list.reduce((sum, item) => sum + item.max, 0)).toBe(points)
      for (const item of list) { expect(Number.isInteger(item.max * 2)).toBe(true); expect(item.max).toBeGreaterThan(0) }
      expect(list.length).toBeGreaterThanOrEqual(3)
    }
    expect(levelCriteria('B1', 25).map((item) => item.nameFr)).toEqual(expect.arrayContaining(['Entretien dirigé', "Expression d'un point de vue", 'Morphosyntaxe', 'Maîtrise du système phonologique']))
    expect(levelCriteria('zz', 25)).toEqual(levelCriteria('B1', 25))
    expect(sharePoints(1, [{ nameFr: 'a', nameZh: 'a', weight: 1 }, { nameFr: 'b', nameZh: 'b', weight: 1 }, { nameFr: 'c', nameZh: 'c', weight: 1 }]).reduce((sum, item) => sum + item.max, 0)).toBe(1)
  })
  it('the debate is marked out of 20 on the level’s point of view and discussion', () => {
    for (const level of ['A1', 'A2', 'B1', 'B2']) {
      const rubric = debateRubric(level)
      expect(rubric.items).toEqual([{ itemId: 'debat', exercise: '1', points: DEBATE_POINTS }])
      expect(rubric.official.debat.reduce((sum, item) => sum + item.max, 0)).toBe(DEBATE_POINTS)
    }
    expect(debateRubric('B2').official.debat[0].nameFr).toBe('Présentation du point de vue')
    expect(debateRubric('A1').official.debat[0].nameFr).toBe('Réponse à la question posée')
  })
})

describe('quotations', () => {
  it('reads only the candidate’s lines and refuses a quotation the candidate did not say', () => {
    expect(candidateLines(transcript)).toBe('J’habite près d’un marché aux nuages, c’est très calme.\nLe samedi je vends des parapluies imaginaires.')
    expect(quoteErrors(marked(), transcript)).toEqual([])
    const invented = marked(); invented.exercises[0].criteria[1].reasonZh = '他说「Je déteste mon quartier」。'
    expect(quoteErrors(invented, transcript).join()).toMatch(/逐字取自转写稿/u)
    // The examiner's words are not the candidate's.
    const wrongSide = marked(); wrongSide.exercises[0].criteria[0].reasonZh = '「Parlez-moi de votre quartier inventé」'
    expect(quoteErrors(wrongSide, transcript).join()).toMatch(/逐字取自转写稿/u)
    const none = marked(); none.exercises[0].criteria[0].reasonZh = '回答了问题。'
    expect(quoteErrors(none, transcript).join()).toMatch(/至少有一项/u)
    // Someone who hardly spoke leaves nothing to quote.
    expect(quoteErrors(none, 'Examinateur : Bonjour.\nCandidat : Oui.')).toEqual([])
  })
})

describe('marking an oral', () => {
  it('sends the rubric, the subject and both sides to Gemini in one request, and returns the mark with the structure', async () => {
    const connection = connectionOf(whole())
    const output = await scoreOral({ level: 'A2', items, rubricText, transcript, promptText: 'Sujet inventé.' }, {}, { connection })
    // Without a recording nothing was heard: no speech findings.
    expect(output).toEqual({ exercises: marked().exercises, summaryZh: '能回答问题，句子偏短。', structure, speech: null, model: 'gemini-4-carbon', attempts: 1, heard: 0 })
    expect(connection.complete).toHaveBeenCalledOnce()
    const [body, , schema] = connection.complete.mock.calls[0]
    expect(body.model).toBe('gemini-4-carbon'); expect(schema).toBeTruthy()
    const sent = JSON.parse(body.messages[1].content)
    expect(sent).toMatchObject({ level: 'A2', items, rubricText, officialCriteria: null, promptText: 'Sujet inventé.', transcript })
    expect(sent).not.toHaveProperty('audioAnalysis')
    expect(body.messages[0].content).toMatch(/只给考生评分/u); expect(body.messages[0].content).toMatch(/结构 structure/u); expect(body.messages[0].content).toMatch(/发音与流利度 speech/u)
  })
  it('one validation for the whole result: a missing structure, or findings of a recording that was not sent, are asked for once more', async () => {
    const { structure: _dropped, ...noStructure } = whole()
    const fixed = connectionOf(noStructure, whole())
    expect((await scoreOral({ level: 'A2', items, rubricText, transcript }, {}, { connection: fixed })).attempts).toBe(2)
    expect(fixed.complete.mock.calls[1][0].messages.at(-1).content).toMatch(/四个字段/u)
    const invented = connectionOf(whole({}, true), whole())
    expect((await scoreOral({ level: 'A2', items, rubricText, transcript }, {}, { connection: invented })).speech).toBeNull()
    expect(invented.complete.mock.calls[1][0].messages.at(-1).content).toMatch(/speech 必须为 null/u)
    expect(reviewErrors(whole({}, true), true)).toEqual([]); expect(reviewErrors(whole(), true).join()).toMatch(/speech/u)
    expect(reviewErrors({ ...whole(), structure: { ...structure, arguments: Array(6).fill(structure.arguments[0]) } }, false).join()).toMatch(/structure/u)
  })
  it('asks once more when a quotation is invented or the sums are wrong, then fails with a fixed reason', async () => {
    const invented = marked(); invented.exercises[0].criteria[0].reasonZh = '「Je parle très bien」'
    const twice = connectionOf({ ...whole(), ...invented }, whole())
    expect((await scoreOral({ level: 'A2', items, rubricText, transcript }, {}, { connection: twice })).attempts).toBe(2)
    expect(twice.complete.mock.calls[1][0].messages.at(-1).content).toMatch(/逐字取自转写稿/u)
    const wrongSum = marked(); wrongSum.exercises[0].criteria[0].maxPoints = 5
    await expect(scoreOral({ level: 'A2', items, rubricText, transcript }, {}, { connection: connectionOf({ ...whole(), ...wrongSum }, 'not json') })).rejects.toMatchObject({ message: SCORE_FORMAT_ERROR, code: 'format' })
  })
  it('without rubric text the fixed items must be followed in order with their maxima', async () => {
    const official = { 'po-1': levelCriteria('A2', 10) }
    const good = { exercises: [{ itemId: 'po-1', exercise: '1', maxPoints: 10, adviceZh: '继续。', criteria: official['po-1'].map((item, index) => ({ nameFr: item.nameFr, nameZh: item.nameZh, maxPoints: item.max, points: 0.5, reasonZh: index ? '一般。' : '「Le samedi je vends des parapluies imaginaires」' })) }] }
    const connection = connectionOf(whole(), { ...whole(), ...good })
    const output = await scoreOral({ level: 'A2', items, official, transcript }, {}, { connection })
    expect(output.attempts).toBe(2); expect(output.exercises).toEqual(good.exercises)
    expect(JSON.parse(connection.complete.mock.calls[0][0].messages[1].content).officialCriteria['po-1'][0]).toEqual({ nameFr: official['po-1'][0].nameFr, nameZh: official['po-1'][0].nameZh, maxPoints: official['po-1'][0].max })
  })
  it('refuses to mark without a transcript or a rubric, before anything is sent', async () => {
    const connection = connectionOf(whole())
    await expect(scoreOral({ level: 'A2', items, rubricText, transcript: '  ' }, {}, { connection })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(scoreOral({ level: 'A2', items, transcript }, {}, { connection })).rejects.toMatchObject({ code: 'invalid_input' })
    expect(connection.complete).not.toHaveBeenCalled()
  })
  it('a failure at Google is a fixed Chinese reason: never Google’s own text, never the key, and no other service', async () => {
    const raw = vi.fn(async () => new Response(JSON.stringify({ error: { message: `raw google text ${KEY}`, status: 'RESOURCE_EXHAUSTED' } }), { status: 429 }))
    const error = await scoreOral({ level: 'A2', items, rubricText, transcript }, {}, { readKey: async () => KEY, fetch: raw }).catch((reason) => reason)
    expect(error.message).toBe('Gemini 请求过于频繁，请稍后重试。'); expect(error.message).not.toContain(KEY); expect(error.message).not.toContain('raw google')
    const broken = { model: 'gemini-4-carbon', complete: vi.fn().mockRejectedValue(new Error(`boom ${KEY}`)) }
    await expect(scoreOral({ level: 'A2', items, rubricText, transcript }, {}, { connection: broken })).rejects.toMatchObject({ message: '考官评分失败，请重试。' })
    const fetch = vi.fn()
    // No key: nothing is fetched.
    await expect(scoreOral({ level: 'A2', items, rubricText, transcript }, {}, { readKey: async () => undefined, fetch })).rejects.toMatchObject({ code: 'provider' })
    expect(fetch).not.toHaveBeenCalled()
  })
  it('with a key, the request goes to Gemini with the key only in the header', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(whole()) }] }, finishReason: 'STOP' }] }), { status: 200 }))
    const output = await scoreOral({ level: 'A2', items, rubricText, transcript }, {}, { readKey: async () => KEY, fetch })
    expect(output.exercises).toEqual(marked().exercises)
    const [url, init] = fetch.mock.calls[0]
    expect(String(url)).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-4-carbon:generateContent')
    expect(init.headers['x-goog-api-key']).toBe(KEY); expect(String(url) + init.body).not.toContain(KEY)
  })
})

describe('the mark hears the recording itself', () => {
  // A second of invented silence at 16 kHz, as the app records it.
  const wave = (seconds = 1) => { const data = Buffer.alloc(Math.round(seconds * 16000) * 2), head = Buffer.alloc(44)
    head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22)
    head.writeUInt32LE(16000, 24); head.writeUInt32LE(32000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40)
    return Buffer.concat([head, data]) }
  const filed = (n) => ({ name: `files/f-${n}`, uri: `https://generativelanguage.googleapis.com/v1beta/files/f-${n}`, mimeType: 'audio/wav' })
  const depsOf = (connection) => { let n = 0; return { connection, readKey: async () => KEY, upload: vi.fn(async () => filed(n += 1)), remove: vi.fn(async () => true) } }

  it('uploads every recording, refers to them in the request in order, and deletes them once the mark is over', async () => {
    const deps = depsOf(connectionOf(whole({}, true))), first = wave(2), second = wave(1.5)
    const output = await scoreOral({ level: 'A2', items, rubricText, transcript, waves: [first, wave(0.4), second] }, {}, deps)
    expect(output.heard).toBe(2)
    // What was heard comes back in the shape a recording's analysis is kept in.
    expect(output.speech).toMatchObject({ transcript: null, wordsPerMinute: 88, pauses: speech.pauses, pronunciation: speech.pronunciation, referenceDiffs: null, suggestionsZh: ['放慢。'], model: 'gemini-4-carbon' })
    expect(Number.isFinite(Date.parse(output.speech.analyzedAt))).toBe(true)
    // The recording of under a second is not sent.
    expect(deps.upload.mock.calls.map((call) => call[1])).toEqual([first, second]); expect(deps.upload.mock.calls[0][0]).toBe(KEY)
    const [body] = deps.connection.complete.mock.calls[0]
    expect(body.messages[1].files).toEqual([{ mimeType: 'audio/wav', uri: filed(1).uri }, { mimeType: 'audio/wav', uri: filed(2).uri }])
    expect(JSON.stringify(body)).not.toContain(KEY)
    expect(deps.remove.mock.calls.map((call) => call[1])).toEqual(['files/f-1', 'files/f-2'])
  })
  it('deletes what was uploaded when the mark fails, and marks nothing without the recording', async () => {
    const failed = depsOf(connectionOf('not json', 'not json'))
    await expect(scoreOral({ level: 'A2', items, rubricText, transcript, waves: [wave()] }, {}, failed)).rejects.toMatchObject({ message: SCORE_FORMAT_ERROR })
    expect(failed.remove).toHaveBeenCalledExactlyOnceWith(KEY, 'files/f-1', failed)
    const lost = depsOf(connectionOf(whole()))
    lost.upload.mockResolvedValueOnce(filed(1)).mockRejectedValueOnce(new GeminiFileError('录音没有传到 Google，请稍后重试。', 502, 'failed'))
    await expect(scoreOral({ level: 'A2', items, rubricText, transcript, waves: [wave(), wave()] }, {}, lost)).rejects.toMatchObject({ message: '考官评分没有进行：录音没有传到 Google，请稍后重试。', code: 'provider' })
    expect(lost.connection.complete).not.toHaveBeenCalled()
    expect(lost.remove).toHaveBeenCalledExactlyOnceWith(KEY, 'files/f-1', lost)
  })
  it('refuses what is not a recording of the app, more than an hour, or a missing key, before anything is sent', async () => {
    const deps = depsOf(connectionOf(whole()))
    await expect(scoreOral({ level: 'A2', items, rubricText, transcript, waves: [Buffer.from('not a wave')] }, {}, deps)).rejects.toMatchObject({ message: '录音格式不支持，考官没有评分。' })
    await expect(scoreOral({ level: 'A2', items, rubricText, transcript, waves: [wave(1801), wave(1801)] }, {}, deps)).rejects.toMatchObject({ message: '录音超过 60 分钟，考官没有评分。' })
    await expect(scoreOral({ level: 'A2', items, rubricText, transcript, waves: [wave()] }, {}, { ...deps, readKey: async () => '' })).rejects.toMatchObject({ statusCode: 503 })
    expect(deps.upload).not.toHaveBeenCalled(); expect(deps.connection.complete).not.toHaveBeenCalled()
  })
  it('the request to Gemini carries the files as fileData parts before the text, through the real connection', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(whole({}, true)) }] }, finishReason: 'STOP' }] }), { status: 200 }))
    const deps = { readKey: async () => KEY, fetch, upload: vi.fn(async () => filed(1)), remove: vi.fn(async () => true) }
    await scoreOral({ level: 'A2', items, rubricText, transcript, waves: [wave()] }, {}, deps)
    const [url, init] = fetch.mock.calls[0], body = JSON.parse(init.body)
    expect(url).toMatch(/:generateContent$/u); expect(init.headers['x-goog-api-key']).toBe(KEY)
    expect(body.contents[0].parts[0]).toEqual({ fileData: { mimeType: 'audio/wav', fileUri: filed(1).uri } })
    expect(body.contents[0].parts[1].text).toContain('marché aux nuages')
    expect(deps.remove).toHaveBeenCalledOnce()
  })
})
