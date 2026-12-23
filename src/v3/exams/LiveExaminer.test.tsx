import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LiveExaminer } from './LiveExaminer'
import { examsApi } from '../api'
import { startLiveMicrophone } from './liveAudio'
import type { LiveSessionOptions, LiveTurn } from './liveSession'

// The microphone, the loudspeaker and the connection are stand-ins: no audio device and no network.
const live = vi.hoisted(() => ({ options: undefined as LiveSessionOptions | undefined, started: 0, turns: [] as LiveTurn[], cues: [] as string[] }))
vi.mock('./liveAudio', () => ({ startLiveMicrophone: vi.fn(), createLivePlayer: () => ({ play: vi.fn(), flush: vi.fn(), close: vi.fn(), playing: () => false }) }))
vi.mock('./liveSession', () => ({ createLiveSession: (options: LiveSessionOptions) => {
  live.options = options
  return { start: () => { live.started += 1; options.onState('connecting') }, sendAudio: vi.fn(), sendCue: (text: string) => { live.cues.push(text) }, speaking: () => false, stop: () => { options.onState('ended'); return live.turns }, turns: () => live.turns }
} }))
vi.mock('../shell/playerContext', () => ({ usePlayer: () => ({ player: { pause: vi.fn(), play: vi.fn() } }) }))
const TURNS: LiveTurn[] = [{ role: 'examiner', text: 'Bonjour. Présentez-vous.' }, { role: 'candidate', text: 'Je m’appelle Lin.' }]
const wave = new Blob(['invented-wave'], { type: 'audio/wav' })
beforeEach(() => { live.options = undefined; live.started = 0; live.turns = TURNS; live.cues = []; vi.mocked(startLiveMicrophone).mockResolvedValue({ stop: () => Promise.resolve(wave) }) })
afterEach(() => { vi.useRealTimers(); cleanup(); vi.restoreAllMocks(); vi.mocked(startLiveMicrophone).mockReset() })
const view = (props: Partial<Parameters<typeof LiveExaminer>[0]> = {}) => render(<LiveExaminer activityId="mock-x-po" mockId="mock-x" maximum={60} disabled={false} recordings={[]} onSaved={vi.fn()} {...props} />)

it('says what goes to Google before anything starts', () => {
  view()
  expect(screen.getByText(/你的声音、这套题口语各部分的说明和你抽到的题目会发给 Google.*交卷后考官听录音按评分表评分/u)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '开始和考官对话' })).toBeEnabled()
  expect(live.options).toBeUndefined()
})

it('a microphone that will not open connects nothing', async () => {
  vi.mocked(startLiveMicrophone).mockRejectedValue(new Error('没有找到可用的麦克风。'))
  view()
  await userEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('没有找到可用的麦克风。')
  expect(live.started).toBe(0)
})

it('shows both sides while talking, then saves the transcript and the learner’s recording; nothing is marked during the conversation', async () => {
  const transcript = vi.spyOn(examsApi, 'oralLiveTranscript').mockResolvedValue({ text: '', model: 'gemini-4-live', edited: false, at: '' })
  const recording = vi.spyOn(examsApi, 'mockRecording').mockResolvedValue({ recording: 'r.wav' })
  const feedback = vi.spyOn(examsApi, 'oralFeedback'), grade = vi.spyOn(examsApi, 'selfGrade')
  const saved = vi.fn()
  view({ onSaved: saved })
  await userEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  live.options!.onState('live'); live.options!.onTurns(TURNS)
  expect(await screen.findByText('考官在线，直接说话')).toBeInTheDocument()
  expect(screen.getByRole('log', { name: '考官对话' })).toHaveTextContent('Je m’appelle Lin.')
  await userEvent.click(screen.getByRole('button', { name: '结束对话' }))
  await waitFor(() => expect(saved).toHaveBeenCalledOnce())
  expect(transcript).toHaveBeenCalledWith('mock-x-po', expect.stringMatching(/^live-/u), TURNS)
  expect(recording).toHaveBeenCalledWith('mock-x', wave)
  expect(feedback).not.toHaveBeenCalled(); expect(grade).not.toHaveBeenCalled()
  expect(screen.getByText(/对话已保存/u)).toBeInTheDocument()
})

it('a lost examiner says why, offers only a reconnection to Google, and never starts a local recorder', async () => {
  view()
  await userEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  live.options!.onState('failed', '还没有 Gemini 密钥，考官没有接通。')
  expect(await screen.findByRole('alert')).toHaveTextContent('还没有 Gemini 密钥，考官没有接通。 不会改用本机代替')
  expect(screen.queryByRole('button', { name: '开始录音' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '重新连接考官' }))
  expect(live.started).toBe(2)
})

it('a failed save keeps the conversation for another try', async () => {
  const transcript = vi.spyOn(examsApi, 'oralLiveTranscript').mockRejectedValueOnce(new Error('本机写入失败。')).mockResolvedValue({ text: '', model: null, edited: false, at: '' })
  const recording = vi.spyOn(examsApi, 'practiceRecording').mockResolvedValue({ recording: 'r.wav' })
  const saved = vi.fn()
  view({ mockId: undefined, activityId: 'practice-1', onSaved: saved })
  await userEvent.click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  await userEvent.click(screen.getByRole('button', { name: '结束对话' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('本机写入失败。')
  await userEvent.click(screen.getByRole('button', { name: '重试保存对话' }))
  await waitFor(() => expect(saved).toHaveBeenCalledOnce())
  expect(transcript).toHaveBeenCalledTimes(2)
  expect(transcript.mock.calls[0][1]).toBe(transcript.mock.calls[1][1])
  expect(recording).toHaveBeenCalledExactlyOnceWith('practice-1', wave)
})

it('shows which part is in progress, sends the plan’s cue when its time is up, and ends and saves by itself when the examiner closes the oral', async () => {
  vi.spyOn(examsApi, 'oralLiveTranscript').mockResolvedValue({ text: '', model: 'gemini-4-live', edited: false, at: '' })
  const recording = vi.spyOn(examsApi, 'mockRecording').mockResolvedValue({ recording: 'r.wav' })
  const saved = vi.fn()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  view({ onSaved: saved })
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  const plan = { parts: [{ number: 1, titleFr: 'Entretien inventé', seconds: 2 }, { number: 2, titleFr: 'Scène inventée', seconds: 3 }], cues: { next: ['cue-1'], end: 'cue-end' }, functions: { next: 'suite', end: 'fin' } }
  act(() => { live.options!.onState('live'); live.options!.onPlan!(plan) })
  expect(screen.getByLabelText('口语进度')).toHaveTextContent('Entretien inventé0:00 / 0:02第 1 部分 / 共 2 部分')
  expect(screen.getByRole('timer', { name: '这一部分已用时间' })).toHaveTextContent('0:00')
  act(() => { vi.advanceTimersByTime(2000) })
  expect(live.cues).toEqual(['cue-1'])
  act(() => { live.options!.onCall!('suite') })
  expect(screen.getByLabelText('口语进度')).toHaveTextContent(/Scène inventée.*第 2 部分 \/ 共 2 部分/u)
  act(() => { live.options!.onCall!('fin'); vi.advanceTimersByTime(2000) })
  vi.useRealTimers()
  await waitFor(() => expect(saved).toHaveBeenCalledOnce())
  expect(recording).toHaveBeenCalledWith('mock-x', wave)
  expect(screen.getByText('考官宣布口语结束，对话已自动结束。')).toBeInTheDocument()
  expect(screen.queryByLabelText('口语进度')).not.toBeInTheDocument()
  expect(live.cues).toEqual(['cue-1'])
})

it('ends by the clock when the examiner never ends the oral', async () => {
  vi.spyOn(examsApi, 'oralLiveTranscript').mockResolvedValue({ text: '', model: 'gemini-4-live', edited: false, at: '' })
  vi.spyOn(examsApi, 'mockRecording').mockResolvedValue({ recording: 'r.wav' })
  const saved = vi.fn()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  view({ onSaved: saved })
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: '开始和考官对话' }))
  await waitFor(() => expect(live.started).toBe(1))
  act(() => { live.options!.onState('live'); live.options!.onPlan!({ parts: [{ number: 1, titleFr: 'Seule partie', seconds: 1 }], cues: { next: [], end: 'cue-end' }, functions: { next: 'suite', end: 'fin' } }) })
  act(() => { vi.advanceTimersByTime(1000) })
  expect(live.cues).toEqual(['cue-end'])
  act(() => { vi.advanceTimersByTime(41_000) })
  vi.useRealTimers()
  await waitFor(() => expect(saved).toHaveBeenCalledOnce())
  expect(screen.getByText('口语时间到，对话已自动结束。')).toBeInTheDocument()
})
