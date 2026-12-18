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
