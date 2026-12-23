import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { CanDo } from './MeProgressExtras'
import { PracticeConfusables } from './PracticeConfusables'
import { PracticeNumbers } from './PracticeNumbers'

const speak = vi.hoisted(() => vi.fn<(text: string) => Promise<void>>(() => Promise.resolve()))
vi.mock('../ui/useSpeech', () => ({ useSpeech: () => ({ state: 'idle', error: '', speak }) }))
vi.mock('../learn/useTodayPlan', () => ({ useTodayPlan: () => ({ position: { current: { level: 'A2' } } }) }))
const kept = new Map<string, string>()
beforeEach(() => { kept.clear(); vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) }); speak.mockClear(); vi.spyOn(Math, 'random').mockReturnValue(0) })
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

test('听数字 says a number without showing it, then checks what was typed', () => {
  render(<PracticeNumbers />)
  fireEvent.click(screen.getByRole('button', { name: '开始听' }))
  expect(speak).toHaveBeenLastCalledWith('soixante-dix')
  expect(screen.getByRole('status').textContent).toBe('')
  fireEvent.change(screen.getByRole('textbox', { name: '听到的数字' }), { target: { value: '60' } })
  fireEvent.click(screen.getByRole('button', { name: '核对' }))
  expect(screen.getByRole('status').textContent).toBe('70 soixante-dix')
  expect(screen.getByText('1 题 · 对 0')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '下一个' }))
  expect(screen.getByRole('status').textContent).toBe('')
})

test('an empty answer is not counted', () => {
  render(<PracticeNumbers />)
  fireEvent.click(screen.getByRole('button', { name: '开始听' }))
  fireEvent.click(screen.getByRole('button', { name: '核对' }))
  expect(screen.queryByText(/题 · 对/u)).toBeNull()
})

test('容易用混的词 follows the level and opens one pair at a time', () => {
  const { rerender } = render(<PracticeConfusables level="A1" />)
  expect(screen.getByRole('button', { name: /savoir/u }).getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: /visiter/u }))
  expect(screen.getAllByRole('button', { expanded: true })).toHaveLength(1)
  rerender(<PracticeConfusables level="A2" />)
  expect(screen.queryByRole('button', { name: /savoir/u })).toBeNull()
  expect(screen.getByRole('button', { name: /amener/u }).getAttribute('aria-expanded')).toBe('true')
})

test('我能做到 opens on the current level and keeps the ticks', () => {
  const first = render(<CanDo />)
  fireEvent.click(screen.getAllByRole('checkbox')[0])
  expect(screen.getByText('1 / 7')).toBeTruthy()
  first.unmount()
  render(<CanDo />)
  expect(screen.getAllByRole<HTMLInputElement>('checkbox')[0].checked).toBe(true)
})
