// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { generateBankSet, generatedBankRoot, rfiBankMaterial } from './bankGeneration.mjs'
import { createQuestionBank, publicBankSet } from './questionBank.mjs'

// 自编的文稿和题目，不摘录任何真实节目。
const pageUrl = 'https://francaisfacile.rfi.fr/fr/podcasts/journal-en-fran%C3%A7ais-facile/20261211-fixture'
const text = 'Ce matin, la mairie de Kervoal a ouvert un nouveau marché couvert près du port. Les pêcheurs y vendent leur poisson dès six heures. La maire, Solène Arzel, explique que le projet a pris trois ans à cause des travaux sur le quai. Les habitants sont contents, mais certains commerçants du centre craignent de perdre des clients. Le marché restera ouvert tous les jours sauf le lundi.'
const loadMaterial = async () => ({ title: 'Un marché couvert à Kervoal', text, accuracy: 'official' })
const reply = (value) => ({ choices: [{ message: { content: JSON.stringify(value) } }] })
const blank = { skill: '', length: '', options: [], answer: 0, evidence: [], justifications: [], referenceAnswer: '', keyPoints: [], explanationZh: '解析。', points: 1 }
const drafted = { questions: [
  { ...blank, type: 'choice', skill: 'comprehension', promptFr: 'Où se trouve le nouveau marché ?', options: ['Près du port', 'Près de la gare', 'Près de l’école'], answer: 0, evidence: ['un nouveau marché couvert près du port'] },
  { ...blank, type: 'choice', skill: 'comprehension', promptFr: 'Pourquoi le projet a-t-il duré trois ans ?', options: ['À cause du budget', 'À cause des travaux sur le quai', 'À cause des pêcheurs'], answer: 1, evidence: ['le projet a pris trois ans à cause des travaux sur le quai'] },
  { ...blank, type: 'choice', skill: 'vocabulary', promptFr: '« craignent » veut dire ici :', options: ['ont peur', 'espèrent', 'refusent'], answer: 0, evidence: ['certains commerçants du centre craignent de perdre des clients'] },
  { ...blank, type: 'choice', skill: 'comprehension', promptFr: 'Question dont la citation est inventée ?', options: ['a', 'b', 'c'], answer: 0, evidence: ['cette phrase ne figure pas dans le texte'] },
  { ...blank, type: 'trueFalse', promptFr: 'Le marché est fermé un jour par semaine.', answer: 1, justifications: ['Le marché restera ouvert tous les jours sauf le lundi.'], points: 1.5 },
  { ...blank, type: 'trueFalse', promptFr: 'Tous les commerçants sont rassurés.', answer: 0, justifications: ['certains commerçants du centre craignent de perdre des clients'], points: 1.5 },
  { ...blank, type: 'open', length: 'short', promptFr: 'Qui vend au marché, et à partir de quelle heure ?', referenceAnswer: 'Les pêcheurs, dès six heures.', keyPoints: ['les pêcheurs', 'dès six heures'], evidence: ['Les pêcheurs y vendent leur poisson dès six heures.'], points: 2 },
  { ...blank, type: 'open', length: 'short', promptFr: 'Que pensent les habitants ?', referenceAnswer: 'Ils sont contents.', keyPoints: ['ils sont contents'], evidence: ['Les habitants sont contents'], points: 2 },
] }

let directory
beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), 'bank-generation-test-')) })
afterEach(async () => { await rm(directory, { recursive: true, force: true }) })

it('drafts a set in the bank schema, drops unverified questions and serves it through the bank', async () => {
  const provider = { model: 'fixture-author', complete: vi.fn(async () => reply(drafted)) }
  // 核对：第 2 道选择题答得不一样（丢掉），第 2 道判断题原句对不上（丢掉）；盲猜：猜中第 1 道理解题（丢掉）。
  const checkProvider = { model: 'fixture-checker', complete: vi.fn()
    .mockResolvedValueOnce(reply({ answers: [0, 0, 0, 1, 0], quotes: ['', '', '', 'Le marché restera ouvert tous les jours sauf le lundi.', 'Les habitants sont contents'] }))
    .mockResolvedValueOnce(reply({ answers: [0] })) }
  const stages = []
  const result = await generateBankSet({ kind: 'rfi', pageUrl }, { directory, level: 'A2', loadMaterial, provider, checkProvider, onProgress: ({ stage }) => stages.push(stage) })
  expect(result).toMatchObject({ status: 'ready', kind: 'rfi', material: rfiBankMaterial(pageUrl), counts: { received: 8, formatRejected: 1, answerRejected: 2, blindRejected: 1, retained: 3 } })
  expect(stages).toEqual(['drafting', 'checking', 'filtering', 'saving'])
  // 盲猜只发理解选择题，而且不带原文。
  const blind = JSON.parse(checkProvider.complete.mock.calls[1][0].messages[1].content)
  expect(blind.text).toBeUndefined()
  expect(blind.questions).toHaveLength(1)
  const bank = createQuestionBank({ roots: [generatedBankRoot(directory)] })
  const set = await bank.read('rfi', result.material, result.set)
  expect(set.questions.map((question) => question.type)).toEqual(['choice', 'trueFalse', 'open']) // A2 只留 1 道开放题
  expect(set.questions[0]).toMatchObject({ skill: 'vocabulary', review: { answer: 'passed', blind: 'skipped' } })
  // 选项会被打乱，正确项跟着走。
  expect(set.questions[0].options[set.questions[0].answer]).toBe('ont peur')
  expect([...set.questions[0].options].sort()).toEqual(['espèrent', 'ont peur', 'refusent'])
  expect(set.provenance.author).not.toBe(set.provenance.checkedBy)
  expect(JSON.stringify(publicBankSet(set))).not.toContain('Solène Arzel')
  // 再要一次直接用已出好的，不再调用模型。
  expect(await generateBankSet({ kind: 'rfi', pageUrl }, { directory, level: 'A2', loadMaterial, provider, checkProvider })).toMatchObject({ status: 'ready', set: result.set, cached: true })
  expect(provider.complete).toHaveBeenCalledTimes(1)
})

it('only looks when asked for the cache, and saves nothing when too few questions survive', async () => {
  const provider = { model: 'fixture-author', complete: vi.fn(async () => reply({ questions: drafted.questions.slice(0, 2) })) }
  expect(await generateBankSet({ kind: 'rfi', pageUrl }, { directory, level: 'A2', loadMaterial, provider, cacheOnly: true })).toMatchObject({ status: 'empty' })
  expect(provider.complete).not.toHaveBeenCalled()
  const checkProvider = { model: 'fixture-checker', complete: vi.fn().mockResolvedValueOnce(reply({ answers: [0, 1], quotes: ['', ''] })).mockResolvedValueOnce(reply({ answers: [1, 0] })) }
  const result = await generateBankSet({ kind: 'rfi', pageUrl }, { directory, level: 'A2', loadMaterial, provider, checkProvider })
  expect(result).toMatchObject({ status: 'insufficient', counts: { retained: 2 } })
  await expect(readFile(join(generatedBankRoot(directory), 'rfi', result.material, 'x.json'))).rejects.toThrow()
  await expect(generateBankSet({ kind: 'literature', id: 'daudet-chevre' }, { directory })).rejects.toThrow('只有每日更新的 RFI')
})
