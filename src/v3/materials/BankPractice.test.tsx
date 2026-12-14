import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { RecordsContext, type RecordsState } from '../learn/recordsContext'
import { BankPractice } from './BankPractice'
import { MaterialPractice } from './MaterialPractice'
import { bankSetCovers, type BankSet, type BankSetSummary } from './bank'
vi.mock('./questionsStream', () => ({ requestMaterialQuestions: vi.fn(() => new Promise(() => {})) }))

// 自编句子和虚构篇名。
const summary: BankSetSummary = { id: 'b1-lecture', level: 'B1', modality: 'listening', points: 9.5, titleZh: '自编题组',
  material: { kind: 'literature', id: 'fixture-phare', label: 'Le phare（自编）', locator: { unit: 'paragraph', from: 1, to: 3 } },
  counts: { choice: 1, trueFalse: 1, open: 1, dictation: 1 } }
const set: BankSet = { ...summary, audio: { src: '/fixtures/phare.mp3' }, questions: [
  { id: 'q1', type: 'choice', skill: 'comprehension', points: 1, promptFr: 'Pourquoi Maëlle est-elle venue ?', options: ['Pour écrire.', 'Pour pêcher.', 'Pour partir.'] },
  { id: 'q2', type: 'trueFalse', points: 1.5, promptFr: 'Maëlle a terminé son roman.' },
  { id: 'q3', type: 'open', length: 'long', points: 2, promptFr: 'Expliquez pourquoi le maire a accepté.' },
  { id: 'd1', type: 'dictation', points: 5, promptFr: 'Écrivez ce que vous entendez.', audio: { start: 3, end: 9 } },
] }
const replies: Record<string, object> = {
  q1: { record: { questionId: 'q1', grading: { by: 'local', score: 1, correct: true } }, solution: { answer: 0, evidence: ['elle cherchait un travail calme'], explanationZh: '为了写作。' } },
  q2: { record: { questionId: 'q2', grading: { by: 'local', score: 0, correct: false, verdictCorrect: true, quoteMatched: false } }, solution: { answer: false, justifications: ['Le roman n’est toujours pas fini'], explanationZh: '小说没写完。' } },
  q3: { record: { questionId: 'q3', grading: { by: 'model', score: 1, keyPoints: [true, false], feedbackZh: '答到了一半。', languageZh: '', service: 'deepseek' } }, solution: { referenceAnswer: 'Les pêcheurs transportent les touristes.', keyPoints: ['Le coût', 'La promesse des pêcheurs'], evidence: ['il a fini par accepter'], explanationZh: '渔民答应帮忙。' } },
  d1: { record: { questionId: 'd1', grading: { by: 'local', score: 4, accuracy: 0.8, counts: { total: 4, ok: 2, accent: 1, missing: 1, extra: 0 }, words: [{ op: 'ok', expected: 'elle' }, { op: 'accent', expected: 'était', written: 'etait' }, { op: 'missing', expected: 'très' }, { op: 'ok', expected: 'calme' }] } }, solution: { transcript: 'Elle était très calme.', explanationZh: '注意重音。' } },
}
let posted: Array<{ questionId: string; answer: string; sessionId: string }>
let fail: string | undefined
const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } })
beforeEach(() => {
  posted = []; fail = undefined
  vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit): Promise<Response> => Promise.resolve().then(() => {
    const url = new URL(input, 'http://local')
    if (url.pathname === '/api/question-bank/sets') return json({ sets: url.searchParams.get('material') === 'fixture-phare' ? [summary] : [] })
    if (url.pathname === '/api/question-bank/set') return json(set)
    if (url.pathname === '/api/question-bank/attempt') {
      const body = JSON.parse(init?.body as string) as { questionId: string; answer: string; sessionId: string }
      if (fail) { const error = fail; fail = undefined; return json({ error }, 502) }
      posted.push(body)
      return json(replies[body.questionId], 201)
    }
    return json({ error: 'unexpected' }, 404)
  })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const context = (service?: string) => ({ records: { settings: { generationService: service } } }) as unknown as RecordsState
const show = (service?: string) => { render(<RecordsContext.Provider value={context(service)}><BankPractice sets={[summary]} /></RecordsContext.Provider>); return userEvent.setup() }

it('walks the four question types: local checks, model grading on submission only, and a scored summary', async () => {
  const user = show()
  expect(await screen.findByText(/^DELF\/DALF B1 · 选择 1 · 判断 1 · 开放 1 · 听写 1 · 共 9.5 分/u)).toBeVisible()
  // 选择题
  expect(await screen.findByRole('heading', { name: 'Pourquoi Maëlle est-elle venue ?' })).toBeVisible()
  await user.click(screen.getByRole('radio', { name: 'Pour écrire.' }))
  await user.click(screen.getByRole('button', { name: '确认答案' }))
  expect(await screen.findByText('✓ 答对了')).toBeVisible()
  expect(screen.getByText('elle cherchait un travail calme')).toBeVisible()
  await user.click(screen.getByRole('button', { name: '下一题' }))
  // 判断并抄原句：说明它是改版前的题型，判断和原句分别反馈
  expect(screen.getByText(/DELF 2020 年改版前的题型/u)).toBeVisible()
  await user.click(screen.getByRole('radio', { name: 'Faux' }))
  await user.type(screen.getByRole('textbox', { name: '抄出原文里的依据' }), 'Elle est arrivée par hasard')
  await user.click(screen.getByRole('button', { name: '确认答案' }))
  expect(await screen.findByText('× 没有得分：判断对了，原句没有对上')).toBeVisible()
  expect(screen.getByText('Le roman n’est toujours pas fini')).toBeVisible()
  expect(JSON.parse(posted[1].answer)).toEqual({ verdict: false, quote: 'Elle est arrivée par hasard' })
  await user.click(screen.getByRole('button', { name: '下一题' }))
  // 开放题：提交前说明发给谁；失败时回答还在，可以重试
  expect(screen.getByText('提交后，这道题的题目、得分要点和你的回答会发给 DeepSeek 批改。')).toBeVisible()
  const box = screen.getByRole('textbox', { name: '用自己的话回答' })
  await user.type(box, 'Parce que les travaux sont chers.')
  fail = '批改没有完成，你的回答还在，可以重试。'
  await user.click(screen.getByRole('button', { name: '提交批改' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('可以重试')
  expect(box).toHaveValue('Parce que les travaux sont chers.')
  await user.click(screen.getByRole('button', { name: '提交批改' }))
  expect(await screen.findByText('得分 1 / 2')).toBeVisible()
  const keyPoints = within(screen.getByRole('list', { name: '得分要点' })).getAllByRole('listitem')
  expect(keyPoints.map((item) => item.getAttribute('data-met'))).toEqual(['true', 'false'])
  expect(screen.getByText('由 DeepSeek 批改')).toBeVisible()
  expect(screen.getByText('Les pêcheurs transportent les touristes.')).toBeVisible()
  await user.click(screen.getByRole('button', { name: '下一题' }))
  // 听写：只放这一段录音，逐词对照
  expect(screen.getByRole('group', { name: '听写录音' }).querySelector('audio')).toHaveAttribute('src', '/fixtures/phare.mp3#t=3,9')
  await user.type(screen.getByRole('textbox', { name: '写下你听到的内容' }), 'Elle etait calme')
  await user.click(screen.getByRole('button', { name: '确认答案' }))
  expect(await screen.findByText('写对 2 / 4 词 · 重音有误 1 · 漏写 1')).toBeVisible()
  expect([...screen.getByLabelText('逐词对照').children].map((word) => word.getAttribute('data-op'))).toEqual(['ok', 'accent', 'missing', 'ok'])
  await user.click(screen.getByRole('button', { name: '查看小结' }))
  expect(screen.getByText('得分 6 / 9.5')).toBeVisible()
  expect(posted.map((entry) => entry.questionId)).toEqual(['q1', 'q2', 'q3', 'd1'])
  expect(new Set(posted.map((entry) => entry.sessionId)).size).toBe(1)
  expect(posted[0].sessionId).toMatch(/^bq-[a-f0-9-]{36}$/u)
})

it('does not offer model grading while the saved service is the retired Codex', async () => {
  const user = show('codex')
  await screen.findByRole('heading', { name: 'Pourquoi Maëlle est-elle venue ?' })
  await user.click(screen.getByRole('radio', { name: 'Pour pêcher.' }))
  await user.click(screen.getByRole('button', { name: '确认答案' }))
  await user.click(await screen.findByRole('button', { name: '下一题' }))
  await user.click(screen.getByRole('radio', { name: 'Vrai' }))
  await user.type(screen.getByRole('textbox', { name: '抄出原文里的依据' }), 'x')
  await user.click(screen.getByRole('button', { name: '确认答案' }))
  await user.click(await screen.findByRole('button', { name: '下一题' }))
  expect(screen.getByText(/以前选的 Codex 不再提供/u)).toBeVisible()
  expect(screen.getByRole('button', { name: '提交批改' })).toBeDisabled()
})

it('puts the bank first in the practice panel when the material has sets for this section, and leaves it out otherwise', async () => {
  const records = context()
  const panel = (id: string, range: { from: number; to: number }) => render(<RecordsContext.Provider value={records}><MaterialPractice input={{ kind: 'literature', id, range }} onClose={vi.fn()} onLocate={vi.fn()} /></RecordsContext.Provider>)
  panel('fixture-phare', { from: 2, to: 4 })
  expect(await screen.findByRole('button', { name: '题库', pressed: true })).toBeVisible()
  expect(screen.getByRole('button', { name: '临时出题', pressed: false })).toBeVisible()
  expect(await screen.findByRole('heading', { name: 'Pourquoi Maëlle est-elle venue ?' })).toBeVisible()
  cleanup()
  panel('fixture-phare', { from: 6, to: 8 })
  expect(await screen.findByRole('button', { name: '练习题', pressed: true })).toBeVisible()
  expect(screen.queryByRole('button', { name: '题库' })).not.toBeInTheDocument()
  expect(bankSetCovers(summary, { unit: 'page', from: 9, to: 9 })).toBe(true)
})
