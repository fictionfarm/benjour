// @vitest-environment node
import { mkdtemp, readFile, readdir, rm, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { bankAttempts, BANK_BLUEPRINT, blindPolicy, blueprintWarnings, compareDictation, createQuestionBank, createQuestionBankRoutes, gradeLocally,
  matchJustification, openGradingRequest, publicBankSet, submitBankAttempt, validateBankSet } from './questionBank.mjs'

// 夹具全是自编句子和虚构篇名。
const fixtures = fileURLToPath(new URL('../tests/fixtures/question-bank/questions/', import.meta.url))
const bank = createQuestionBank({ roots: [fixtures] })
const reading = ['literature', 'fixture-phare-kervoal', 'b1-lecture']
const listening = ['textbook', 'fixture-marche-samedi', 'a2-ecoute']
const session = 'bq-00000000-0000-4000-8000-000000000001'
let directory
beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), 'question-bank-test-')) })
afterEach(async () => { await rm(directory, { recursive: true, force: true }) })
const raw = async ([kind, material, id]) => JSON.parse(await readFile(join(fixtures, kind, material, `${id}.json`), 'utf8'))
const submit = ([kind, material, set], questionId, answer, options = {}) => submitBankAttempt({ kind, material, set, questionId, sessionId: session, answer }, { bank, directory, ...options })
const grader = (reply) => ({ model: 'fixture-grader', complete: vi.fn(async () => ({ choices: [{ message: { content: JSON.stringify(reply) } }] })) })

it('reads sets for a material and never sends answers, quotes, transcripts or the passage to the page', async () => {
  const sets = await bank.list('literature', 'fixture-phare-kervoal')
  expect(sets).toEqual([expect.objectContaining({ id: 'b1-lecture', level: 'B1', points: 12.5, counts: { choice: 3, trueFalse: 3, open: 2, dictation: 0 } })])
  expect(await bank.list('cahiers', 'nothing-here')).toEqual([])
  for (const ref of [reading, listening]) {
    const visible = JSON.stringify(publicBankSet(await bank.read(...ref)))
    for (const secret of ['answer', 'justifications', 'referenceAnswer', 'keyPoints', 'transcript', 'passage', 'evidence', 'explanationZh']) expect(visible).not.toContain(`"${secret}"`)
  }
  await expect(bank.read('literature', 'fixture-phare-kervoal', 'missing')).rejects.toMatchObject({ statusCode: 404 })
  await expect(bank.read('literature', '../etc', 'x')).rejects.toMatchObject({ statusCode: 400 })
})

it('blind guessing applies to comprehension choices only', async () => {
  const set = await bank.read(...reading)
  expect(set.questions.map(blindPolicy)).toEqual(['required', 'required', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped'])
  const source = await raw(reading)
  const vocabularyBlind = structuredClone(source); vocabularyBlind.questions[2].review.blind = 'passed'
  expect(() => validateBankSet(vocabularyBlind)).toThrow(/词义题不做盲猜/u)
  const unblinded = structuredClone(source); unblinded.questions[0].review.blind = 'skipped'
  expect(() => validateBankSet(unblinded)).toThrow(/须通过盲猜/u)
})

it('rejects quotes that are not in the passage, same author and checker, and dictation outside listening', async () => {
  const source = await raw(reading)
  const invented = structuredClone(source); invented.questions[3].justifications = ['Le roman est fini depuis longtemps.']
  expect(() => validateBankSet(invented)).toThrow(/不是原文原句/u)
  const same = structuredClone(source); same.provenance.checkedBy = same.provenance.author
  expect(() => validateBankSet(same)).toThrow(/不能是同一个/u)
  const dictation = structuredClone(source); dictation.questions.push({ id: 'd1', type: 'dictation', points: 5, promptFr: 'Écrivez.', explanationZh: '听写', transcript: 'Maëlle n\'a pas protesté.' })
  expect(() => validateBankSet(dictation)).toThrow(/听写只能出现在听力题组/u)
})

it('checks the level mix: C1 is mostly open questions with at most two warm-up choices', async () => {
  const set = (await bank.read(...reading))
  expect(blueprintWarnings(set)).toEqual([])
  expect(blueprintWarnings({ ...set, level: 'C1' })).toEqual(expect.arrayContaining([expect.stringContaining('选择题 3 道'), expect.stringContaining('开放题 2 道')]))
  expect(BANK_BLUEPRINT.C1.choice[1]).toBe(2)
  expect(BANK_BLUEPRINT.C1.open[0]).toBeGreaterThan(BANK_BLUEPRINT.B2.open[0])
  expect(BANK_BLUEPRINT.B2.open[0]).toBeGreaterThan(BANK_BLUEPRINT.B1.open[0])
})

it('matches a copied sentence despite case, punctuation, accents and a partial copy, but not a whole-paragraph dump or another sentence', () => {
  const accepted = ['Le roman n\'est toujours pas fini, mais elle n\'a jamais regretté son choix.', 'Le roman n\'est toujours pas fini']
  expect(matchJustification('le roman n’est toujours pas fini', accepted).matched).toBe(true)
  expect(matchJustification('Le roman n\'est toujour pas fini mais elle n\'a jamais regrette son choix', accepted).matched).toBe(true)
  expect(matchJustification('Elle y est arrivée par hasard', accepted).matched).toBe(false)
  expect(matchJustification(`Depuis douze ans, Maëlle Tanvier garde le phare de Kervoal, une tour grise posée au bout d'une île sans arbres. Elle y est arrivée par hasard : elle cherchait un travail calme pour terminer un roman. ${accepted[0]}`, accepted).matched).toBe(false)
  expect(matchJustification('', accepted).matched).toBe(false)
})

it('grades choice and true/false locally: both the verdict and the sentence must be right', async () => {
  const choice = await submit(reading, 'q1', '0')
  expect(choice.record.grading).toEqual({ by: 'local', score: 1, correct: true })
  expect(choice.solution).toMatchObject({ answer: 0, evidence: [expect.any(String)] })
  const right = await submit(reading, 'q4', JSON.stringify({ verdict: false, quote: 'Le roman n\'est toujours pas fini' }))
  expect(right.record.grading).toMatchObject({ by: 'local', score: 1.5, correct: true, verdictCorrect: true, quoteMatched: true })
  const wrongQuote = await submit(reading, 'q6', JSON.stringify({ verdict: false, quote: 'Le maire a d\'abord hésité' }))
  expect(wrongQuote.record.grading).toMatchObject({ score: 0, correct: false, verdictCorrect: true, quoteMatched: false })
  const wrongVerdict = await submit(reading, 'q5', JSON.stringify({ verdict: false, quote: 'Les pêcheurs du port voisin comptent sur ses observations plus que sur la radio.' }))
  expect(wrongVerdict.record.grading).toMatchObject({ score: 0, verdictCorrect: false, quoteMatched: true })
  await expect(submit(reading, 'q2', '7')).rejects.toThrow('请选择一个选项')
  await expect(submit(reading, 'q2', JSON.stringify({ verdict: true }))).rejects.toThrow()
  expect(await readdir(directory)).toEqual(['bank-attempts.jsonl'])
  expect((await bankAttempts(directory)).map((record) => record.questionId)).toEqual(['q1', 'q4', 'q6', 'q5'])
})

it('compares a dictation word by word: accents count half, missing and extra words are listed', async () => {
  const transcript = 'Ah non, je suis désolé, j\'ai vendu les dernières ce matin.'
  expect(compareDictation(transcript, 'ah non je suis désolé j’ai vendu les dernières ce matin').accuracy).toBe(1)
  const result = compareDictation(transcript, 'Ah non je suis desole, j\'ai vendu les dernières matin vraiment')
  expect(result.counts).toEqual({ total: 12, ok: 10, accent: 1, missing: 1, extra: 1 })
  expect(result.words.filter((word) => word.op !== 'ok')).toEqual([{ op: 'accent', expected: 'désolé', written: 'desole' }, { op: 'missing', expected: 'ce' }, { op: 'extra', written: 'vraiment' }])
  const saved = await submit(listening, 'd1', 'Ah non, je suis désolé, j\'ai vendu les dernières ce matin. Revenez mardi, j\'en aurai de nouvelles.')
  expect(saved.record.grading).toMatchObject({ by: 'local', score: 5, accuracy: 1 })
  expect(saved.solution.transcript).toContain('Revenez mardi')
  expect(gradeLocally((await bank.read(...listening)).questions.at(-1), 'Ah non').score).toBeLessThan(1)
})

it('sends an open answer to the chosen service only on submission, and keeps the model inside the point range', async () => {
  const provider = grader({ keyPoints: [true, false], score: 9, feedbackZh: '答到了犹豫的原因，没提到渔民的承诺。', languageZh: '« a hésité » 要用复合过去时。' })
  const answer = 'Le maire a hésité parce que les travaux étaient chers.'
  const graded = await submit(reading, 'q8', answer, { provider })
  expect(provider.complete).toHaveBeenCalledTimes(1)
  const sent = JSON.parse(provider.complete.mock.calls[0][0].messages[1].content)
  expect(sent).toMatchObject({ learnerAnswer: answer, keyPoints: expect.any(Array), referenceAnswer: expect.any(String) })
  // 只发这道题的题干、要点、参考答案、依据和回答，不发整篇原文。
  expect(JSON.stringify(provider.complete.mock.calls[0][0])).not.toContain('Depuis douze ans')
  expect(provider.complete.mock.calls[0][2].properties.keyPoints).toMatchObject({ minItems: 2, maxItems: 2 })
  expect(graded.record.grading).toMatchObject({ by: 'model', score: 3, keyPoints: [true, false], service: 'deepseek', model: 'fixture-grader', feedbackZh: expect.stringContaining('渔民') })
  expect(graded.solution.referenceAnswer).toContain('pêcheurs')
  // 同一轮重复提交不再批改。
  expect((await submit(reading, 'q8', answer, { provider })).record).toEqual(graded.record)
  expect(provider.complete).toHaveBeenCalledTimes(1)
  expect(openGradingRequest((await bank.read(...reading)).questions[7], answer, 'B1', 'm').messages[0].content).toContain('用自己的话')
})

it('keeps no record when grading fails, so the learner can retry', async () => {
  const broken = { model: 'fixture-grader', complete: vi.fn(async () => ({ choices: [{ message: { content: '{"score":1}' } }] })) }
  await expect(submit(reading, 'q7', 'Elle nettoie la lanterne.', { provider: broken })).rejects.toMatchObject({ statusCode: 502, message: expect.stringContaining('可以重试') })
  expect(await bankAttempts(directory)).toEqual([])
  const fixed = await submit(reading, 'q7', 'Elle nettoie la lanterne.', { provider: grader({ keyPoints: [true, false], score: 1, feedbackZh: '只答到一件事。', languageZh: '' }) })
  expect(fixed.record.grading.score).toBe(1)
})

it('serves the routes: list, public set, attempt; the earlier content root wins', async () => {
  const override = join(directory, 'library', 'questions')
  await mkdir(join(override, 'literature', 'fixture-phare-kervoal'), { recursive: true })
  const changed = await raw(reading); changed.level = 'B2'; changed.questions = changed.questions.slice(0, 3)
  await writeFile(join(override, 'literature', 'fixture-phare-kervoal', 'b1-lecture.json'), JSON.stringify(changed))
  await writeFile(join(override, 'literature', 'fixture-phare-kervoal', 'broken.json'), '{')
  const layered = createQuestionBank({ roots: [override, fixtures] })
  expect((await layered.list('literature', 'fixture-phare-kervoal')).map((set) => [set.id, set.level])).toEqual([['b1-lecture', 'B2']])
  const routes = createQuestionBankRoutes({ bank, directory: () => directory, readBody: async (request) => request.body })
  const get = (path) => routes({ method: 'GET' }, new URL(`http://local${path}`))
  expect(await routes({ method: 'GET' }, new URL('http://local/api/other'))).toBeUndefined()
  expect((await get('/api/question-bank/sets?kind=textbook&material=fixture-marche-samedi')).payload.sets).toHaveLength(1)
  const set = await get('/api/question-bank/set?kind=textbook&material=fixture-marche-samedi&id=a2-ecoute')
  expect(set.payload.questions.at(-1)).toEqual({ id: 'd1', type: 'dictation', points: 5, promptFr: expect.any(String), audio: { start: 14, end: 21 } })
  expect(await get('/api/question-bank/set?kind=nope&material=x&id=y')).toMatchObject({ status: 400 })
  const posted = await routes({ method: 'POST', body: { kind: 'textbook', material: 'fixture-marche-samedi', set: 'a2-ecoute', questionId: 'q4', sessionId: session, answer: JSON.stringify({ verdict: false, quote: 'Non, en espèces.' }) } }, new URL('http://local/api/question-bank/attempt'))
  expect(posted).toMatchObject({ status: 201, payload: { record: { grading: { correct: true } }, solution: { answer: false } } })
  expect(await routes({ method: 'POST', body: { nope: 1 } }, new URL('http://local/api/question-bank/attempt'))).toMatchObject({ status: 400 })
})
