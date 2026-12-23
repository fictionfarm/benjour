import { describe, expect, it } from 'vitest'
import { plateBlocks, plateItems, plateOf } from './cahiers-lists.mjs'

// Every film, name and place below is invented; sizes, faces and margins are the magazine's.
const COND = 'TradeGothicLTStd-Cn18'
const COND_ITALIC = 'TradeGothicLTStd-Cn18Obl'
const BOLD = 'TradeGothicLTStd-BdCn20'
const BOLD_ITALIC = 'TradeGothicLTStd-BdCn20Obl'
const SERIF = 'BemboStd'
const glyphs = (str, x, y, size, font, extra = {}) => ({ str, x, y, w: str.length * size * 0.4, size, font, rotated: false, eol: true, ...extra })
const page = (items) => ({ width: 560, height: 760, items })
const read = (blocks) => blocks.map((block) => [block.type, block.text.replace(/\n/gu, ' ')])

describe('pages that are looked up', () => {
  it('are told from the pieces that are read', () => {
    expect(plateOf({ kind: 'list', title: 'Films du mois' })).toBe('films')
    expect(plateOf({ kind: 'list', title: 'Le Conseil des dix' })).toBe('stars')
    expect(plateOf({ kind: 'list', title: 'Top ten 2031' })).toBe('entries')
    expect(plateOf({ kind: 'rubrique', title: 'Présentations et débats', section: 'Avec les Cahiers' })).toBe('dates')
    expect(plateOf({ kind: 'rubrique', title: 'Lauréat du prix inventé', section: 'Avec les Cahiers' })).toBeUndefined()
    expect(plateOf({ kind: 'list', title: 'Produire : le lexique' })).toBeUndefined()
  })

  it('give the films of the month one line a film under their day, without the column beside them', () => {
    const items = plateItems('films', page([
      glyphs('4 MARS', 31, 100, 9, BOLD),
      glyphs('Le Phare éteint', 31, 112, 8.5, BOLD_ITALIC, { eol: false }), glyphs('de Paul Fictif', 88, 112, 8.5, BOLD),
      glyphs('La Marée basse', 31, 124, 8.5, BOLD_ITALIC, { eol: false }), glyphs('de Jeanne Fictive', 86, 124, 8.5, BOLD),
      glyphs('Un article voisin occupe la page.', 220, 112, 10, SERIF),
    ]), { title: undefined, shared: false })
    expect(read(plateBlocks('films', items, { title: 'Films du mois', paragraph: ' | ' }))).toEqual([
      ['heading', '4 MARS'], ['text', 'Le Phare éteint de Paul Fictif | La Marée basse de Jeanne Fictive'],
    ])
  })

  it('keep the number, the name and every film of a ranking', () => {
    const items = [
      glyphs('CLAIRE INVENTÉE', 31, 100, 9, BOLD),
      glyphs('1', 31, 112, 8.5, BOLD, { eol: false }), glyphs('Le Phare éteint', 42, 112, 8.5, BOLD_ITALIC, { eol: false }), glyphs('(Paul Fictif)', 97, 112, 8.5, COND),
      glyphs('2', 31, 124, 8.5, BOLD, { eol: false }), glyphs('La Marée basse', 42, 124, 8.5, BOLD_ITALIC, { eol: false }), glyphs('(Jeanne Fictive)', 93, 124, 8.5, COND),
    ]
    expect(read(plateBlocks('entries', items, { title: 'Top ten 2031', paragraph: ' | ' }))).toEqual([
      ['heading', 'CLAIRE INVENTÉE'], ['text', '1 Le Phare éteint (Paul Fictif) | 2 La Marée basse (Jeanne Fictive)'],
    ])
  })

  it('set each evening of the film club under its day, and leave the interview above it alone', () => {
    const shared = plateItems('dates', page([
      glyphs('Fin d’un entretien inventé, en bas de colonne.', 31, 300, 10, SERIF),
      glyphs('PRÉSENTATIONS ET DÉBATS', 31, 420, 26, BOLD),
      glyphs('Le 6 mai à 20h au Cinéma du Port, Brume-sur-Mer', 31, 450, 8.5, BOLD),
      glyphs('Claire Inventée présente', 31, 461, 8.5, COND, { eol: false }), glyphs('Le Phare éteint.', 116, 461, 8.5, COND_ITALIC),
      glyphs('Le 9 mai à 18h au Forum des dunes', 31, 484, 8.5, BOLD),
      glyphs('Marc Songe anime un débat.', 31, 495, 8.5, COND),
    ]), { title: { x: 31, y: 420 }, shared: true })
    expect(read(plateBlocks('dates', shared, { title: 'Présentations et débats' }))).toEqual([
      ['heading', 'Le 6 mai à 20h au Cinéma du Port, Brume-sur-Mer'], ['text', 'Claire Inventée présente Le Phare éteint.'],
      ['heading', 'Le 9 mai à 18h au Forum des dunes'], ['text', 'Marc Songe anime un débat.'],
    ])
  })
})
