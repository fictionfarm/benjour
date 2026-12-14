import { PlayerProvider } from '../shell/PlayerProvider'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as api from '../api'
import { RecordsProvider } from '../learn/records'
import type { AudioAnalysis, DebateResult, DebateScore, LearnRecords } from '../learn/types'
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
const analysis: AudioAnalysis = { transcript: 'Je suis plutôt pour cette règle.', wordsPerMinute: 101, pauses: null, pronunciation: [], referenceDiffs: null, suggestionsZh: ['多举例。'], model: 'gemini-fixture', analyzedAt: '2026-12-13T09:00:00.000Z' }
const score: DebateScore = { level: 'B1', points: 13, maxPoints: 20, model: 'gemini-fixture', heard: true, adviceZh: '论点清楚，例子偏少。', criteria: [{ nameFr: 'Présentation du point de vue', nameZh: '陈述观点', maxPoints: 20, points: 13, reasonZh: '「Je suis plutôt pour cette règle」' }] }
let records: LearnRecords
beforeEach(() => {
  live.options = undefined; live.started = 0; live.turns = TURNS
  records = { directory: '/tmp/speaking-live-ui', settings: { dailyMinutes: 35, oralExaminerService: 'google' }, attempts: [], flags: [], fluency: [], reading: [], listening: [], writing: [], speaking: [] }
  vi.spyOn(api.learnApi, 'records').mockImplementation(() => Promise.resolve(structuredClone(records)))
  vi.spyOn(api.speakingApi, 'debate').mockResolvedValue(result)
  vi.spyOn(api.audioAnalysisApi, 'status').mockResolvedValue({ configured: true, provider: 'gemini', model: 'gemini-fixture', maxSeconds: 420, maxBytes: 1, message: '' })
  vi.spyOn(api.audioAnalysisApi, 'analyzeLong').mockResolvedValue({ ...analysis, audioSeconds: 2, segments: 1 })
  vi.spyOn(api.speakingApi, 'liveScore').mockResolvedValue(score)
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

it('with 口语考官 = Google, the statement and the discussion are one conversation; afterwards the recording is analysed, the examiner marks it, and all of it is saved', async () => {
  const doc = nextSpeakingDocument([])!
  open()
  fireEvent.click(await screen.findByRole('button', { name: '准备好了，开始陈述' }))
  expect(screen.getByText(/对话期间你的声音和这份材料（标题、短文和问题）会发给 Google/u)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '开始录音' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  // The page names only which material it is; the server looks the text up.
  await live.options!.ticket('h-1')
  expect(api.speakingApi.liveToken).toHaveBeenCalledWith({ documentId: doc.id }, 'h-1')
  live.options!.onState('live'); live.options!.onTurns(TURNS)
  expect(await screen.findByRole('log', { name: '考官对话' })).toHaveTextContent('Ils peuvent laisser un numéro')
  expect(screen.queryByRole('button', { name: /检查结构/u })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '结束对话并保存' }))
  // Without a click: the learner's side is analysed as a whole, then the examiner marks the debate with that analysis.
  expect(await screen.findByText('13 / 20')).toBeInTheDocument()
  expect(api.audioAnalysisApi.analyzeLong).toHaveBeenCalledExactlyOnceWith(wave, expect.any(AbortSignal))
  expect(api.speakingApi.liveScore).toHaveBeenCalledExactlyOnceWith({ documentId: doc.id }, TURNS, analysis, wave, expect.any(AbortSignal))
  expect(screen.getByText(/按 DELF B1 口语「表达观点 \+ 讨论」的评分项给分.*考官听了你这一侧的整场录音/u)).toBeInTheDocument()
  fireEvent.click(await screen.findByRole('button', { name: '基本对' }))
  fireEvent.click(screen.getByRole('button', { name: '检查结构' }))
  await screen.findByText('再举个例子。')
  // The structure check reads the learner's side only.
  expect(api.speakingApi.debate).toHaveBeenCalledWith(doc.textFr, doc.questionFr, 'Je suis plutôt pour cette règle.\nIls peuvent laisser un numéro à l’accueil.', expect.anything())
  // The follow-ups were in the conversation: no recorded follow-up stage.
  expect(screen.queryByRole('button', { name: '开始第一个追问' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '看小结' }))
  expect(await screen.findByLabelText('考官对话')).toHaveTextContent('Et les parents qui doivent rester joignables ?')
  expect(screen.queryByRole('heading', { name: '追问 1' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '完成' }))
  await screen.findByRole('heading', { name: '写与说' })
  expect(api.learnApi.addSpeaking).toHaveBeenCalledOnce()
  expect(vi.mocked(api.learnApi.addSpeaking).mock.calls[0][0]).toMatchObject({
    kind: 'debate', documentId: doc.id, live: true, seconds: 2, recognized: 'ok', followUps: [], structure: result.structure, audioAnalysis: analysis, score,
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
  vi.mocked(api.speakingApi.liveScore).mockReset().mockRejectedValueOnce(new Error('Gemini 请求过于频繁，请稍后重试。')).mockResolvedValue(score)
  open()
  fireEvent.click(await screen.findByRole('button', { name: '准备好了，开始陈述' }))
  fireEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  live.options!.onState('live'); live.options!.onTurns(TURNS)
  fireEvent.click(await screen.findByRole('button', { name: '结束对话并保存' }))
  expect(await screen.findByText('Gemini 请求过于频繁，请稍后重试。')).toBeInTheDocument()
  expect(api.speakingApi.debate).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '重试考官评分' }))
  expect(await screen.findByText('13 / 20')).toBeInTheDocument()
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
  expect(screen.getByText(/对话期间你的声音和这道题、材料名和出题所用的那段原文文字（不含音频）会发给 Google/u)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  await live.options!.ticket()
  expect(api.speakingApi.liveToken).toHaveBeenCalledWith({ promptId: 'prompts-fixture-speaking' }, undefined)
})

it('the debate follows the server’s plan and ends by itself when the examiner closes it; the take is then analysed and marked', async () => {
  open()
  fireEvent.click(await screen.findByRole('button', { name: '准备好了，开始陈述' }))
  fireEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  live.options!.onState('live'); live.options!.onTurns(TURNS)
  live.options!.onPlan!({ parts: [{ number: 1, titleFr: 'Point de vue', seconds: 180 }, { number: 2, titleFr: 'Discussion', seconds: 300 }], cues: { next: ['cue-1'], end: 'cue-end' }, functions: { next: 'suite', end: 'fin' } })
  expect(await screen.findByLabelText('口语进度')).toHaveTextContent('第 1 部分 / 共 2 部分 · Point de vue')
  live.options!.onCall!('suite')
  await waitFor(() => expect(screen.getByLabelText('口语进度')).toHaveTextContent('第 2 部分 / 共 2 部分 · Discussion'))
  live.options!.onCall!('fin')
  // No click: the conversation closes once the examiner's last words are over.
  expect(await screen.findByText('考官宣布口语结束，对话已自动结束。', undefined, { timeout: 4000 })).toBeInTheDocument()
  expect(await screen.findByText('13 / 20')).toBeInTheDocument()
  expect(api.speakingApi.liveScore).toHaveBeenCalledOnce()
})

it('the mark waits for the recording’s analysis while the key’s state is still being read; without a key it does not wait', async () => {
  let ready: (value: api.AudioAnalysisStatus) => void = () => {}
  vi.mocked(api.audioAnalysisApi.status).mockReset().mockReturnValue(new Promise((resolve) => { ready = resolve }))
  open()
  fireEvent.click(await screen.findByRole('button', { name: '准备好了，开始陈述' }))
  fireEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  live.options!.onState('live'); live.options!.onTurns(TURNS)
  fireEvent.click(await screen.findByRole('button', { name: '结束对话并保存' }))
  expect(await screen.findByText('等整场录音分析完成后，考官按评分项给分。')).toBeInTheDocument()
  expect(api.speakingApi.liveScore).not.toHaveBeenCalled()
  ready({ configured: false, provider: 'gemini', model: 'gemini-fixture', maxSeconds: 420, maxBytes: 1, message: '还没有 Gemini 密钥' })
  // No key: no analysis is coming, the mark is asked for (and fails with its own reason at the server).
  await waitFor(() => expect(api.speakingApi.liveScore).toHaveBeenCalledExactlyOnceWith({ documentId: nextSpeakingDocument([])!.id }, TURNS, undefined, wave, expect.any(AbortSignal)))
  expect(api.audioAnalysisApi.analyzeLong).not.toHaveBeenCalled()
})
