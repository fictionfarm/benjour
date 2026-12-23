import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ArticleSpreads, type ArticleSpread } from './ArticleSpreads'

// The paragraph's own tools (lookup, explanation) are not what is checked here.
vi.mock('../reading/Paragraph', () => ({
  ReadingParagraph: ({ text, number, className }: { text: string; number: number; className?: string }) => <p data-number={number} className={className}>{text}</p>,
}))
afterEach(cleanup)

// Invented sentences throughout.
const spreads: ArticleSpread[] = [
  { page: 3, text: '' },
  { page: 4, text: 'On ne l’entend presque pas. Pourquoi tourner si bas ? « Parce que le bruit fatigue. »', blocks: [
    { type: 'standfirst', text: 'RENCONTRE. Une cinéaste inventée parle bas.' },
    { type: 'quote', text: '« Je chuchote, donc on m’écoute. »' },
    { type: 'text', text: 'On ne l’entend presque pas.' },
    { type: 'heading', text: 'Sur le plateau' },
    { type: 'question', text: 'Pourquoi tourner si bas ?' },
    { type: 'text', text: '« Parce que le bruit fatigue, et que la salle' },
  ] },
  { page: 5, text: 'finit toujours par se taire. » Rien de plus.', blocks: [
    { type: 'text', text: 'finit toujours par se taire. » Rien de plus.' },
    { type: 'signature', text: 'Claire Inventée' },
    { type: 'note', text: 'Propos recueillis à Lyon, le 3 mars.' },
  ] },
]

it('sets each story of a page in its own style and numbers only what is read as text', () => {
  const { container } = render(<ArticleSpreads spreads={spreads} />)
  const page = container.querySelector('[data-material-page="4"]')!
  expect([...page.children].slice(1).map((node) => [node.tagName, node.className, node.getAttribute('data-number'), node.textContent])).toEqual([
    ['P', 'reader-standfirst', '1', 'RENCONTRE. Une cinéaste inventée parle bas.'],
    ['P', 'reader-quote', '2', '« Je chuchote, donc on m’écoute. »'],
    ['P', '', '3', 'On ne l’entend presque pas.'],
    ['H3', 'reader-intertitle', null, 'Sur le plateau'],
    ['P', 'reader-question', '4', 'Pourquoi tourner si bas ?'],
    // The sentence that runs over the page is kept whole where it starts.
    ['P', '', '5', '« Parce que le bruit fatigue, et que la salle finit toujours par se taire. »'],
  ])
  // The page of pictures stays to be scrolled to, without a folio of its own.
  expect(container.querySelector('[data-material-page="3"]')).toBeEmptyDOMElement()
  const last = container.querySelector('[data-material-page="5"]')!
  expect([...last.children].slice(1).map((node) => [node.className, node.getAttribute('data-number'), node.textContent])).toEqual([
    ['', '6', 'Rien de plus.'],
    ['reader-signature', null, 'Claire Inventée'],
    ['reader-smallprint', null, 'Propos recueillis à Lyon, le 3 mars.'],
  ])
})

it('still reads a page that comes as plain text, with its standfirst first', () => {
  const { container } = render(<ArticleSpreads spreads={[{ page: 1, text: 'Une phrase inventée. Une autre.', standfirst: 'Un chapeau inventé.' }]} />)
  expect([...container.querySelectorAll('p')].map((node) => [node.className, node.getAttribute('data-number'), node.textContent])).toEqual([
    ['reader-standfirst', '1', 'Un chapeau inventé.'],
    ['', '2', 'Une phrase inventée. Une autre.'],
  ])
})

it('divides the text where the magazine does, and not by length', () => {
  const { container } = render(<ArticleSpreads spreads={[{ page: 1, text: 'Une phrase. Une autre.\nUn second paragraphe.', blocks: [{ type: 'text', text: 'Une phrase. Une autre.\nUn second paragraphe.' }] }]} />)
  expect([...container.querySelectorAll('p')].map((node) => node.textContent)).toEqual(['Une phrase. Une autre.', 'Un second paragraphe.'])
})
