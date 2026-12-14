import { expect, it } from 'vitest'
import { leadingFurniture, looksLikeFurniture } from './furniture'

// Invented names and addresses throughout.
const masthead = 'REVUE INVENTÉE www.revue-inventee.example par Camille Durand RÉDACTION Rédactrice en chef: Camille Durand Rédacteurs adjoints: Louis Martin et Jeanne Petit Couverture : Atelier Bleu Mise en page: Paul Girard Correction : Anne Morel Comité: Hugo Blanc, Lina Faure, Marc Roche'
const contacts = 'PUBLICITÉ Régie Inventée 12, rue des Lilas - 75000 Paris T: +33 1 00 00 00 00 - mail: bonjour@regie.example Directrice: Claire Vidal (00 00) VENTES Diffusion Inventée, T 01 00 00 00 00 contact@diffusion.example'
const prose = 'Camille regarde la petite maison près du jardin avec son amie. Elle pense que le film de Louis Martin, vu hier soir, parle surtout de la lumière du matin : rien de plus.'
const titles = 'Parmi les films de la semaine, citons Le Pont de Lucie de Paul Girard, Un hiver à la gare de Jeanne Petit et La Fenêtre du jardin de Hugo Blanc, tous sortis en salles mercredi.'

it('takes a masthead and a block of contacts for page furniture, never a sentence', () => {
  expect(looksLikeFurniture(masthead)).toBe(true)
  expect(looksLikeFurniture(contacts)).toBe(true)
  expect(looksLikeFurniture(prose)).toBe(false)
  expect(looksLikeFurniture(titles)).toBe(false)
})

it('counts only the run at the head of the page', () => {
  expect(leadingFurniture([masthead, contacts, prose, masthead])).toBe(2)
  expect(leadingFurniture([prose, masthead])).toBe(0)
  expect(leadingFurniture([masthead, contacts])).toBe(0)
  expect(leadingFurniture([])).toBe(0)
})
