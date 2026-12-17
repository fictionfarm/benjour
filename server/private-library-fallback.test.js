import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { cahiersArticle } from './private-library.mjs'
import { extractCahiersArticleLayout } from './cahiers-layout.mjs'
import { withReadDeadline } from './readDeadline.mjs'

const fixture = vi.hoisted(() => ({ archive: '' }))
vi.mock('node:fs', async (original) => {
  const actual = await original()
  const isIndex = (path) => String(path).endsWith('/private-data/cahiers-articles.json')
  const overrides = {
    existsSync: (path) => isIndex(path) || actual.existsSync(path),
    // The index is read again when the fixture changes.
    statSync: (path, ...rest) => isIndex(path) ? { mtimeMs: fixture.archive.length } : actual.statSync(path, ...rest),
    readFileSync: (path, ...rest) => isIndex(path) ? fixture.archive : actual.readFileSync(path, ...rest),
  }
  return { ...actual, ...overrides, default: { ...actual.default, ...overrides } }
})
vi.mock('./cahiers-layout.mjs', () => ({ extractCahiersArticleLayout: vi.fn(), renderCahiersPage: vi.fn() }))
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks() })

it('keeps free reading available from the prebuilt index after a PDF timeout and retries PDF extraction later', async () => {
  vi.useFakeTimers()
  const fileName = 'Cahiers Synthetic.pdf'
  const documentId = `cahiers-${createHash('sha1').update(fileName).digest('hex').slice(0, 12)}`
  const article = { id: 'article-11111111111111', title: 'Titre inventé', author: 'Auteur fictif', pages: [1], spreads: [{ page: 1, text: 'Texte préconstruit de lecture libre.' }] }
  fixture.archive = JSON.stringify({ schemaVersion: 2, counts: { articles: 1 }, issues: [{ id: documentId, fileName, number: '1', title: 'Revue fictive', articles: [article] }] })
  vi.mocked(extractCahiersArticleLayout).mockReturnValueOnce(withReadDeadline(new Promise(() => {}), 10_000, 'PDF 打开超时'))
    .mockResolvedValue({ spreads: [{ page: 1, text: 'Texte extrait du PDF après récupération.', standfirst: 'Chapeau détecté.' }] })
  const pending = cahiersArticle(article.id)
  await vi.advanceTimersByTimeAsync(10_001)
  expect((await pending).article.spreads).toEqual(article.spreads)
  // After recovery the layout pass runs again: page furniture comes from the PDF,
  // while the body keeps the indexed reading order.
  expect((await cahiersArticle(article.id)).article.spreads[0]).toMatchObject({ text: 'Texte préconstruit de lecture libre.', standfirst: 'Chapeau détecté.' })
  expect(extractCahiersArticleLayout).toHaveBeenCalledTimes(2)
})

it('reads an issue cut by its contents page from the index alone, each story with what it is', async () => {
  const fileName = 'Cahiers Sommaire Synthetic.pdf'
  const documentId = `cahiers-${createHash('sha1').update(fileName).digest('hex').slice(0, 12)}`
  const blocks = [
    { type: 'standfirst', text: 'RENCONTRE. Une cinéaste inventée parle bas.' },
    { type: 'quote', text: '« Je chuchote, donc on m’écoute. »' },
    { type: 'text', text: 'On ne l’entend presque pas.' },
    { type: 'question', text: 'Pourquoi tourner si bas ?' },
    { type: 'text', text: '« Parce que le bruit fatigue les images. »' },
    { type: 'signature', text: 'Claire Inventée' },
    { type: 'note', text: 'Propos recueillis à Lyon, le 3 mars.' },
  ]
  const article = {
    id: 'article-22222222222222', title: 'La Marée basse de Jeanne Fictive', headline: 'Sans se mouiller', author: 'Claire Inventée', kind: 'article', pages: [3, 4],
    spreads: [{ page: 3, text: '', illustratedOpener: true }, { page: 4, text: 'On ne l’entend presque pas.\nPourquoi tourner si bas ?\n« Parce que le bruit fatigue les images. »', blocks }],
  }
  fixture.archive = JSON.stringify({ schemaVersion: 2, counts: { articles: 1 }, issues: [{ id: documentId, fileName, number: '2', title: 'Revue fictive', segmentation: 'sommaire', articles: [article] }] })
  const reading = await cahiersArticle(article.id)
  // Nothing is read from the page layout again, and nothing is borrowed from a neighbouring piece.
  expect(extractCahiersArticleLayout).not.toHaveBeenCalled()
  expect(reading.article).toMatchObject({ title: 'Sans se mouiller', film: 'La Marée basse de Jeanne Fictive' })
  // The reader's typography (no-break spaces inside « ») is the only change to the words.
  const plain = (text) => text.replace(/[\u00a0\u202f]/gu, ' ')
  expect(reading.article.spreads[1].blocks.map((block) => ({ ...block, text: plain(block.text) }))).toEqual(blocks)
  expect(plain(reading.article.spreads[1].text)).toBe(article.spreads[1].text)
  expect(reading.article.spreads[0]).toMatchObject({ text: '', illustratedOpener: true })
})
