import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { examsApi } from '../api'
import { ProductionReview } from './ProductionReview'
import { RecordsContext, type RecordsState } from '../learn/recordsContext'
import type { ExamResult, ExamSection, OralAudioAnalysis, OralScore, WritingEstimate } from './types'

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const section = { hasPromptText: true, hasRubricText: true, rubricSource: 'delf-a1-grilles-invented' } as ExamSection
const result = (oral = false) => ({ started: { activityId: oral ? 'oral-invented' : 'writing-invented', section: oral ? 'po' : 'pe' }, submitted: true, recordings: oral ? ['fixture.wav'] : [],
  items: [{ itemId: 'prod-one', exercise: '1', points: 25, awarded: null, response: 'Bonjour inventé.' }], score: 0, complete: false,
} as Extract<ExamResult, { submitted: true }>)
const estimate: WritingEstimate = { estimateId: 'estimate-invented', provider: 'deepseek', model: 'fixture', reasoningEffort: 'low', cached: false, attempts: 1, rewritten: false, at: '', exercises: [{ itemId: 'prod-one', exercise: '1', maxPoints: 25,
  criteria: [{ nameFr: 'Clarté inventée', nameZh: '清晰度', maxPoints: 10, points: 4, reasonZh: '开场清楚。' }, { nameFr: 'Détails inventés', nameZh: '细节', maxPoints: 15, points: 5, reasonZh: '可以补细节。' }], adviceZh: '增加具体例子。' }] }
it('只点击时估分，改项后明确确认，换来源不会自动记分', async () => {
  const request = vi.spyOn(examsApi, 'writingEstimate').mockResolvedValue(estimate), onGrade = vi.fn(async () => {})
  const user = userEvent.setup()
  render(<ProductionReview result={result()} section={section} onGrade={onGrade} />)
  expect(request).not.toHaveBeenCalled(); expect(screen.getByText('发送题目、评分表和你的作文 · 首次用 DeepSeek')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'AI 估分' }))
  expect(await screen.findByText('AI 估分 · 仅供参考')).toBeVisible(); expect(onGrade).not.toHaveBeenCalled()
  await user.selectOptions(screen.getByRole('combobox', { name: '练习 1 清晰度 确认分数' }), '3.5')
  await user.click(screen.getByRole('button', { name: '确认这一练习' }))
  expect(onGrade).toHaveBeenCalledWith('prod-one', 8.5, { estimateId: 'estimate-invented', criterionPoints: [3.5, 5] })
  expect(request).toHaveBeenLastCalledWith('writing-invented', false)
  expect(screen.getByRole('button', { name: '请 DeepSeek 再估一次' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: '请 DeepSeek 再估一次' }))
  expect(request).toHaveBeenLastCalledWith('writing-invented', true); expect(onGrade).toHaveBeenCalledTimes(1)
  expect(screen.getByText('发送题目、评分表和你的作文 · 首次用 DeepSeek')).toBeVisible()
})
const withService = (generationService: 'codex' | 'deepseek' | 'claude', node: ReactNode) =>
  <RecordsContext.Provider value={{ records: { settings: { generationService } } } as RecordsState}>{node}</RecordsContext.Provider>
it('再估一次跟随设置里的服务：DeepSeek 起草模型的结果按实际来源显示；首次仍是 DeepSeek', async () => {
  let finish!: (value: WritingEstimate) => void
  const request = vi.spyOn(examsApi, 'writingEstimate').mockImplementation(() => new Promise((resolve) => { finish = resolve }))
  const user = userEvent.setup()
  render(withService('deepseek', <ProductionReview result={result()} section={section} onGrade={vi.fn(async () => {})} />))
  expect(screen.queryByRole('button', { name: /Codex/ })).not.toBeInTheDocument()
  // Nothing estimated yet: the button asks for a first estimate, not « again ».
  expect(screen.queryByRole('button', { name: /再估一次/ })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '请 DeepSeek 估分' }))
  expect(await screen.findByText('DeepSeek 正在估分…')).toBeVisible()
  expect(request).toHaveBeenLastCalledWith('writing-invented', true)
  act(() => { finish({ ...estimate, model: 'deepseek-v4-pro' }) })
  expect(await screen.findByText('DeepSeek · deepseek-v4-pro')).toBeVisible()
})
it('选 Claude 时按钮可点，点后显示缺少密钥的提示；口语按钮同样跟随', async () => {
  const request = vi.spyOn(examsApi, 'oralFeedback').mockRejectedValue(new Error('还没有 Claude 密钥，请在「设置 › AI 服务」粘贴密钥后再试。'))
  vi.spyOn(examsApi, 'oralTranscript').mockResolvedValue({ text: 'Un objet.', model: null, edited: false, at: '1' })
  const user = userEvent.setup()
  render(withService('claude', <ProductionReview result={result(true)} section={section} onGrade={vi.fn(async () => {})} />))
  await user.type(screen.getByRole('textbox', { name: /转写稿/ }), 'Un objet.')
  await user.click(screen.getByRole('button', { name: '请 Claude 给建议' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('还没有 Claude 密钥')
  expect(request).toHaveBeenCalledWith('oral-invented', true)
})
it('以前选了 Codex：不给再估 / 再给建议的按钮，提示去设置重选，不发请求、不换服务', () => {
  const estimateCall = vi.spyOn(examsApi, 'writingEstimate'), feedbackCall = vi.spyOn(examsApi, 'oralFeedback')
  for (const oral of [false, true]) {
    render(withService('codex', <ProductionReview result={result(oral)} section={section} onGrade={vi.fn(async () => {})} />))
    expect(screen.queryByRole('button', { name: /Codex|DeepSeek 再|Claude/u })).not.toBeInTheDocument()
    expect(screen.getByText(/以前选的 Codex 不再提供/u)).toHaveTextContent(`里重选一个服务后，可以再${oral ? '给建议' : '估一次'}。`)
    expect(screen.getByRole('link', { name: '设置 › AI 服务' })).toHaveAttribute('href', '#/settings')
    // The first request is DeepSeek flash, as before.
    expect(screen.getByRole('button', { name: oral ? '获取结构建议' : 'AI 估分' })).toBeEnabled()
    cleanup()
  }
  expect(estimateCall).not.toHaveBeenCalled(); expect(feedbackCall).not.toHaveBeenCalled()
})
it('缺文字隐藏按钮；模型失败可重试或手动自评', async () => {
  const onGrade = vi.fn(async () => {}), user = userEvent.setup()
  const view = render(<ProductionReview result={result()} section={{ ...section, hasRubricText: false }} onGrade={onGrade} />)
  expect(screen.queryByRole('button', { name: 'AI 估分' })).not.toBeInTheDocument()
  expect(screen.getByText(/缺少评分表文字/)).toBeVisible()
  view.rerender(<ProductionReview result={result()} section={section} onGrade={onGrade} />)
  const request = vi.spyOn(examsApi, 'writingEstimate').mockRejectedValueOnce(new Error('AI 估分格式不对，可以重试或手动自评')).mockResolvedValue(estimate)
  await user.click(screen.getByRole('button', { name: 'AI 估分' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('AI 估分格式不对')
  await user.selectOptions(screen.getByRole('combobox', { name: '练习 1 手动自评分' }), '6')
  expect(onGrade).toHaveBeenCalledWith('prod-one', 6, undefined)
  await user.click(screen.getByRole('button', { name: 'AI 估分' }))
  expect(request).toHaveBeenCalledTimes(2); expect(await screen.findByText('AI 估分 · 仅供参考')).toBeVisible()
})
it('口语改稿先保存再发建议；本机转写没有触发模型或计分', async () => {
  vi.spyOn(examsApi, 'oralTranscribe').mockResolvedValue({ text: 'Un objet.', model: 'whisper-fixture', edited: false, at: '1' })
  const save = vi.spyOn(examsApi, 'oralTranscript').mockResolvedValue({ text: 'Un objet corrigé.', model: 'whisper-fixture', edited: true, at: '2' })
  const request = vi.spyOn(examsApi, 'oralFeedback').mockResolvedValue({ provider: 'deepseek', model: 'fixture', reasoningEffort: 'low', cached: false, attempts: 1, rewritten: false, at: '3', transcriptText: 'Un objet corrigé.',
    feedback: { coverage: { coveredZh: ['有开场'], missingZh: ['缺少展开'] }, structureZh: '增加展开。', improvements: [1, 2, 3].map((i) => ({ adviceZh: `改进 ${i}`, exampleFr: `Idée ${i}` })) } })
  const onGrade = vi.fn(async () => {}), user = userEvent.setup()
  render(<ProductionReview result={result(true)} section={section} onGrade={onGrade} />)
  await user.click(screen.getByRole('button', { name: '转写录音' }))
  const field = screen.getByRole('textbox', { name: /转写稿/ })
  await waitFor(() => expect(field).toHaveValue('Un objet.'))
  expect(request).not.toHaveBeenCalled(); expect(onGrade).not.toHaveBeenCalled()
  await user.clear(field); await user.type(field, 'Un objet corrigé.')
  await user.click(screen.getByRole('button', { name: '获取结构建议' }))
  expect(await screen.findByText('AI 结构建议 · 仅供参考')).toBeVisible()
  expect(save).toHaveBeenCalledWith('oral-invented', 'Un objet corrigé.')
  expect(save.mock.invocationCallOrder[0]).toBeLessThan(request.mock.invocationCallOrder[0])
  expect(onGrade).not.toHaveBeenCalled()
  expect(within(screen.getByRole('region', { name: '口语结构建议' })).queryByRole('combobox')).not.toBeInTheDocument()
})

const liveResult = (extra: Partial<Extract<ExamResult, { submitted: true }>> = {}) => ({ ...result(true), transcription: { text: 'Examinateur : Bonjour.\nCandidat : Bonjour inventé.', model: 'gemini-4-live', source: 'live', edited: false, at: '1' }, ...extra } as Extract<ExamResult, { submitted: true }>)
const whole: OralAudioAnalysis = { audioSeconds: 540, segments: 2, analysis: { transcript: 'Bonjour inventé.', wordsPerMinute: 96, pauses: { count: 4, longestSeconds: 2.1, fillers: ['euh'] }, pronunciation: [{ word: 'inventé', heard: 'invente', expected: 'ɛ̃.vɑ̃.te', noteZh: '词尾 é 发完整。' }], referenceDiffs: null, suggestionsZh: ['句子之间少停。'], model: 'gemini-fixture', analyzedAt: '2' } }
const mark: OralScore = { scoreId: 'score-invented', provider: 'gemini', model: 'gemini-fixture', at: '3', heard: 1, summaryZh: '能回答问题，例子不够。',
  structure: { position: true, positionFr: 'Bonjour inventé', arguments: [{ summaryZh: '打了招呼', evidenceFr: 'Bonjour inventé', hasExample: false }], conclusion: false, connecteurs: [], adviceZh: '加一个结尾。' },
  speech: whole.analysis, rubric: { kind: 'paper', examId: 'delf-invented' }, exercises: [{ itemId: 'prod-one', exercise: '1', maxPoints: 25, adviceZh: '多举一个例子。',
  criteria: [{ nameFr: 'Entretien inventé', nameZh: '面谈', maxPoints: 10, points: 6, reasonZh: '回答了问题：「Bonjour inventé」。' }, { nameFr: 'Lexique inventé', nameZh: '词汇', maxPoints: 15, points: 8.5, reasonZh: '词汇够用。' }] }] }
it('和实时考官对话的口语：交卷后只发一次请求，评分、结构、发音在同一个面板里，点引用跳到对话里那一句', async () => {
  const scoring = vi.spyOn(examsApi, 'oralScore').mockResolvedValue(mark)
  const feedback = vi.spyOn(examsApi, 'oralFeedback'), onGrade = vi.fn(async () => {}), refreshed = vi.fn(async () => {})
  render(<ProductionReview result={liveResult()} section={section} onGrade={onGrade} onReviewSaved={refreshed} />)
  const scored = screen.getByRole('region', { name: '考官评分' })
  expect(within(scored).getByRole('status')).toHaveTextContent('考官正在听录音并评分…')
  const panel = await within(scored).findByRole('group', { name: '考官评分结果' })
  expect(scoring).toHaveBeenCalledExactlyOnceWith('oral-invented', false); expect(refreshed).toHaveBeenCalledOnce()
  expect(panel.querySelector('.live9-total')).toHaveTextContent('14.5 / 25'); expect(within(panel).getByText('能回答问题，例子不够。')).toBeVisible()
  expect(within(panel).getByRole('region', { name: '评分项' })).toHaveTextContent('面谈Entretien inventé6 / 10')
  expect(within(panel).getByRole('region', { name: '结构' })).toHaveTextContent('最该补加一个结尾。')
  expect(within(panel).getByRole('region', { name: '发音与流利度' })).toHaveTextContent('96 词/分')
  expect(screen.getByText(/按这套题的口语评分表评分.*你这一侧的录音（评分后即从 Google 删除）/u)).toBeVisible()
  // The conversation is shown as it was held; a quotation in a reason marks where it was said.
  const log = screen.getByRole('log', { name: '考官对话' })
  expect(within(log).getByText('Bonjour inventé.')).toHaveAttribute('data-role', 'candidate')
  await userEvent.click(within(within(panel).getByRole('region', { name: '评分项' })).getByRole('button', { name: 'Bonjour inventé' }))
  expect(log.querySelector('[data-marked] mark')).toHaveTextContent('Bonjour inventé')
  // No step in between: nothing to rate, nothing sent to another service, nothing confirmed in the learner's name.
  expect(screen.queryByRole('textbox', { name: /转写稿/ })).not.toBeInTheDocument(); expect(screen.queryByRole('button', { name: '获取结构建议' })).not.toBeInTheDocument()
  expect(feedback).not.toHaveBeenCalled(); expect(onGrade).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: '请考官重新评分' }))
  expect(scoring).toHaveBeenLastCalledWith('oral-invented', true)
})
it('考官的分是初始成绩：可以逐项改分并确认，改过的记为自己的', async () => {
  vi.spyOn(examsApi, 'oralScore')
  const onGrade = vi.fn(async () => {})
  const shown = liveResult({ oralScore: mark })
  shown.items = [{ ...shown.items[0], awarded: 14.5, gradedBy: 'examiner' }]
  render(<ProductionReview result={shown} section={section} onGrade={onGrade} />)
  expect(examsApi.oralScore).not.toHaveBeenCalled()
  const item = screen.getByRole('region', { name: '练习 1 自评' })
  expect(within(item).getByRole('heading', { name: '练习 1 · 25 分 · 考官评分 14.5 分' })).toBeVisible()
  // Changing a mark is one click away, not in the way of reading the examiner's.
  await userEvent.click(within(item).getByText('改分'))
  expect(within(item).getByText(/考官 给分 6\/10/u)).toBeVisible()
  await userEvent.selectOptions(within(item).getByRole('combobox', { name: '练习 1 面谈 确认分数' }), '8')
  expect(within(item).getByText('待确认合计：16.5/25')).toBeVisible()
  await userEvent.click(within(item).getByRole('button', { name: '确认这一练习' }))
  expect(onGrade).toHaveBeenCalledExactlyOnceWith('prod-one', 16.5, { estimateId: 'score-invented', criterionPoints: [8, 8.5] })
})
it('评分表没有提取出文字时写明用的是该等级的通用评分项', () => {
  vi.spyOn(examsApi, 'oralScore')
  render(<ProductionReview result={liveResult({ oralScore: { ...mark, rubric: { kind: 'level', level: 'A2' } } })} section={section} onGrade={vi.fn(async () => {})} />)
  expect(screen.getByText(/这套题的口语评分表没有提取出文字：按 DELF\/DALF A2 口语的通用评分项评分.*不是官方评分表/u)).toBeVisible()
})
it('失败时给固定原因和一个「重试」，不改用别的服务；以前分开存的评分没有结构，会重新要一份', async () => {
  const scoring = vi.spyOn(examsApi, 'oralScore').mockRejectedValueOnce(new Error('考官评分的格式不对，没有记分，可以重试。')).mockResolvedValue(mark)
  const transcribe = vi.spyOn(examsApi, 'oralTranscribe'), estimate = vi.spyOn(examsApi, 'writingEstimate'), feedback = vi.spyOn(examsApi, 'oralFeedback')
  const old: OralScore = { ...mark, structure: undefined, speech: undefined, summaryZh: undefined }
  render(<ProductionReview result={liveResult({ oralScore: old, audioAnalysis: whole })} section={section} onGrade={vi.fn(async () => {})} />)
  expect(await screen.findByText('考官评分的格式不对，没有记分，可以重试。')).toBeVisible()
  expect(screen.getAllByRole('button', { name: /重试|重新评分/u })).toHaveLength(1)
  await userEvent.click(screen.getByRole('button', { name: '重试' }))
  expect(await screen.findByRole('region', { name: '结构' })).toBeVisible()
  expect(scoring).toHaveBeenCalledTimes(2)
  expect(transcribe).not.toHaveBeenCalled(); expect(estimate).not.toHaveBeenCalled(); expect(feedback).not.toHaveBeenCalled()
})
it('只录音的口语不自动发送录音，也不自动评分', () => {
  const scoring = vi.spyOn(examsApi, 'oralScore')
  render(<ProductionReview result={result(true)} section={section} onGrade={vi.fn(async () => {})} />)
  expect(screen.queryByRole('region', { name: '考官评分' })).not.toBeInTheDocument()
  expect(scoring).not.toHaveBeenCalled()
  expect(screen.getByRole('textbox', { name: /转写稿/ })).toBeInTheDocument()
})
