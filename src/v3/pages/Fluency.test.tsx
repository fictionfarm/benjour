import { PlayerProvider } from '../shell/PlayerProvider'
import { act, cleanup, configure, fireEvent, getConfig, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useContext } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { conjugate, withSubject, type Person, type Tense } from '@/learn/conjugation.mjs'
import * as api from '../api'
import * as fluency from '../learn/fluency'
import { RecordsContext } from '../learn/recordsContext'
import type { AudioAnalysis, FluencyInput, LearnRecords } from '../learn/types'
import { startSpeechRecorder } from '../speaking/recorder'
import { FluencyPage } from './Fluency'
import { StepProvider } from '../shell/StepProvider'
import { StepContext } from '../shell/stepContext'

vi.mock('../speaking/recorder', () => ({ startSpeechRecorder: vi.fn() }))

/** The question counter is in the toolbar (useLearningStep), not on the page; this stands in for it. */
function StepText() { const { step } = useContext(StepContext); return step ? <p data-testid="step">{step.title} · {step.progress}</p> : null }

const originalConfig = getConfig()
type TestAudio = Omit<HTMLMediaElement, 'play' | 'pause'> & { play: () => Promise<void>; pause: () => void }
const players: TestAudio[] = []
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] })
  // RTL's default microtask drain only detects Jest's fake timers. Drain React
  // through act here so user-event can advance Vitest's clock deterministically.
  configure({ asyncWrapper: async (callback) => {
    let result: unknown
    await act(async () => { result = await callback() })
    return result
  } })
  HTMLElement.prototype.scrollTo = vi.fn()
  players.length = 0
  vi.spyOn(api, 'frenchSpeech').mockResolvedValue(new Blob(['test'], { type: 'audio/wav' }))
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    if (!players.includes(this)) players.push(this)
    this.dispatchEvent(new Event('playing')); return Promise.resolve()
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) { this.dispatchEvent(new Event('pause')) })
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:test-audio')
    static revokeObjectURL = vi.fn()
  })
})
afterEach(() => { cleanup(); configure(originalConfig); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

const shadowAttach = vi.fn<(sessionId: string, sentenceIndex: number, analysis: AudioAnalysis) => Promise<void>>().mockResolvedValue(undefined)
function Where() { const location = useLocation(); return <p data-testid="where">{location.search}</p> }
function open(mode: string, save = vi.fn<(record: FluencyInput) => Promise<void>>().mockResolvedValue(undefined), strict = false, changes: Partial<LearnRecords> = {},
  attachFluencyAudioAnalysis?: (sessionId: string, rep: number, analysis: AudioAnalysis) => Promise<void>) {
  const records: LearnRecords = { directory: '/tmp/test', attempts: [], flags: [], fluency: [], reading: [], listening: [], writing: [], speaking: [], settings: { dailyMinutes: 15 }, ...changes }
  const page = <PlayerProvider><MemoryRouter initialEntries={[`/fluency?mode=${mode}`]}>
    <RecordsContext.Provider value={{
      records, recordFluency: save, attachFluencyAudioAnalysis, attachShadowAudioAnalysis: shadowAttach, recordReading: vi.fn(), recordListening: vi.fn(), recordWriting: vi.fn(), recordSpeaking: vi.fn(), recordMaterialAttempt: vi.fn(), recordAttempt: vi.fn(), flagItem: vi.fn(), saveSettings: vi.fn(), flush: vi.fn(), reload: vi.fn(),
    }}><StepProvider><StepText /><Where /><main id="main-content"><FluencyPage /></main></StepProvider></RecordsContext.Provider>
  </MemoryRouter></PlayerProvider>
  render(strict ? <StrictMode>{page}</StrictMode> : page)
  return { save, user: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }) }
}

function correctAnswer() {
  const [subject, verb, label] = document.querySelector('.fluency3-question')!.textContent.split(' · ')
  const tenses: Record<string, Tense> = { 现在时: 'présent', 复合过去时: 'passé composé', 未完成过去时: 'imparfait', 简单将来时: 'futur simple' }
  const person = (subject === 'elle' ? 'il' : subject === 'elles' ? 'ils' : subject) as Person
  const gender = subject.startsWith('elle') ? 'f' : 'm'
  return withSubject(person, conjugate(verb, tenses[label], person, { gender })[0], { gender })
}

describe('fluency components (DOM simulation, not browser acceptance)', () => {
  it('advances a correct answer at 300 ms and keeps a wrong one until Enter', async () => {
    const { save, user } = open('conjugation')
    const field = screen.getByRole('textbox', { name: '写出主语＋变位' })
    expect(screen.queryByText('时间到了，把当前这题做完。')).not.toBeInTheDocument()
    expect(screen.queryByText('时间到了，完成这题后看小结。')).not.toBeInTheDocument()
    expect(field).toHaveFocus()
    await user.type(field, correctAnswer())
    await user.keyboard('{Enter}')
    expect(screen.getByText('对了')).toBeInTheDocument()
    await act(() => vi.advanceTimersByTime(299))
    expect(field).toBeDisabled()
    await act(() => vi.advanceTimersByTime(1))
    expect(field).toBeEnabled()
    expect(field).toHaveValue('')
    expect(field).toHaveFocus()
    await user.type(field, 'erreur')
    await user.keyboard('{Enter}')
    await act(() => vi.advanceTimersByTime(500))
    expect(screen.getByText('不对')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '继续' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(field).toHaveFocus()
    await user.click(screen.getByRole('button', { name: '结束' }))
    expect(screen.getByText(/答对 1 \/ 2/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '答错的' })).toBeInTheDocument()
    expect(save).toHaveBeenCalledTimes(2)
    // Free practice: another round is the default button (and takes the focus), leaving is the second choice.
    const again = screen.getByRole('button', { name: '再来一轮' })
    expect(again).toHaveClass('primary'); expect(again).toHaveFocus()
    expect(screen.getByRole('link', { name: '回到练习' })).not.toHaveClass('primary')
    const before = screen.getByTestId('where').textContent
    await user.click(again)
    expect(screen.getByTestId('where').textContent).toMatch(/^\?mode=conjugation&n=\w+$/u)
    expect(screen.getByTestId('where').textContent).not.toBe(before)
    expect(screen.getByRole('textbox', { name: '写出主语＋变位' })).toHaveValue('')
  })

  it('finishes a ten-question round and records completion before carrying daily practice into reading', async () => {
    const { save, user } = open('today')
    expect(screen.queryByRole('timer')).not.toBeInTheDocument()
    for (let i = 0; i < 10; i++) {
      const field = screen.getByRole('textbox')
      await user.type(field, correctAnswer())
      await user.keyboard('{Enter}')
      await act(() => vi.advanceTimersByTime(300))
    }
    expect(screen.getByRole('heading', { name: '变位速答小结' })).toBeInTheDocument()
    expect(save.mock.calls[10][0]).toMatchObject({ kind: 'round-complete', count: 10 })
    await user.click(screen.getByRole('button', { name: '继续跟读' }))
    await act(() => vi.advanceTimersByTime(10000))
    for (let i = 0; i < 7; i++) await user.keyboard('{Enter}')
    expect(screen.getByRole('heading', { name: '流利度小结' })).toBeInTheDocument()
    expect(save.mock.calls[11][0]).toMatchObject({ kind: 'shadow', sentences: 7, seconds: 10, sessionId: save.mock.calls[0][0].sessionId })
    // 今天's round has one way out.
    expect(screen.getByRole('link', { name: '回到今天' })).toHaveClass('primary')
    expect(screen.queryByRole('button', { name: '再来一轮' })).not.toBeInTheDocument()
  })

  it('hands the round completion to the record queue at once, even when the tenth answer is still being saved and then fails', async () => {
    let failTenth!: (reason: Error) => void
    const save = vi.fn<(record: FluencyInput) => Promise<void>>().mockResolvedValue(undefined)
    const { user } = open('today', save)
    for (let i = 0; i < 10; i++) {
      if (i === 9) save.mockImplementationOnce(() => new Promise((_, reject) => { failTenth = reject }))
      await user.type(screen.getByRole('textbox'), correctAnswer())
      await user.keyboard('{Enter}')
      await act(() => vi.advanceTimersByTime(300))
    }
    // Queued behind the tenth answer, not held back in the page until that answer is saved.
    expect(save.mock.calls[10][0]).toMatchObject({ kind: 'round-complete', count: 10 })
    await act(() => { failTenth(new Error('正在导出备份，请稍候。')); return Promise.resolve() })
    expect(save).toHaveBeenCalledTimes(11)
  })

  it('preserves failed writes and retries before enabling the summary exit', async () => {
    const save = vi.fn<(record: FluencyInput) => Promise<void>>().mockRejectedValueOnce(new Error('磁盘不可写')).mockResolvedValue(undefined)
    const { user } = open('conjugation', save)
    await user.type(screen.getByRole('textbox'), correctAnswer())
    await user.keyboard('{Enter}')
    await act(() => vi.advanceTimersByTime(300))
    await user.click(screen.getByRole('button', { name: '结束' }))
    expect(screen.getByRole('alert')).toHaveTextContent('磁盘不可写')
    expect(screen.getByRole('button', { name: '保存后回到练习' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '重试保存' }))
    expect(screen.getByRole('link', { name: '回到练习' })).toBeInTheDocument()
    expect(save.mock.calls[1][0]).toEqual(save.mock.calls[0][0])
    expect(save.mock.calls[0][0].clientId).toEqual(expect.any(String))
  })

  it('keeps shadowing usable after a failed speech request and sends the chosen speed', async () => {
    const speak = vi.mocked(api.frenchSpeech).mockRejectedValue(new Error('语音模型缺失'))
    const { user } = open('shadow')
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(speak).toHaveBeenCalledTimes(1)
    expect(speak).toHaveBeenLastCalledWith(fluency.TEXTS[0].sentences[0], 1, expect.any(AbortSignal))
    expect(screen.getByRole('alert')).toHaveTextContent('语音模型缺失')
    await user.selectOptions(screen.getByRole('combobox'), '0.85')
    expect(speak).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: '重听' }))
    expect(speak).toHaveBeenCalledTimes(2)
    expect(speak).toHaveBeenLastCalledWith(fluency.TEXTS[0].sentences[0], 0.85, expect.any(AbortSignal))
    expect(screen.getByRole('alert')).toHaveTextContent('语音模型缺失')
    expect(screen.getByRole('button', { name: '重听' })).toBeEnabled()
    await user.keyboard('{Enter}')
    // The toolbar's step counts the sentences; the line over the sentence names the text and does not count again.
    expect(document.querySelector('.fluency3-sentence')).toHaveTextContent(fluency.TEXTS[0].sentences[1])
    expect(document.querySelector('.v8-kicker')).not.toHaveTextContent(/\d \/ \d/)
  })

  it('autoplays each sentence once in StrictMode, supports replay and stops the previous audio', async () => {
    const { user } = open('shadow', undefined, true)
    const speak = vi.mocked(api.frenchSpeech)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(speak).toHaveBeenCalledTimes(2)
    expect(speak.mock.calls[1][0]).toBe(fluency.TEXTS[0].sentences[1])
    expect(players[0].play).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: '下一句' })).toHaveFocus()
    act(() => { fireEvent.ended(players[0]) })
    await user.click(screen.getByRole('button', { name: '盖住文字' }))
    await user.selectOptions(screen.getByRole('combobox'), '0.85')
    expect(speak).toHaveBeenCalledTimes(2)
    await user.click(screen.getByRole('button', { name: '重听' }))
    expect(speak).toHaveBeenCalledTimes(4)
    await user.keyboard('{Enter}')
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(players[0].pause).toHaveBeenCalled()
    expect(players).toHaveLength(1)
    expect(speak).toHaveBeenCalledTimes(5)
    expect(speak).toHaveBeenLastCalledWith(fluency.TEXTS[0].sentences[2], 0.85, expect.any(AbortSignal))
    expect(speak.mock.calls.filter(([text, speed]) => text === fluency.TEXTS[0].sentences[1] && speed === 0.85)).toHaveLength(1)
    expect(players[0].play).toHaveBeenCalledTimes(3)
  })

  it('discards a late speech response after moving to the next sentence', async () => {
    let resolveFirst!: (blob: Blob) => void
    const speak = vi.mocked(api.frenchSpeech).mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
    const { user } = open('shadow')
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    const firstSignal = speak.mock.calls[0][2]!
    await user.keyboard('{Enter}')
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(firstSignal.aborted).toBe(true)
    await act(async () => { resolveFirst(new Blob(['late'])); await Promise.resolve() })
    expect(players).toHaveLength(1)
    expect(speak).toHaveBeenLastCalledWith(fluency.TEXTS[0].sentences[2], 1, expect.any(AbortSignal))
  })

  it('shows que in the subjunctive feedback and summary', async () => {
    vi.spyOn(fluency, 'pickCell').mockReturnValue({ verb: 'faire', tense: 'subjonctif présent', person: 'nous' })
    const { user } = open('conjugation')
    await user.type(screen.getByRole('textbox'), 'nous faisons')
    await user.keyboard('{Enter}')
    expect(document.querySelector('.feedback3 .key')).toHaveTextContent('que nous fassions')
    await user.click(screen.getByRole('button', { name: '结束' }))
    expect(document.querySelector('.missed3 .fr')).toHaveTextContent('que nous fassions')
  })

  it('records each timed reread and limits a session to three repetitions', async () => {
    const { save, user } = open('reread')
    expect(api.frenchSpeech).not.toHaveBeenCalled()
    for (const seconds of [40, 30, 25]) {
      await user.keyboard('{Enter}')
      await act(() => vi.advanceTimersByTime(seconds * 1000))
      await user.keyboard('{Enter}')
    }
    expect(save.mock.calls.map(([r]) => r.kind === 'reread' && [r.rep, r.seconds])).toEqual([[1, 40], [2, 30], [3, 25]])
    expect(screen.queryByRole('button', { name: '开始计时' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '完成朗读，看小结' })).toHaveFocus()
    expect(screen.getByText('第 2 遍：30.0 秒 · 每分钟 142 词')).toBeInTheDocument()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('heading', { name: '流利度小结' })).toBeInTheDocument()
  })

  it('submits a several-word answer with Enter, but not an Enter that confirms an input-method composition', async () => {
    const { save, user } = open('conjugation')
    const field = screen.getByRole('textbox', { name: '写出主语＋变位' })
    await user.type(field, 'je suis allé')
    // An Enter while an input method is composing confirms the composition: its default (the
    // form's implicit submit) is cancelled, so the browser does not submit.
    expect(fireEvent.keyDown(field, { key: 'Enter', isComposing: true })).toBe(false)
    expect(save).not.toHaveBeenCalled()
    expect(field).toBeEnabled()
    // A plain Enter after the words is not cancelled and submits the whole answer.
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(true)
    await user.keyboard('{Enter}')
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ kind: 'conjugation', answer: 'je suis allé' }))
    expect(screen.getByRole('region', { name: '变位速答' })).toContainElement(document.querySelector('.feedback3'))
  })

  it('inserts accents at the caret without replacing the rest of the answer', () => {
    open('conjugation')
    const field = screen.getByRole<HTMLInputElement>('textbox')
    fireEvent.change(field, { target: { value: 'je suis all' } })
    field.setSelectionRange(11, 11)
    fireEvent.click(screen.getByRole('button', { name: 'é' }))
    expect(field).toHaveValue('je suis allé')
  })

  it('asks each latest missed cell once before returning to weighted questions, within a ten-question round', async () => {
    const missed = [
      { kind: 'conjugation' as const, verb: 'aller', tense: 'présent' as const, person: 'nous' as const, answer: 'erreur', correct: false, ms: 1000, sessionId: 'old', at: '2026-10-19T10:00:00Z' },
      { kind: 'conjugation' as const, verb: 'être', tense: 'présent' as const, person: 'je' as const, answer: 'erreur', correct: false, ms: 1000, sessionId: 'old', at: '2026-10-19T11:00:00Z' },
    ]
    const pick = vi.spyOn(fluency, 'pickCell')
    const { user, save } = open('conjugation&focus=missed', undefined, false, { fluency: missed })
    expect(screen.getByTestId('step')).toHaveTextContent('变位速答 · 0 / 10 题')
    expect(pick).not.toHaveBeenCalled()
    for (const answer of ['je suis', 'nous allons']) {
      await user.type(screen.getByRole('textbox'), answer)
      await user.keyboard('{Enter}')
      await act(() => vi.advanceTimersByTime(300))
    }
    expect(save.mock.calls.map(([r]) => r.kind === 'conjugation' && r.verb)).toEqual(['être', 'aller'])
    expect(pick).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: '结束' }))
    expect(screen.getByText('刚才答错的 2 题都练对了，已从「我的」里移出。')).toBeInTheDocument()
    expect(screen.queryByText('答错的会更常出现。')).not.toBeInTheDocument()
  })
  it('does not claim mistakes were cleared until the corrected answers have been saved', async () => {
    const missed = { kind: 'conjugation' as const, verb: 'aller', tense: 'présent' as const, person: 'nous' as const, answer: 'erreur', correct: false, ms: 1000, sessionId: 'old', at: '2026-10-19T10:00:00Z' }
    const save = vi.fn<(record: FluencyInput) => Promise<void>>().mockRejectedValueOnce(new Error('磁盘不可写')).mockResolvedValue(undefined)
    const { user } = open('conjugation&focus=missed', save, false, { fluency: [missed] })
    await user.type(screen.getByRole('textbox'), 'nous allons')
    await user.keyboard('{Enter}')
    await act(() => vi.advanceTimersByTime(300))
    await user.click(screen.getByRole('button', { name: '结束' }))
    expect(screen.queryByText(/已从「我的」里移出/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '重试保存' }))
    expect(screen.getByText('刚才答错的 1 题都练对了，已从「我的」里移出。')).toBeInTheDocument()
  })
  it('does not claim unattempted target cells were corrected', async () => {
    const missed = { kind: 'conjugation' as const, verb: 'aller', tense: 'présent' as const, person: 'nous' as const, answer: 'erreur', correct: false, ms: 1000, sessionId: 'old', at: '2026-10-19T10:00:00Z' }
    const { user } = open('conjugation&focus=missed', undefined, false, { fluency: [missed] })
    await user.click(screen.getByRole('button', { name: '结束' }))
    expect(screen.queryByText(/已从「我的」里移出/)).not.toBeInTheDocument()
  })
})

describe('address follows the mode', () => {
  const ref = { kind: 'textbook' as const, id: 'latelier-a1', unit: '0', label: 'Livre inventé A1' }
  const session = { type: 'session-started' as const, sessionId: 's', at: '2026-10-29T10:00:00Z', day: '2026-10-29', mode: 'core' as const, level: 'A1' as const, sourceRef: ref,
    tasks: [{ line: 'fluency' as const, kind: 'conjugation' as const, activityId: 's:fluency', sourceRef: ref, pages: [], media: [], reviewIds: [], itemIds: [], count: 10, tenses: ['présent' as Tense], chunkIds: ['authored-chunk'] }] }
  it('switches mode=conjugation to mode=chunks when the round continues into chunk recall, keeping the activity', () => {
    open('conjugation&activity=s%3Afluency&book=latelier-a1&unit=0', undefined, false, { mainline: [session],
      fluency: [{ kind: 'round-complete', count: 10, at: '2026-10-29T10:05:00Z', sessionId: 's:fluency', activityId: 's:fluency', sourceRef: ref }] })
    const search = new URLSearchParams(screen.getByTestId('where').textContent)
    expect(search.get('mode')).toBe('chunks')
    expect(search.get('activity')).toBe('s:fluency')
    expect(screen.getByRole('heading', { name: '语块回想' })).toBeInTheDocument()
  })
})
describe('library URL practice', () => {
  it('keeps both requested filters after answering and saves an imperative without a subject', async () => {
    const { save, user } = open('conjugation&verb=porter&tense=impératif%20présent')
    const field = screen.getByRole('textbox', { name: '写出命令式（不写主语）' })
    expect(document.querySelector('.fluency3-question')).toHaveTextContent('porter · 命令式')
    const person = document.querySelector('.fluency3-question')!.textContent.split(' · ')[0] as Person
    await user.type(field, conjugate('porter', 'impératif présent', person)[0])
    await user.keyboard('{Enter}')
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ verb: 'porter', tense: 'impératif présent', correct: true }))
    await act(() => vi.advanceTimersByTime(301))
    expect(document.querySelector('.fluency3-question')).toHaveTextContent('porter · 命令式')
  })
  it.each(['conjugation&verb=inconnu', 'conjugation&tense=unknown', 'conjugation&verb=pouvoir&tense=impératif%20présent'])('shows a usable fallback for %s', (mode) => {
    open(mode)
    expect(screen.getByRole('heading', { name: '暂时不能练这一组变位' })).toBeVisible()
    expect(screen.getByRole('link', { name: '打开动词表' })).toHaveAttribute('href', '/verbs')
  })
})

describe('recording analysis comes on the summary page', () => {
  const analysis = (wordsPerMinute: number): AudioAnalysis => ({
    transcript: 'Le chat invente une chanson.', wordsPerMinute, pauses: { count: 1, longestSeconds: 0.8, fillers: [] },
    pronunciation: [], referenceDiffs: [], suggestionsZh: ['句尾放慢一点。'], model: 'gemini-test', analyzedAt: '2026-12-13T09:00:00.000Z',
  })
  const ready: api.AudioAnalysisStatus = { configured: true, provider: 'gemini', model: 'gemini-test', maxSeconds: 420, maxBytes: 1024 * 1024, message: '已找到 Gemini 密钥。' }
  const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
  beforeEach(() => {
    vi.mocked(startSpeechRecorder).mockReset().mockImplementation(() => Promise.resolve({
      stop: vi.fn().mockResolvedValue({ wav: new Blob(['w']), playback: new Blob(['p'], { type: 'audio/wav' }), durationMs: 2000, metrics: { durationMs: 2000, voicedMs: 1500, pauseCount: 0, pauseRatio: 0 } }),
      cancel: vi.fn(), level: () => 0,
    }))
    vi.spyOn(api.audioAnalysisApi, 'status').mockResolvedValue(ready)
  })
  const record = async () => {
    fireEvent.click(screen.getByRole('button', { name: '录音跟读' })); await flush()
    fireEvent.click(screen.getByRole('button', { name: '停止录音' })); await flush()
  }

  it('shadow: no analysis while practising; 分析全部录音 goes through every recorded sentence, and a failed one is retried alone', async () => {
    const analyze = vi.spyOn(api.audioAnalysisApi, 'analyze')
      .mockResolvedValueOnce(analysis(101))
      .mockRejectedValueOnce(new api.ApiError('无法连接 Google Gemini，请检查网络后重试。', 502, 'network_error'))
      .mockResolvedValueOnce(analysis(103))
    const { save } = open('shadow')
    await flush()
    const sentences = fluency.TEXTS[0].sentences
    await record()
    expect(screen.getByRole('button', { name: '重录本句' })).toBeInTheDocument()
    expect(screen.getByLabelText('回放第 1 句跟读')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /分析/u })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '下一句' })); await flush()
    fireEvent.click(screen.getByRole('button', { name: '下一句' })); await flush()
    await record()
    while (screen.queryByRole('button', { name: '下一句' })) { fireEvent.click(screen.getByRole('button', { name: '下一句' })); await flush() }
    fireEvent.click(screen.getByRole('button', { name: '完成跟读' })); await flush()

    expect(screen.getByRole('heading', { name: '流利度小结' })).toBeInTheDocument()
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ kind: 'shadow' }))
    expect(save.mock.calls.at(-1)![0]).not.toHaveProperty('audioAnalyses')
    const rows = within(document.querySelector('.fluency3-review')!).getAllByRole('listitem')
    expect(rows).toHaveLength(sentences.length)
    expect(rows[1]).toHaveTextContent(sentences[1])
    expect(rows[1].querySelector('audio')).toBeNull()
    expect(within(rows[0]).getByLabelText('回放第 1 句跟读')).toBeInTheDocument()
    expect(analyze).not.toHaveBeenCalled()
    expect(screen.getByText('点后录音会发给 Google。')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '分析全部录音' }))
    await flush(); await flush()
    expect(analyze).toHaveBeenCalledTimes(2)
    expect(analyze.mock.calls.map(([input]) => [input.mode, input.referenceText])).toEqual([['shadow', sentences[0]], ['shadow', sentences[2]]])
    // The list says what each analysis came to; the panel beside it holds the chosen sentence's own — the failed one first.
    const panel = screen.getByRole('region', { name: '录音分析' })
    expect(rows[0]).toHaveTextContent('没有明显问题')
    expect(rows[2]).toHaveTextContent('分析失败')
    expect(within(panel).getByRole('region', { name: '第 3 句的分析' })).toBeInTheDocument()
    expect(within(panel).getByRole('alert')).toHaveTextContent('无法连接 Google Gemini')
    expect(screen.getByRole('button', { name: '分析全部录音' })).toBeEnabled()
    fireEvent.click(within(rows[0]).getByRole('button', { name: sentences[0] }))
    expect(within(panel).getByText('101 词/分钟')).toBeInTheDocument()
    expect(within(panel).queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.click(within(rows[2]).getByRole('button', { name: sentences[2] }))

    fireEvent.click(within(panel).getByRole('button', { name: '重试分析（第 3 句）' }))
    await flush()
    expect(analyze).toHaveBeenCalledTimes(3)
    expect(analyze.mock.calls[2][0].referenceText).toBe(sentences[2])
    expect(within(panel).getByText('103 词/分钟')).toBeInTheDocument()
    expect(rows[2]).toHaveTextContent('没有明显问题')
    fireEvent.click(within(rows[0]).getByRole('button', { name: sentences[0] }))
    expect(within(panel).getByText('101 词/分钟')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '分析全部录音' })).not.toBeInTheDocument()
    // Each sentence's analysis is attached to the saved 跟读 record, by sentence.
    expect(shadowAttach.mock.calls.map(([, index]) => index)).toEqual([0, 2])
  })

  it('reread: no analysis under each pass; the summary analyses every recorded pass and attaches it to that repetition', async () => {
    const analyze = vi.spyOn(api.audioAnalysisApi, 'analyze').mockResolvedValueOnce(analysis(120)).mockResolvedValueOnce(analysis(130))
    const attach = vi.fn<(sessionId: string, rep: number, value: AudioAnalysis) => Promise<void>>().mockResolvedValue(undefined)
    open('reread', undefined, false, {}, attach)
    fireEvent.click(screen.getByRole('checkbox', { name: '录音，方便回放和分析' }))
    for (let i = 0; i < 2; i++) {
      fireEvent.click(screen.getByRole('button', { name: '开始计时' })); await flush()
      fireEvent.click(screen.getByRole('button', { name: '读完了' })); await flush()
    }
    expect(screen.getByLabelText('回放第 2 遍朗读')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /分析/u })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '完成朗读，看小结' })); await flush()

    expect(analyze).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '分析全部录音' }))
    await flush(); await flush()
    expect(analyze.mock.calls.map(([input]) => input.mode)).toEqual(['reread', 'reread'])
    // Each pass's row carries its pace; the panel shows the chosen pass in full.
    const rows = within(document.querySelector('.fluency3-review')!).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('120 词/分钟')
    expect(rows[1]).toHaveTextContent('130 词/分钟')
    const panel = screen.getByRole('region', { name: '录音分析' })
    expect(within(panel).getByText('120 词/分钟')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '看第 2 遍的分析' }))
    expect(within(panel).getByText('130 词/分钟')).toBeInTheDocument()
    expect(attach.mock.calls.map(([, rep, value]) => [rep, value.wordsPerMinute])).toEqual([[1, 120], [2, 130]])
  })
})
