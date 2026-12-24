import { describe, expect, it } from 'vitest'
import { pageParagraphs, readingParagraphs } from './readingParagraphs'

describe('readingParagraphs', () => {
  it('keeps a closing guillemet with its sentence', () => {
    const text = `${'Une phrase assez longue pour remplir le paragraphe. '.repeat(10)}Il dit «\u00a0je pars.\u00a0» Pas de rapport familial.`
    expect(readingParagraphs(text).some((paragraph) => paragraph.startsWith('»'))).toBe(false)
  })
})

describe('pageParagraphs', () => {
  it('keeps a sentence that crosses a page break on the page where it starts', () => {
    const pages = pageParagraphs(['Au travail, l’aléatoire s’exerce en roue «', 'libre\u00a0», ne serait-ce que dans un titre. Cette question reste en suspens.'])
    expect(pages[0].at(-1)).toBe('Au travail, l’aléatoire s’exerce en roue « libre\u00a0», ne serait-ce que dans un titre.')
    expect(pages[1]).toEqual(['Cette question reste en suspens.'])
  })

  it('leaves pages that end on a full stop alone, and skips empty pages', () => {
    expect(pageParagraphs(['Fin de page.', 'Début de page.'])).toEqual([['Fin de page.'], ['Début de page.']])
    expect(pageParagraphs(['Une phrase coupée', '', 'qui continue. Puis autre chose.'])).toEqual([['Une phrase coupée qui continue.'], [], ['Puis autre chose.']])
  })

  it('joins printed paragraphs only where the sentence goes on', () => {
    const join = (last: string, next: string, closed: boolean[] = []) => pageParagraphs([last, next], true, closed)[0][0] !== last
    expect(join('Depuis la mort du gardien, personne n’avait plus rallumé la lampe du phare de', 'Port-Fictif. Rien.')).toBe(true)
    expect(join('On observe le', 'Japon depuis la côte.')).toBe(true)
    expect(join('Le gardien parle de « lumière basse »', 'comme d’une maladie.')).toBe(true)
    expect(pageParagraphs(['On repense alors à la scène finale de', 'Au phare ! et à ses vagues. Puis rien.'], true)).toEqual([['On repense alors à la scène finale de Au phare ! et à ses vagues.'], ['Puis rien.']])
    // A film to a line, a greeting, a laugh: each stands by itself.
    expect(join('Les Dunes de Paul Fictif', 'La Jetée basse de Jeanne Supposée')).toBe(false)
    expect(join('Chers amis,', 'J’ai vu le film hier.')).toBe(false)
    expect(join('Et c’est ainsi que nous avons perdu la caméra dans le port un soir de tempête ! (Rires)', 'Nous avons recommencé.')).toBe(false)
    // An intertitle or a question stands between.
    expect(join('Depuis la mort du gardien, personne n’avait plus rallumé la lampe du phare de', 'Port-Fictif. Rien.', [true])).toBe(false)
  })
})
