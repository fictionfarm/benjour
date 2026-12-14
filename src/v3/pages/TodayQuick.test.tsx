import { afterEach, beforeEach, expect, it } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { conjugate, withSubject } from '@/learn/conjugation.mjs'
import { emptyRecords } from '@/learn/mainlineFixture'
import { QuickConjugation } from './TodayQuick'

const sizes = ['clientWidth', 'clientHeight'] as const
beforeEach(() => { for (const name of sizes) Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => name === 'clientWidth' ? 600 : 220 }) })
afterEach(() => { cleanup(); for (const name of sizes) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name] })

const TENSES: Record<string, string> = { 现在时: 'présent', 复合过去时: 'passé composé', 未完成过去时: 'imparfait', 简单将来时: 'futur simple' }

it('takes the verb form alone as well as subject + form, and shows no hint in the fields', async () => {
  render(<MemoryRouter><QuickConjugation records={emptyRecords()} today="2026-12-15" level="A1" /></MemoryRouter>)
  const rows = within(screen.getByRole('region', { name: '顺手练变位' })).getAllByRole('listitem')
  expect(rows.length).toBeGreaterThanOrEqual(2)
  for (const [index, row] of rows.slice(0, 2).entries()) {
    const field = within(row).getByRole('textbox')
    expect(field).not.toHaveAttribute('placeholder')
    const [shown, verb] = within(row).getByText(/ · /u).textContent.split(' · ')
    const tense = TENSES[row.querySelector('small')!.textContent] as Parameters<typeof conjugate>[1]
    const person = (shown === 'elle' ? 'il' : shown === 'elles' ? 'ils' : shown) as Parameters<typeof conjugate>[2]
    const gender = shown.startsWith('elle') ? 'f' as const : undefined
    const form = conjugate(verb, tense, person, { gender })[0]
    await userEvent.type(field, `${index === 0 ? form : withSubject(person, form, { gender })}{Enter}`)
    expect(within(row).getByRole('status')).toHaveTextContent('对')
  }
})
