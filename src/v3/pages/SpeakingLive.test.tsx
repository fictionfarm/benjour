import { PlayerProvider } from '../shell/PlayerProvider'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as api from '../api'
import { RecordsProvider } from '../learn/records'
import type { AudioAnalysis, DebateResult, DebateReview, LearnRecords } from '../learn/types'
import { nextSpeakingDocument } from '../learn/speaking'
import { startSpeechRecorder } from '../speaking/recorder'
import { startLiveMicrophone } from '../exams/liveAudio'
import type { LiveSessionOptions, LiveTurn } from '../exams/liveSession'
import { SpeakingPage } from './Speaking'

// 口语答辩 with the live examiner. The microphone, the loudspeaker and the connection are stand-ins: no audio device, no network.
const live = vi.hoisted(() => ({ options: undefined as LiveSessionOptions | undefined, started: 0, turns: [] as LiveTurn[] }))
vi.mock('../speaking/recorder', () => ({ startSpeechRecorder: vi.fn() }))
vi.mock('../exams/liveAudio', () => ({ startLiveMicrophone: vi.fn(), createLivePlayer: () => ({ play: vi.fn(), flush: vi.fn(), close: vi.fn(), playing: () => false }) }))
vi.mock('../exams/liveSession', () => ({ createLiveSession: (options: LiveSessionOptions) => {
  live.options = options
  return { start: () => { live.started += 1; options.onState('connecting') }, sendAudio: vi.fn(), sendCue: vi.fn(), speaking: () => false, stop: () => { options.onState('ended'); return live.turns }, turns: () => live.turns }
} }))
const TURNS: LiveTurn[] = [
  { role: 'examiner', text: 'Bonjour. Quel est votre point de vue ?' }, { role: 'candidate', text: 'Je suis plutôt pour cette règle.' },
  { role: 'examiner', text: 'Et les parents qui doivent rester joignables ?' }, { role: 'candidate', text: 'Ils peuvent laisser un numéro à l’accueil.' },
]
const result: DebateResult = { structure: { position: true, positionFr: 'Je suis plutôt pour cette règle.', arguments: [], conclusion: false, connecteurs: [], adviceZh: '再举个例子。' },
  followUps: [{ questionFr: 'Pourquoi ?', whyZh: '展开。' }, { questionFr: 'Un exemple ?', whyZh: '例子。' }] }
// 2 seconds of 16 kHz 16-bit mono after the 44-byte header.
const wave = new Blob([new Uint8Array(44 + 64_000)], { type: 'audio/wav' })
const analysis: AudioAnalysis = { transcript: null, wordsPerMinute: 101, pauses: { count: 3, longestSeconds: 1.8, fillers: ['euh'] }, pronunciation: [{ word: 'numéro', heard: 'numero', expected: 'ny.me.ʁo', noteZh: 'u 读 [y]。' }], referenceDiffs: null, suggestionsZh: ['多举例。'], model: 'gemini-fixture', analyzedAt: '2026-12-13T09:00:00.000Z' }
const score: DebateReview['score'] = { level: 'B1', points: 13, maxPoints: 20, model: 'gemini-fixture', heard: true, adviceZh: '论点清楚，例子偏少。', criteria: [{ nameFr: 'Présentation du point de vue', nameZh: '陈述观点', maxPoints: 20, points: 13, reasonZh: '「Je suis plutôt pour cette règle」' }] }
const review: DebateReview = { score, structure: result.structure, speech: analysis }
let records: LearnRecords
beforeEach(() => {
  live.options = undefined; live.started = 0; live.turns = TURNS
  records = { directory: '/tmp/speaking-live-ui', settings: { dailyMinutes: 35, oralExaminerService: 'google' }, attempts: [], flags: [], fluency: [], reading: [], listening: [], writing: [], speaking: [] }
  vi.spyOn(api.learnApi, 'records').mockImplementation(() => Promise.resolve(structuredClone(records)))
  vi.spyOn(api.speakingApi, 'debate').mockResolvedValue(result)
  vi.spyOn(api.audioAnalysisApi, 'status').mockResolvedValue({ configured: true, provider: 'gemini', model: 'gemini-fixture', maxSeconds: 420, maxBytes: 1, message: '' })
  vi.spyOn(api.speakingApi, 'liveScore').mockResolvedValue(review)
  vi.spyOn(api.speakingApi, 'liveToken').mockResolvedValue({ token: 'invented', url: 'wss://invented', setup: {} })
  vi.spyOn(api.learnApi, 'addSpeaking').mockImplementation((record) => { const saved = { ...record, at: new Date().toISOString() }; records.speaking.push(saved); return Promise.resolve(saved) })
  vi.mocked(startLiveMicrophone).mockReset().mockResolvedValue({ stop: () => Promise.resolve(wave) })
  vi.mocked(startSpeechRecorder).mockReset()
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:test-audio'), revokeObjectURL: vi.fn() }))
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const open = () => render(<PlayerProvider><MemoryRouter initialEntries={['/speaking?mode=practice']}><RecordsProvider><Routes>
  <Route path="/speaking" element={<SpeakingPage />} /><Route path="/practice/output" element={<h1>写与说</h1>} />
</Routes></RecordsProvider></MemoryRouter></PlayerProvider>)

it('with 口语考官 = Google, the statement and the discussion are one conversation; afterwards one request gives the mark, the structure and the pronunciation, and all of it is saved', async () => {
  const doc = nextSpeakingDocument([])!, analyze = vi.spyOn(api.audioAnalysisApi, 'analyze')
  open()
  fireEvent.click(await screen.findByRole('button', { name: '准备好了，开始陈述' }))
  expect(screen.getByText(/对话期间你的声音和这份材料会发给 Google/u)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '开始录音' })).not.toBeInTheDocument()
  // The subject stays above the conversation.
  expect(within(screen.getByRole('region', { name: '题目与对话' })).getByText(doc.questionFr)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  // The page names only which material it is; the server looks the text up.
  await live.options!.ticket('h-1')
  expect(api.speakingApi.liveToken).toHaveBeenCalledWith({ documentId: doc.id }, 'h-1')
  live.options!.onState('live'); live.options!.onTurns(TURNS)
  const log = await screen.findByRole('log', { name: '考官对话' })
  expect(within(log).getByText('Ils peuvent laisser un numéro à l’accueil.')).toHaveAttribute('data-role', 'candidate')
  expect(within(log).getByText('Bonjour. Quel est votre point de vue ?')).toHaveAttribute('data-role', 'examiner')
  let finish: (value: DebateReview) => void = () => {}
  vi.mocked(api.speakingApi.liveScore).mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  fireEvent.click(screen.getByRole('button', { name: '结束对话' }))
  // Without a click, one thing happens: one request with the recording. While it runs there is one status and no other control.
  expect(await screen.findByText('考官正在听录音并评分…')).toBeInTheDocument()
  for (const name of [/检查结构/u, /识别/u, /基本对/u, /跳过/u, /不等录音分析/u, /分析录音/u, /完成/u, /再练一题/u]) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  expect(screen.queryByRole('group', { name: '识别得怎么样？' })).not.toBeInTheDocument()
  finish(review)
  const panel = await screen.findByRole('group', { name: '考官评分结果' })
  expect(api.speakingApi.liveScore).toHaveBeenCalledExactlyOnceWith({ documentId: doc.id }, TURNS, wave, expect.any(AbortSignal))
  expect(api.speakingApi.debate).not.toHaveBeenCalled(); expect(analyze).not.toHaveBeenCalled()
  // One panel: the total and a sentence, the items, the structure, pronunciation and fluency.
  expect(panel.querySelector('.live9-total')).toHaveTextContent('13 / 20'); expect(within(panel).getByText('论点清楚，例子偏少。')).toBeInTheDocument()
  expect(within(panel).getByRole('region', { name: '评分项' })).toHaveTextContent('陈述观点Présentation du point de vue13 / 20')
  expect(within(panel).getByRole('region', { name: '结构' })).toHaveTextContent('最该补再举个例子。')
  expect(within(panel).getByRole('region', { name: '发音与流利度' })).toHaveTextContent('101 词/分')
  // Who was sent what: one small line under the result.
  expect(screen.getByText(/按 DELF B1 口语「表达观点 \+ 讨论」的评分项给分.*你这一侧的录音（评分后即从 Google 删除）发给了 Google Gemini/u)).toBeInTheDocument()
  // A quotation, or a pronunciation issue, shows where it was said in the conversation on the left.
  fireEvent.click(within(within(panel).getByRole('region', { name: '评分项' })).getByRole('button', { name: 'Je suis plutôt pour cette règle' }))
  expect(log.querySelector('[data-marked] mark')).toHaveTextContent('Je suis plutôt pour cette règle')
  fireEvent.click(within(panel).getByRole('button', { name: 'numéro' }))
  expect(log.querySelector('[data-marked]')).toHaveTextContent('Ils peuvent laisser un numéro à l’accueil.')
  expect(screen.queryByRole('heading', { name: '追问 1' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '完成' }))
  await screen.findByRole('heading', { name: '写与说' })
  expect(api.learnApi.addSpeaking).toHaveBeenCalledOnce()
  expect(vi.mocked(api.learnApi.addSpeaking).mock.calls[0][0]).toMatchObject({
    kind: 'debate', documentId: doc.id, live: true, seconds: 2, recognized: null, followUps: [], structure: result.structure, audioAnalysis: analysis, score,
    transcript: 'Examinateur : Bonjour. Quel est votre point de vue ?\nCandidat : Je suis plutôt pour cette règle.\nExaminateur : Et les parents qui doivent rester joignables ?\nCandidat : Ils peuvent laisser un numéro à l’accueil.',
  })
  expect(startSpeechRecorder).not.toHaveBeenCalled()
})

it('a lost examiner says why and never starts a local recorder in its place', async () => {
  open()
  fireEvent.click(await screen.findByRole('button', { name: '准备好了，开始陈述' }))
  fireEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  live.options!.onState('failed', '还没有 Gemini 密钥，考官没有接通。')
  expect(await screen.findByRole('alert')).toHaveTextContent('还没有 Gemini 密钥，考官没有接通。 不会改用本机录音代替')
  expect(screen.queryByRole('button', { name: '开始录音' })).not.toBeInTheDocument()
  expect(startSpeechRecorder).not.toHaveBeenCalled()
})

it('with 只录音, the debate is as before and nothing connects', async () => {
  records.settings.oralExaminerService = 'local'
  open()
  fireEvent.click(await screen.findByRole('button', { name: '准备好了，开始陈述' }))
  expect(await screen.findByRole('button', { name: '开始录音' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '开始和考官对话' })).not.toBeInTheDocument()
  expect(live.options).toBeUndefined()
})

it('a typed statement does not connect the examiner', async () => {
  open()
  fireEvent.click(await screen.findByRole('button', { name: '直接输入陈述' }))
  expect(screen.getByRole('textbox', { name: '陈述文字' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '开始和考官对话' })).not.toBeInTheDocument()
})

it('a mark that fails says why and can be asked for again; nothing else marks in its place', async () => {
  vi.mocked(api.speakingApi.liveScore).mockReset().mockRejectedValueOnce(new Error('Gemini 请求过于频繁，请稍后重试。')).mockResolvedValue(review)
  open()
  fireEvent.click(await screen.findByRole('button', { name: '准备好了，开始陈述' }))
  fireEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  live.options!.onState('live'); live.options!.onTurns(TURNS)
  fireEvent.click(await screen.findByRole('button', { name: '结束对话' }))
  expect(await screen.findByText('Gemini 请求过于频繁，请稍后重试。')).toBeInTheDocument()
  expect(api.speakingApi.debate).not.toHaveBeenCalled()
  // One reason, one button; the practice can still be kept without a mark.
  expect(screen.getByRole('button', { name: '完成' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: '请考官重新评分' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  expect(await screen.findByRole('group', { name: '考官评分结果' })).toBeInTheDocument()
  expect(api.speakingApi.liveScore).toHaveBeenCalledTimes(2)
})

it('a speaking prompt made from a material names only its id; the server looks the question and its sentences up', async () => {
  vi.spyOn(api.materialApi, 'prompt').mockResolvedValue({
    id: 'prompts-fixture-speaking', kind: 'speaking', level: 'A2', accuracy: 'original', returnTo: '/listening',
    material: { kind: 'rfi', id: 'fixture', label: 'Émission inventée', range: { unit: 'character', from: 0, to: 100 } },
    questionFr: 'Que pensez-vous des nuages à louer ?', explanationZh: '谈谈你对出租云朵的看法。', anglesZh: ['价格'], words: 40,
    evidence: ['Les nuages inventés se louent à la semaine.'], positions: [{ start: 0, end: 20 }], sourceRef: { kind: 'rfi', id: 'fixture', label: 'Émission inventée' },
  })
  render(<PlayerProvider><MemoryRouter initialEntries={['/speaking?prompt=prompts-fixture-speaking']}><RecordsProvider><Routes><Route path="/speaking" element={<SpeakingPage />} /></Routes></RecordsProvider></MemoryRouter></PlayerProvider>)
  fireEvent.click(await screen.findByRole('button', { name: '准备好了，开始陈述' }))
  expect(screen.getByText(/对话期间你的声音、这道题和出题所用的那段原文文字会发给 Google/u)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  await live.options!.ticket()
  expect(api.speakingApi.liveToken).toHaveBeenCalledWith({ promptId: 'prompts-fixture-speaking' }, undefined)
})

it('the debate follows the server’s plan and ends by itself when the examiner closes it; the take is then marked', async () => {
  open()
  fireEvent.click(await screen.findByRole('button', { name: '准备好了，开始陈述' }))
  fireEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  live.options!.onState('live'); live.options!.onTurns(TURNS)
  live.options!.onPlan!({ parts: [{ number: 1, titleFr: 'Point de vue', seconds: 180 }, { number: 2, titleFr: 'Discussion', seconds: 300 }], cues: { next: ['cue-1'], end: 'cue-end' }, functions: { next: 'suite', end: 'fin' } })
  expect(await screen.findByLabelText('口语进度')).toHaveTextContent(/Point de vue.*第 1 部分 \/ 共 2 部分/u)
  live.options!.onCall!('suite')
  await waitFor(() => expect(screen.getByLabelText('口语进度')).toHaveTextContent(/Discussion.*第 2 部分 \/ 共 2 部分/u))
  live.options!.onCall!('fin')
  // No click: the conversation closes once the examiner's last words are over.
  expect(await screen.findByRole('group', { name: '考官评分结果' }, { timeout: 4000 })).toBeInTheDocument()
  expect(api.speakingApi.liveScore).toHaveBeenCalledOnce()
})

it('a conversation in which the learner said nothing is not marked, and can be begun again', async () => {
  live.turns = [TURNS[0]]
  open()
  fireEvent.click(await screen.findByRole('button', { name: '准备好了，开始陈述' }))
  fireEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  live.options!.onState('live'); live.options!.onTurns(live.turns)
  fireEvent.click(await screen.findByRole('button', { name: '结束对话' }))
  expect(await screen.findByText('这次对话里没有你的发言，没有评分。可以再开始一次。')).toBeInTheDocument()
  expect(api.speakingApi.liveScore).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '再开始一次对话' }))
  await waitFor(() => expect(live.started).toBe(2))
})
