import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { GeneratedBank } from './GeneratedBank'
import { requestMaterialResult } from './questionsStream'

vi.mock('./questionsStream', () => ({ requestMaterialResult: vi.fn() }))
const pageUrl = 'https://francaisfacile.rfi.fr/fr/podcasts/test/episode'
const summary = { id: 'g-a2-invented', level: 'A2', modality: 'reading', points: 1, material: { kind: 'rfi', id: 'e-invented', label: 'Marché inventé' }, counts: { choice: 1, trueFalse: 0, open: 0, dictation: 0 } }
const json = (payload: unknown) => new Response(JSON.stringify(payload), { headers: { 'Content-Type': 'application/json' } })
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('drafts only on a click, then serves the set through the bank', async () => {
  const user = userEvent.setup()
  vi.mocked(requestMaterialResult).mockReset().mockResolvedValueOnce({ status: 'empty', kind: 'rfi', material: 'e-invented' })
  const fetched: string[] = []
  vi.stubGlobal('fetch', vi.fn((path: string) => { fetched.push(path); return Promise.resolve(json(path.includes('/sets') ? { sets: [summary] }
    : { ...summary, questions: [{ id: 'q1', type: 'choice', skill: 'comprehension', points: 1, promptFr: 'Où est le marché ?', options: ['Au port', 'À la gare', 'À l’école'] }] })) }))
  render(<GeneratedBank pageUrl={pageUrl} />)
  const start = await screen.findByRole('button', { name: '出题' })
  expect(screen.getByText(/这一期的文稿会发给/u)).toBeVisible()
  expect(vi.mocked(requestMaterialResult).mock.calls.map((call) => call[2])).toEqual([true])
  expect(fetched).toEqual([])
  vi.mocked(requestMaterialResult).mockImplementationOnce((_path, _input, _cache, _signal, progress) => { progress?.({ stage: 'checking' }); return Promise.resolve({ status: 'ready', kind: 'rfi', material: 'e-invented', set: 'g-a2-invented' }) })
  await user.click(start)
  expect(await screen.findByRole('heading', { name: 'Où est le marché ?' })).toBeVisible()
  expect(vi.mocked(requestMaterialResult).mock.calls[1].slice(0, 3)).toEqual(['/api/question-bank/generate', { kind: 'rfi', pageUrl }, false])
  expect(screen.getByRole('button', { name: '换一组题' })).toBeVisible()
})

it('says so when too few questions survive the checks', async () => {
  const user = userEvent.setup()
  vi.mocked(requestMaterialResult).mockReset().mockResolvedValueOnce({ status: 'empty', kind: 'rfi', material: 'e-invented' })
    .mockResolvedValueOnce({ status: 'insufficient', kind: 'rfi', material: 'e-invented', message: '这次没出成：核对和盲猜过滤后合格的题不够。可以重试出题。' })
  render(<GeneratedBank pageUrl={pageUrl} />)
  await user.click(await screen.findByRole('button', { name: '出题' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('合格的题不够')
  expect(screen.getByRole('button', { name: '出题' })).toBeEnabled()
})
