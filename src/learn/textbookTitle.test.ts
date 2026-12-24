import { describe, expect, it } from 'vitest'
import { textbookTitle, unitTitle } from './textbookTitle.mjs'

describe('the names a textbook and its units go by on the page', () => {
  it('uses the short label, not the file\'s own title', () => {
    expect(textbookTitle({ id: 'latelier-b1', title: 'Méthode inventée niv B1 éd2020 Livre numérique élève', sourceRef: { label: 'Méthode inventée B1' } })).toBe('Méthode inventée B1')
    expect(textbookTitle({ id: 'latelier-a1', title: 'Méthode inventée A1' })).toBe('Méthode inventée A1')
  })
  it('drops the « Unité 1 - » a table of contents put in front of a unit title', () => {
    expect(unitTitle({ title: 'Unité 1 - Titre inventé' })).toBe('Titre inventé')
    expect(unitTitle({ title: 'Unité 0 · Bienvenue !' })).toBe('Bienvenue !')
    expect(unitTitle({ title: 'Nouveau départ' })).toBe('Nouveau départ')
    expect(unitTitle({ title: 'Unité 4' })).toBe('')
  })
})
