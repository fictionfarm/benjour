import { useContext } from 'react'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { examsApi } from '../api'
import { MockExamPage } from './MockExam'
import type { Exam, MockState } from './types'
import { qa16Exam, qa16Mock } from '../../../tests/fixtures/qa16-exam'
import { parentFor } from '../shell/navigation'
import { StepProvider } from '../shell/StepProvider'
import { StepContext } from '../shell/stepContext'

/** The step is in the toolbar (useLearningStep), not on the page; this stands in for it. */
function StepText() { const { step } = useContext(StepContext); return step ? <p data-testid="step">{step.title} · {step.progress}</p> : null }
const { player } = vi.hoisted(() => ({ player: { pause: vi.fn(), load: vi.fn(), release: vi.fn(), suspend: vi.fn() } }))
vi.mock('../shell/playerContext', () => ({ usePlayer: () => ({ player }) }))
afterEach(() => { cleanup(); vi.restoreAllMocks() })
const id = 'delf-a1-local-fixture'
const exam = {
  id, title: '自编模拟考', level: 'A1', sourceRef: { kind: 'exam', id },
  mock: { eligible: true, reasons: [], durations: { co: 20, ce: 30, pe: 30, po: { preparation: 10, exam: 7 } } },
  sections: Object.fromEntries(['co', 'ce', 'pe', 'po'].map((code) => [code, { code, pages: [], rubricPages: [], audio: [], exercises: [{ number: '1', total: 25 }], items: [{ itemId: `${code}-one`, exercise: '1', number: '1', type: 'open', points: 25, auto: false, options: [] }] }])),
} as unknown as Exam
function writingState(): MockState {
  return { mockId: 'mock-fixture', sourceRef: exam.sourceRef, level: 'A1', at: '2026-10-30T00:00:00Z', serverNow: '2026-10-30T00:00:00Z', durations: exam.mock!.durations!,
    current: { activityId: 'mock-fixture-pe', sessionId: 'mock-fixture', section: 'pe', at: '2026-10-30T00:00:00Z', sourceRef: exam.sourceRef, timed: true, phase: 'exam', remainingSeconds: 1800, elapsedSeconds: 0, paused: false, answers: {}, recordings: [] },
    nextSection: null, submittedSections: ['co', 'ce'], allSubmitted: false, complete: false, sections: {}, scores: { co: null, ce: null, pe: null, po: null }, total: 0, passed: null, deficit: null, belowMinimum: [], pause: { count: 0, seconds: 0 }, elapsedSeconds: 0, completedAt: null }
}
const view = () => render(<MemoryRouter initialEntries={[`/exams/${id}/mock?mock=mock-fixture`]}><Routes><Route path="/exams/:id/mock" element={<MockExamPage />} /></Routes></MemoryRouter>)
it('写作输入保存稳定题号草稿，暂停盖住题目，重新进入恢复草稿', async () => {
  let state = writingState()
  vi.spyOn(examsApi, 'exam').mockResolvedValue(exam)
  vi.spyOn(examsApi, 'mock').mockImplementation(() => Promise.resolve(state))
  const action = vi.spyOn(examsApi, 'mockAction').mockImplementation((_id, name, _activity, answers) => {
    if (name === 'draft') state = { ...state, current: { ...state.current!, answers: answers! } }
    if (name === 'pause' || name === 'resume') state = { ...state, current: { ...state.current!, paused: name === 'pause' }, pause: { count: 1, seconds: 0 } }
    return Promise.resolve(state)
  })
  const user = userEvent.setup(), first = view()
  const field = await screen.findByRole('textbox', { name: '写作 · 练习 1' })
  await user.type(field, 'Un souvenir inventé.')
  await waitFor(() => expect(action).toHaveBeenCalledWith('mock-fixture', 'draft', 'mock-fixture-pe', { 'pe-one': 'Un souvenir inventé.' }))
  await user.click(screen.getByRole('button', { name: '暂停' }))
  expect(await screen.findByRole('heading', { name: '已暂停' })).toBeVisible()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '继续模拟考' }))
  expect(await screen.findByRole('textbox', { name: '写作 · 练习 1' })).toHaveValue('Un souvenir inventé.')
  first.unmount()
  await act(async () => { await Promise.resolve() })
  view()
  expect(await screen.findByRole('textbox', { name: '写作 · 练习 1' })).toHaveValue('Un souvenir inventé.')
})
it('顶栏报模拟考的分项和剩余时间，暂停时报已暂停，页内不再放返回', async () => {
  let state = writingState()
  vi.spyOn(examsApi, 'exam').mockResolvedValue(exam)
  vi.spyOn(examsApi, 'mock').mockImplementation(() => Promise.resolve(state))
  vi.spyOn(examsApi, 'mockAction').mockImplementation((_id, name) => {
    if (name === 'pause' || name === 'resume') state = { ...state, current: { ...state.current!, paused: name === 'pause' }, pause: { count: 1, seconds: 0 } }
    return Promise.resolve(state)
  })
  render(<MemoryRouter initialEntries={[`/exams/${id}/mock?mock=mock-fixture`]}><StepProvider><StepText /><Routes><Route path="/exams/:id/mock" element={<MockExamPage />} /></Routes></StepProvider></MemoryRouter>)
  await screen.findByRole('textbox', { name: '写作 · 练习 1' })
  expect(await screen.findByTestId('step')).toHaveTextContent('模拟考 · 写作 · 剩余 30:00')
  expect(screen.queryByRole('link', { name: '返回考试样题' })).not.toBeInTheDocument()
  expect(parentFor(`/exams/${id}/mock`, '?mock=mock-fixture')).toEqual({ to: `/exams?exam=${id}`, label: '考试与参考' })
  await userEvent.setup().click(screen.getByRole('button', { name: '暂停' }))
  await screen.findByRole('heading', { name: '已暂停' })
  await waitFor(() => expect(screen.getByTestId('step')).toHaveTextContent('模拟考 · 写作 · 已暂停'))
})
it('说明页使用服务端资格和时长，没有资格时没有开始按钮', async () => {
  vi.spyOn(examsApi, 'exam').mockResolvedValue({ ...exam, mock: { ...exam.mock!, eligible: false, reasons: ['听力缺少音频。'] } })
  render(<MemoryRouter initialEntries={[`/exams/${id}/mock`]}><Routes><Route path="/exams/:id/mock" element={<MockExamPage />} /></Routes></MemoryRouter>)
  expect(await screen.findByText('听力缺少音频。')).toBeVisible()
  expect(screen.queryByRole('button', { name: '开始模拟考' })).not.toBeInTheDocument()
})
it.each(['none', '2'])('模拟考结果说明干扰项 %s，不显示零分比或原占位串', async (response) => {
  vi.spyOn(examsApi, 'exam').mockResolvedValue(qa16Exam)
  vi.spyOn(examsApi, 'mock').mockResolvedValue(qa16Mock(response))
  const { container } = render(<MemoryRouter initialEntries={[`/exams/${qa16Exam.id}/mock?mock=qa16-authored`]}><Routes><Route path="/exams/:id/mock" element={<MockExamPage />} /></Routes></MemoryRouter>)
  expect(await screen.findByText('这一项不对应任何情境 · 不计分')).toBeVisible()
  expect(screen.getByText(response === 'none' ? '判断正确' : '你选了情境 2，这一项不对应任何情境')).toBeVisible()
  expect(screen.getByText('官方答案：不对应任何情境')).toBeVisible()
  expect(container).not.toHaveTextContent(/0\s*\/\s*0|xxx/u)
})
it('模拟考口语准备段有抽题，用的是这一项的活动编号', async () => {
  const state = writingState()
  const oral = { ...state, submittedSections: ['co', 'ce', 'pe'] as MockState['submittedSections'], current: { ...state.current!, activityId: 'mock-fixture-po', section: 'po' as const, phase: 'preparation' as const } }
  vi.spyOn(examsApi, 'exam').mockResolvedValue(exam)
  vi.spyOn(examsApi, 'mock').mockResolvedValue(oral)
  vi.spyOn(examsApi, 'mockAction').mockResolvedValue(oral)
  const { oralDrawApi } = await import('./oralDrawApi')
  const read = vi.spyOn(oralDrawApi, 'state').mockResolvedValue({ available: false, drawn: null })
  view()
  expect(await screen.findByText('这套没有考官材料，按考生册的题目准备。')).toBeVisible()
  expect(read).toHaveBeenCalledWith('mock-fixture-po', expect.anything())
})
it('缺口语页的样题：说明页只列三项和原因，进行中按三项计进度，结果按 75 分计、不判通过', async () => {
  const three = { ...exam, mock: { ...exam.mock!, sections: ['co', 'ce', 'pe'], missing: [{ code: 'po', reasons: ['口语考生册页码未定位。'] }] } } as Exam
  vi.spyOn(examsApi, 'exam').mockResolvedValue(three)
  const intro = render(<MemoryRouter initialEntries={[`/exams/${id}/mock`]}><Routes><Route path="/exams/:id/mock" element={<MockExamPage />} /></Routes></MemoryRouter>)
  expect(await screen.findByRole('button', { name: '开始模拟考' })).toBeVisible()
  expect(screen.getAllByRole('listitem').map((item) => item.textContent).filter((text) => /分钟/u.test(text ?? ''))).toEqual(['听力20 分钟', '阅读30 分钟', '写作30 分钟'])
  expect(screen.getByText(/模拟考只考听力、阅读、写作：卷子里没有口语页。不满四项不判通过。各项交完后看答案和评分，满分 75。/u)).toBeVisible()
  intro.unmount()
  const running = { ...writingState(), sectionCodes: ['co', 'ce', 'pe'], outOf: 75 } as MockState
  const mock = vi.spyOn(examsApi, 'mock').mockResolvedValue(running)
  vi.spyOn(examsApi, 'mockAction').mockResolvedValue(running)
  const middle = view()
  expect(await screen.findByText('2 / 3 已交')).toBeVisible()
  middle.unmount()
  const item = { itemId: 'co-one', exercise: '1', number: '1', type: 'open' as const, points: 25, auto: false, options: [], response: 'Texte.', answer: null, reference: '', correct: null, awarded: 20 }
  const done = (code: 'co' | 'ce' | 'pe') => ({ started: { at: '', activityId: `mock-fixture-${code}`, sessionId: 'mock-fixture', sourceRef: exam.sourceRef, section: code, timed: true, mockId: 'mock-fixture' }, submitted: true as const,
    items: [{ ...item, itemId: `${code}-one` }], automatic: 0, manual: 20, score: 20, total: 25, complete: true, transcriptPages: [], answerPages: [], elapsedSeconds: 60, submittedAt: '' })
  mock.mockResolvedValue({ ...running, current: null, submittedSections: ['co', 'ce', 'pe'], allSubmitted: true, complete: true, total: 60, passed: null,
    sections: { co: done('co'), ce: done('ce'), pe: done('pe') }, scores: { co: 20, ce: 20, pe: 20, po: null } })
  view()
  expect(await screen.findByRole('heading', { name: '模拟考结果 · 已完成' })).toBeVisible()
  expect(screen.getByText('总分 60/75')).toBeVisible()
  expect(screen.getByText('这次只考了听力、阅读、写作，不满四项不判通过。')).toBeVisible()
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['听力 20/25', '阅读 20/25', '写作 20/25'])
})
