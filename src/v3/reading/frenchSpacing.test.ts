import { expect, it } from 'vitest'
import { frenchSpacing } from './frenchSpacing'

it('ties French punctuation to the word beside it and moves nothing', () => {
  const text = 'La lampe : dans quel « plan inventé » ? Encore ! Oui ; non.'
  const shown = frenchSpacing(text)
  expect(shown).toBe('La lampe : dans quel « plan inventé » ? Encore ! Oui ; non.')
  expect(shown).toHaveLength(text.length)
})

it('keeps a rating on the line of the name it follows', () => {
  expect(frenchSpacing('Ada Morel ★★★, Luc Ferrand ●')).toBe('Ada Morel ★★★, Luc Ferrand ●')
})

it('keeps a number set in groups of three on one line and leaves a year beside a number alone', () => {
  expect(frenchSpacing('2 360 séances, 12 000 billets')).toBe('2 360 séances, 12 000 billets')
  expect(frenchSpacing('en 1987 12 films, le 3 2026')).toBe('en 1987 12 films, le 3 2026')
})
