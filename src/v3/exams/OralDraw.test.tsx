import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OralDraw } from './OralDraw'
import { oralDrawApi, type OralDrawState } from './oralDrawApi'
import { ProductionPractice } from './ProductionPractice'
import { examsApi } from '../api'
import { qa16Exam, qa16Start } from '../../../tests/fixtures/qa16-exam'

vi.mock('../shell/playerContext', () => ({ usePlayer: () => ({ player: {} }) }))
vi.mock('../notes/SupplementalNotes', () => ({ SupplementalNotes: () => null }))
vi.mock('./ProductionReview', () => ({ ProductionReview: () => null, RubricSource: () => null }))
vi.mock('./PageViewer', () => ({ PageViewer: ({ label, initialIndex = 0 }: { label: string; initialIndex?: number }) => <p>查看 {label} 第 {initialIndex + 1} 张</p> }))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

// 自编的卡片和情景，不是样题原文。
const parts = [
  { id: 'entretien', number: 1, titleFr: 'Entretien inventé', kind: 'interview' as const, draw: null },
  { id: 'echange', number: 2, titleFr: 'Cartes inventées', kind: 'cards' as const, draw: { count: 6, choose: 6 } },
  { id: 'dialogue', number: 3, titleFr: 'Scènes inventées', kind: 'situations' as const, draw: { count: 2, choose: 1 } },
]
const cards = ['Couleur ?', 'Jardin ?', 'Vélo ?', 'Musique ?', 'Cuisine ?', 'Voyage ?'].map((text, i) => ({ id: `c${i}`, text }))
const scenes = [
  { id: 's1', title: 'À la fromagerie imaginaire', text: 'Vous achetez trois fromages inventés.', role: 'L’examinateur joue le fromager.', pages: [{ file: 'examinateur.pdf', number: 2 }] },
  { id: 's2', title: 'Au bureau des nuages', text: 'Vous réservez un nuage pour samedi.' },
]
const ready: OralDrawState = { available: true, parts, locked: false, choiceLocked: false, drawn: null }
const drawn = (chosen: string | null, extra: Partial<Extract<OralDrawState, { available: true }>> = {}): OralDrawState => ({ ...ready, ...extra, drawn: { at: '2026-12-13T00:00:00Z', parts: [{ partId: 'echange', items: cards, chosen: null }, { partId: 'dialogue', items: scenes, chosen }] } })

it('准备时先列出各部分怎么抽，点「抽题」后显示卡片和情景，二选一', async () => {
  vi.spyOn(oralDrawApi, 'state').mockResolvedValue(ready)
  const draw = vi.spyOn(oralDrawApi, 'draw').mockResolvedValue(drawn(null))
  const choose = vi.spyOn(oralDrawApi, 'choose').mockResolvedValue(drawn('s2'))
  const page = vi.fn()
  render(<OralDraw activityId="oral-one" phase="preparation" rubricPages={4} onShowRubric={vi.fn()} onShowPage={page} />)
  const region = within(await screen.findByRole('region', { name: '抽题' }))
  expect(region.getByText('不抽题')).toBeVisible()
  expect(region.getByText('抽 6 张卡片')).toBeVisible()
  expect(region.getByText('抽 2 个情景，选 1 个')).toBeVisible()
  const user = userEvent.setup()
  await user.click(region.getByRole('button', { name: '抽题' }))
  expect(draw).toHaveBeenCalledWith('oral-one')
  expect(within(region.getByRole('region', { name: '2 · Cartes inventées' })).getAllByRole('listitem')).toHaveLength(6)
  expect(region.getByText('L’examinateur joue le fromager.')).toBeVisible()
  await user.click(region.getByRole('button', { name: '看原页' }))
  expect(page).toHaveBeenCalledWith({ file: 'examinateur.pdf', number: 2 })
  await user.click(region.getByRole('button', { name: '选这个：Au bureau des nuages' }))
  expect(choose).toHaveBeenCalledWith('oral-one', 'dialogue', 's2')
  expect(region.getByText('已选')).toBeVisible()
  // While preparing, the other one stays and can still be chosen instead.
  expect(region.getByRole('button', { name: '选这个：À la fromagerie imaginaire' })).toBeVisible()
  expect(region.queryByRole('button', { name: '抽题' })).toBeNull()
})
it('考试段只显示选定的情景，考试开始后不能改选', async () => {
  vi.spyOn(oralDrawApi, 'state').mockResolvedValue(drawn('s1', { choiceLocked: true }))
  render(<OralDraw activityId="oral-one" phase="exam" rubricPages={4} onShowRubric={vi.fn()} />)
  expect(await screen.findByText('À la fromagerie imaginaire')).toBeVisible()
  expect(screen.queryByText('Au bureau des nuages')).toBeNull()
  expect(screen.queryByRole('button', { name: /选这个/u })).toBeNull()
  expect(screen.queryByText('Entretien inventé', { exact: false })).toBeNull()
})
it('材料已更新、题号对不上时如实说明', async () => {
  vi.spyOn(oralDrawApi, 'state').mockResolvedValue({ ...ready, stale: true })
  render(<OralDraw activityId="oral-one" phase="preparation" rubricPages={4} onShowRubric={vi.fn()} />)
  expect(await screen.findByText(/抽题材料已更新/u)).toHaveAttribute('role', 'status')
  expect(screen.queryByRole('button', { name: '抽题' })).toBeNull()
})
it('没有整理好的材料：说明题卡在评分表栏，不显示抽题', async () => {
  vi.spyOn(oralDrawApi, 'state').mockResolvedValue({ available: false, drawn: null })
  const show = vi.fn()
  const { unmount } = render(<OralDraw activityId="oral-one" phase="preparation" rubricPages={7} onShowRubric={show} />)
  expect(await screen.findByText(/在「评分表」栏（共 7 页）/u)).toBeVisible()
  expect(screen.queryByRole('button', { name: '抽题' })).toBeNull()
  await userEvent.setup().click(screen.getByRole('button', { name: '看评分表' }))
  expect(show).toHaveBeenCalledOnce()
  unmount()
  render(<OralDraw activityId="oral-one" phase="preparation" rubricPages={0} onShowRubric={show} />)
  expect(await screen.findByText('这套没有考官材料，按考生册的题目准备。')).toBeVisible()
  expect(screen.queryByRole('button', { name: '看评分表' })).toBeNull()
})

describe('口语分项页', () => {
  const started = { ...qa16Start, section: 'po' as const, timed: false }
  const exam = { ...qa16Exam, sections: { ...qa16Exam.sections, po: { ...qa16Exam.sections.po, practice: true,
    pages: [{ file: 'candidat.pdf', number: 1, image: null }], rubricPages: [{ file: 'examinateur.pdf', number: 1, image: null }, { file: 'examinateur.pdf', number: 2, image: null }] } } }
  beforeEach(() => {
    vi.spyOn(examsApi, 'exam').mockResolvedValue(exam)
    vi.spyOn(examsApi, 'result').mockResolvedValue({ started, submitted: false, oralExamAt: null })
  })
  const view = () => render(<MemoryRouter initialEntries={[`/exams/${exam.id}/po?activity=${started.activityId}`]}><ProductionPractice id={exam.id} code="po" /></MemoryRouter>)
  it('准备发言时有抽题；「看原页」切到评分表栏的那一页', async () => {
    vi.spyOn(oralDrawApi, 'state').mockResolvedValue(drawn(null))
    view()
    await screen.findByText('À la fromagerie imaginaire')
    expect(screen.getByText('查看 考生册 第 1 张')).toBeVisible()
    await userEvent.setup().click(screen.getByRole('button', { name: '看原页' }))
    expect(screen.getByRole('tab', { name: '评分表' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('查看 评分表 第 2 张')).toBeVisible()
  })
  it('没有材料时一键切到评分表栏', async () => {
    vi.spyOn(oralDrawApi, 'state').mockResolvedValue({ available: false, drawn: null })
    view()
    await userEvent.setup().click(await screen.findByRole('button', { name: '看评分表' }))
    expect(screen.getByRole('tab', { name: '评分表' })).toHaveAttribute('aria-selected', 'true')
  })
})
