import { describe, expect, it } from 'vitest'
import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { printedText, recognisedText, typedSpaces } from './cahiersIndex.mjs'
import { closingAt, findKey, keepNumbers, openingAt } from './cahiers-reading.mjs'
import { agreedLines, capLetter, dropCaps, paperTone, scanItems, settleScan, textRegions, withDropCaps, withoutPictureWords } from './cahiers-scan.mjs'
import { matchKey, readCahiersPage, segmentCahiersIssue } from './cahiers-segment.mjs'

// Every title, name and sentence below is invented.
const SANS = 'TradeGothicLTStd-BdCn20'
const SERIF = 'BemboStd'
const glyphs = (str, x, y, size, font, extra = {}) => ({ str, x, y, w: str.length * size * 0.45, size, font, rotated: false, eol: true, ...extra })
const column = (lines, x, y, font = SERIF, size = 10) => lines.map((line, index) => glyphs(line, x, y + index * 12, size, font))

describe('words noted on the page, found in its text', () => {
  it('allows a misread word and lost ligatures', () => {
    const key = matchKey('Le gardien du phare compte les marches une par une')
    expect(findKey(key, matchKey('Le gardien du phare conte les marches'))).toBeDefined()
    expect(findKey(key, matchKey('Personne ne vient jamais jusqu’ici'))).toBeUndefined()
  })

  it('opens on a whole word, with the letters the key leaves out and whoever speaks', () => {
    const text = 'Un chapeau. Il n’est pas si tard pour partir en mer.'
    expect(text.slice(openingAt(text, 'Il n’est pas si tard pour'))).toMatch(/^Il n’est/u)
    const spoken = 'Claire Inventée : Commençons par la grande tempête de mars.'
    expect(openingAt(spoken, 'Commençons par la grande tempête')).toBe(0)
  })

  it('closes after the last word and its punctuation', () => {
    const text = 'Le vent retombe sur la jetée déserte. » Entretien réalisé par Marc Songe.'
    expect(text.slice(0, closingAt(text, 'sur la jetée déserte.'))).toBe('Le vent retombe sur la jetée déserte. »')
  })
})

describe('an issue cut by what was read on its pages', () => {
  const piece = (over) => ({ section: 'Journal', title: '', film: '', tag: '', authors: [], kind: 'article', pages: [5], titlePage: 5, opening: '', closing: '', standfirst: '', pulled: [], items: [], note: '', ...over })
  const pages = new Map([[5, [
    glyphs('Le Phare et la brume', 31, 80, 26, SANS),
    ...column(['Un chapeau inventé présente le phare.'], 31, 110, SANS, 9),
    ...column(['Chaque soir le gardien compte', 'les marches et monte encore.', 'La brume avance sur la mer', 'et le phare reste allumé.', 'Marc Songe'], 31, 140),
    ...column(['FESTIVAL. Un second chapeau', 'parle des dunes et du sable.'], 291, 60),
    glyphs('Les Dunes mouvantes', 291, 110, 26, SANS),
    ...column(['Sur la plage personne ne marche', 'et le sable gagne la route,', 'puis le vent retombe enfin.'], 291, 140),
  ]], [6, column(['Une page que personne n’a notée.'], 31, 80)]].map(([number, items]) => [number, readCahiersPage(items, { height: 760 })]))
  // The contents page names the first piece otherwise and gets its page wrong; it does not list the second.
  const toc = [{ kind: 'entry', section: 'Journal', page: 6, title: 'Le Phare et la brume', tail: '', author: 'Quelqu’un d’autre' }]
  const reading = { number: '999', other: [], pieces: [
    piece({ title: 'Le Phare et la brume', authors: ['Marc Songe'], opening: 'Chaque soir le gardien compte les marches', closing: 'et le phare reste allumé.' }),
    piece({ title: 'Les Dunes mouvantes', authors: ['Léa Supposée'], opening: 'Sur la plage personne ne marche', closing: 'puis le vent retombe enfin.' }),
  ] }
  const { articles, check } = segmentCahiersIssue({ toc, pages, offset: 0, first: 5, pageCount: 6, reading })
  const running = (title) => articles.find((article) => article.title === title).blocks.flatMap((block) => block.parts).filter((part) => part.type === 'text').map((part) => part.text).join(' ').replace(/\s+/gu, ' ').trim()

  it('takes pages, titles and authors from the pages, not from the contents', () => {
    expect(articles.map((article) => [article.title, article.author, article.pages])).toEqual([
      ['Le Phare et la brume', 'Marc Songe', [5]], ['Les Dunes mouvantes', 'Léa Supposée', [5]],
    ])
    expect(check.unlisted).toEqual([{ title: 'Les Dunes mouvantes', page: 5 }])
    expect(articles[0]).toMatchObject({ tocPage: 6, lineTitle: 'Le Phare et la brume' })
  })

  it('starts each text on its first words and stops it on its last', () => {
    expect(running('Le Phare et la brume')).toBe('Chaque soir le gardien compte les marches et monte encore. La brume avance sur la mer et le phare reste allumé.')
    expect(running('Les Dunes mouvantes')).toBe('Sur la plage personne ne marche et le sable gagne la route, puis le vent retombe enfin.')
    expect(check.againstReading ?? []).toEqual([])
  })

  it('reports a text whose first or last words are not on the page', () => {
    const wrong = { ...reading, pieces: [{ ...reading.pieces[0], closing: 'une phrase que nul n’a jamais imprimée ici' }, reading.pieces[1]] }
    const result = segmentCahiersIssue({ toc, pages, offset: 0, first: 5, pageCount: 6, reading: wrong })
    expect(result.check.againstReading).toMatchObject([{ title: 'Le Phare et la brume', closing: false }])
  })
})

describe('article numbers', () => {
  it('stay with the same title on the same page, and are never given twice', () => {
    const articles = [
      { id: 'new-1', title: 'Le Phare éteint', pages: [5] }, { id: 'kept', title: 'Les Dunes', pages: [6] },
      { id: 'new-2', title: 'La Marée basse de Jeanne Fictive', headline: 'Sans se mouiller', pages: [7, 8] }, { id: 'new-3', title: 'Un autre sujet', pages: [9] },
    ]
    const kept = keepNumbers(articles, [
      { id: 'old-1', title: 'Le Phare eteint', pages: [5, 6] }, { id: 'kept', title: 'Les Dunes', pages: [6] },
      { id: 'old-2', title: 'Cahier critique · Sans se mouiller', pages: [7] }, { id: 'old-3', title: 'Le Grand Large', pages: [9] }, { id: 'old-4', title: 'Le Phare éteint', pages: [40] },
    ])
    expect(kept).toBe(2)
    expect(articles.map((article) => article.id)).toEqual(['old-1', 'kept', 'old-2', 'new-3'])
  })

  it('stay when the old title went on with who made the film', () => {
    const articles = [{ id: 'new', title: 'Les Dunes', pages: [40] }]
    keepNumbers(articles, [{ id: 'old', title: 'DVD · Les Dunes de Paul Fictif et Jeanne Supposée', pages: [40] }])
    expect(articles[0].id).toBe('old')
  })
})

describe('what stands beside the text', () => {
  const text = (items) => readCahiersPage(items, { height: 760 }).runs.map((run) => run.text.replace(/\s+/gu, ' ').trim())

  it('does not read a caption level with the last line of a column into the sentence', () => {
    const last = glyphs('et la lumière tombe sur', 31, 152, 10, SERIF)
    expect(text([
      glyphs('Le soir arrive doucement', 31, 140, 10, SERIF), last,
      glyphs('Le Phare', last.x + last.w + 4, 152, 7, 'TradeGothicLTStd'), glyphs('de Paul Fictif (2031).', last.x + last.w + 40, 152, 7, 'TradeGothicLTStd'),
      ...column(['la jetée, puis plus rien.'], 291, 60),
    ])).toEqual(['Le soir arrive doucement et la lumière tombe sur la jetée, puis plus rien.'])
  })

  it('leaves out an advertisement set in other faces', () => {
    expect(text([...column(['Une phrase de la revue inventée.'], 31, 140), ...column(['Inscrivez-vous au concours imaginaire'], 31, 500, 'RecifeText')])).toEqual(['Une phrase de la revue inventée.'])
  })

  it('reads a column narrowed by a picture before the same column at its full width', () => {
    const wide = (words, x, y) => column([`${words} et la ligne se poursuit encore`, 'sur toute la largeur de la colonne pleine.'], x, y)
    const items = [...wide('Premièrement', 31, 300), ...column(['Deuxièmement la colonne étroite', 'commence en haut de la page.'], 342, 60), ...wide('Troisièmement', 291, 84)]
      .map((item) => (item.x === 342 ? { ...item, w: 188 } : { ...item, w: 239 }))
    const { articles } = segmentCahiersIssue({ toc: [], pages: new Map([[5, readCahiersPage(items, { height: 760 })]]), offset: 0, first: 5, pageCount: 5,
      reading: { pieces: [{ section: 'Journal', title: 'Colonnes', film: '', tag: '', authors: [], kind: 'article', pages: [5], titlePage: 5, opening: 'Premièrement et la ligne se poursuit', closing: '', items: [] }], other: [] } })
    const read = articles[0].blocks.flatMap((block) => block.parts).map((part) => part.text).join(' ')
    expect(read.match(/Premièrement|Deuxièmement|Troisièmement/gu)).toEqual(['Premièrement', 'Deuxièmement', 'Troisièmement'])
  })
})

describe('spaces as they were typed', () => {
  const glyphsOf = (text) => [...text].map((unicode) => (unicode === '|' ? -400 : { unicode }))
  const wording = typedSpaces({ fnArray: [OPS.showText, OPS.save, OPS.showSpacedText], argsArray: [[glyphsOf('La scène se passe ici')], null, [glyphsOf('des étapes. Tel phare|éteint')]] })

  it('closes up a loose line and opens a tight one', () => {
    expect(wording('a s c è n e s e p a s s e i c i')).toBe('a scène se passe ici')
    expect(wording('des étapes.Tel phare éteint')).toBe('des étapes. Tel phare éteint')
  })

  it('leaves words it does not find alone', () => {
    expect(wording('un autre texte')).toBe('un autre texte')
  })
})

describe('footnotes', () => {
  const small = (str, x, y, size = 7) => glyphs(str, x, y, size, 'TradeGothicLTStd-Light')
  const items = [
    ...column(['Premièrement le gardien compte les marches', 'et la lumière tombe enfin sur la jetée.'], 31, 100),
    small('1', 31, 140, 4.7), small('Voir le livre imaginaire de Claire Inventée,', 34, 142.5), small('paru aux éditions fictives en 2031.', 31, 151.5),
    ...column(['Deuxièmement la plage reste vide jusqu’au soir', 'et le sable gagne la route sans bruit.'], 31, 240),
    small('Une légende sous la photographie.', 291, 400),
  ]
  const piece = (title, opening, closing) => ({ section: 'Journal', title, film: '', tag: '', authors: [], kind: 'article', pages: [5], titlePage: 5, opening, closing, items: [] })
  const { articles } = segmentCahiersIssue({ toc: [], pages: new Map([[5, readCahiersPage(items, { height: 760 })]]), offset: 0, first: 5, pageCount: 5, reading: { other: [], pieces: [
    piece('Le Phare', 'Premièrement le gardien compte les marches', 'tombe enfin sur la jetée.'), piece('La Plage', 'Deuxièmement la plage reste vide', 'gagne la route sans bruit.'),
  ] } })
  const notes = (index) => articles[index].blocks.flatMap((block) => block.parts).filter((part) => part.type === 'note').map((part) => part.text.replace(/\s+/gu, ' ').trim())

  it('keeps a footnote as small print of the text above it, and no caption', () => {
    expect(notes(0)).toEqual(['1 Voir le livre imaginaire de Claire Inventée, paru aux éditions fictives en 2031.'])
    expect(notes(1)).toEqual([])
  })
})

describe('a scanned page', () => {
  const WIDTH = 1120
  const HEIGHT = 1500
  /** A white page with black boxes [x, y, w, h] in units of the page (560 wide), two pixels each. */
  const picture = (boxes) => {
    const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255)
    for (const [x, y, w, h] of boxes) for (let row = y * 2; row < (y + h) * 2; row += 1) for (let at = x * 2; at < (x + w) * 2; at += 1) data.fill(0, (row * WIDTH + at) * 4, (row * WIDTH + at) * 4 + 3)
    return { data, width: WIDTH, height: HEIGHT }
  }
  /** Lines of text as rows of small strokes, 11 units apart. */
  const textLines = (x, y, count, width = 100) => Array.from({ length: count }, (_, row) => Array.from({ length: Math.floor(width / 4) }, (_, at) => [x + at * 4, y + row * 11, 2, 6])).flat()

  it('finds its columns and leaves the photograph out', () => {
    const regions = textRegions(picture([...textLines(30, 100, 8), ...textLines(150, 100, 8), [300, 80, 200, 200]]))
    expect(regions.map((box) => [Math.round(box.x0 / 2), Math.round(box.y0 / 2)])).toEqual([[30, 100], [150, 100]])
  })

  it('finds a drop cap beside two lines, and not a letter of a title', () => {
    const cap = [30, 100, 8, 17]
    const beside = [...textLines(42, 100, 2, 90), ...textLines(30, 122, 4)]
    expect(dropCaps(picture([cap, ...beside]))).toEqual([{ x0: 60, x1: 75, y0: 200, y1: 233 }])
    expect(dropCaps(picture([[30, 100, 8, 17], [42, 100, 8, 17], [54, 100, 8, 17]]))).toEqual([])
  })

  it('leaves out words photographed with a picture, and keeps a text set on a colour', () => {
    const plain = picture(textLines(30, 100, 8))
    expect(paperTone(plain)).toEqual([252, 252, 252])
    const white = [252, 252, 252]
    const on = (tone, ...list) => list.map((text) => ({ text, tone }))
    const caption = on(white, 'Deux pages du carnet inventé.')
    expect(withoutPictureWords([...on([220, 210, 180], '3. LE PHARE ***', '4. LA PLAGE **', 'janvier'), ...caption], white)).toEqual(caption)
    const boxed = on([220, 210, 180], 'une longue ligne de texte inventé', 'qui se poursuit sur la suivante', 'et encore sur celle d’après.')
    expect(withoutPictureWords(boxed, white)).toEqual(boxed)
  })

  it('puts a drop cap back on its line', () => {
    const line = (text) => [{ text, x: 0.1, y: 0.2, w: 0.2, h: 0.01 }, { text: 'la suite', x: 0.1, y: 0.215, w: 0.2, h: 0.01 }]
    const cap = (text) => [{ text, x: 0.08, y: 0.2, w: 0.015, h: 0.022 }]
    expect(withDropCaps(line('ne caméra avance'), cap('U'))[0].text).toBe('Une caméra avance')
    expect(withDropCaps(line('1 en va ainsi'), cap('I'))[0].text).toBe('Il en va ainsi')
    expect([capLetter('/nventons'), capLetter('« Une'), capLetter('0n')]).toEqual(['I', 'U', 'O'])
  })

  it('tells the bold sans lines, the prose, a caption and the end mark apart', () => {
    const line = (text, y, over = {}) => ({ text, x: 0.06, y, w: text.length * 4 / 560, h: 0.013, ink: 0.15, confidence: 1, block: 0, ...over })
    const items = scanItems([
      line('Qu’avez-vous cherché dans ce décor ?', 0.2, { ink: 0.33 }), line('Une lumière qui ne vient de nulle part. •', 0.22),
      line('Une légende sous la photographie.', 0.5, { block: 1, w: 33 * 3.1 / 560 }),
    ], { width: 1800, height: 2430 })
    expect(items.map((item) => [item.str, /Bembo/u.test(item.font), item.size])).toEqual([
      ['Qu’avez-vous cherché dans ce décor ?', false, 9], ['Une lumière qui ne vient de nulle part. ■', true, 10], ['Une légende sous la photographie.', false, 7],
    ])
  })
})

describe('a page read the way it is printed', () => {
  const LABEL = 'TradeGothicLTStd-BdCn20'
  const BOLD = 'BemboStd-Bold'
  const item = (over) => ({ section: 'Journal', title: 'Le Phare', film: '', tag: '', authors: [], kind: 'article', pages: [5], titlePage: 5, opening: '', closing: '', items: [], ...over })
  const cut = (items, pieces, over = {}) => segmentCahiersIssue({ toc: [], pages: new Map(Object.entries(items).map(([number, list]) => [Number(number), readCahiersPage(list, { height: 760 })])),
    offset: 0, first: 5, pageCount: Math.max(...Object.keys(items)), reading: { other: [], pieces, ...over } }).articles
  const parts = (article) => article.blocks.flatMap((block) => block.parts.map((part) => [part.type, part.text.replace(/\n/gu, ' ').replace(/ +/gu, ' ').trim()]))
  const body = ['Premièrement le gardien compte les marches', 'et la lumière tombe enfin sur la jetée,', 'puis la brume avance jusqu’à la route.']

  it('keeps a line of text that happens to start on « par » and a name', () => {
    const articles = cut({ 5: [
      ...column(['Premièrement les frères sont suivis depuis'], 31, 140), glyphs('Le Phare éteint', 31, 152, 10, 'BemboStd-Italic'),
      glyphs('par Marc Songe (de la maison des Dunes', 31, 164, 10, SERIF), glyphs('mouvantes), et ils rentrent ensemble.', 31, 176, 10, SERIF),
    ] }, [item({ opening: 'Premièrement les frères sont suivis', closing: 'et ils rentrent ensemble.' })])
    expect(parts(articles[0])).toEqual([['text', 'Premièrement les frères sont suivis depuis Le Phare éteint par Marc Songe (de la maison des Dunes mouvantes), et ils rentrent ensemble.']])
  })

  it('gives the introduction printed over an opening picture to the piece of that page', () => {
    const articles = cut({ 5: column(['Longtemps oublié sur son rocher, le phare inventé', 'retrouve cet automne sa lumière et ses gardiens.'], 31, 80, 'TradeGothicLTStd', 10), 6: column([...body, ...body], 31, 140) },
      [item({ pages: [5, 6], opening: 'Premièrement le gardien compte les marches', closing: 'jusqu’à la route.' })])
    expect(parts(articles[0])[0]).toEqual(['standfirst', 'Longtemps oublié sur son rocher, le phare inventé retrouve cet automne sa lumière et ses gardiens.'])
    expect(articles[0].pages).toEqual([5, 6])
  })

  it('sets the initials under a notice apart, and does not run them into the next title', () => {
    const notice = (title, first, x, y) => [glyphs(title, x, y, 10, LABEL), ...column([`${first} raconte une longue traversée sans boussole`, 'et le film garde son secret jusqu’au bout.'], x, y + 12)]
    const articles = cut({ 5: [
      ...notice('Les Dunes de Paul Fictif (2031)', 'Dunes', 31, 100), glyphs('C.-M.S.', 190, 136, 10, BOLD, { w: 28 }),
      ...notice('La Marée de Jeanne Fictive (2030)', 'Marée', 232, 136), glyphs('Marc Songe', 360, 172, 10, BOLD),
    ] }, [item({ title: 'Douze films', kind: 'list' })])
    expect(parts(articles[0]).map(([type, text]) => [type, text.slice(0, 24)])).toEqual([
      ['heading', 'Les Dunes de Paul Fictif'], ['text', 'Dunes raconte une longue'], ['signature', 'C.-M.S.'],
      ['heading', 'La Marée de Jeanne Ficti'], ['text', 'Marée raconte une longue'], ['signature', 'Marc Songe'],
    ])
  })

  it('joins a sentence that goes on in the next column on a name', () => {
    const articles = cut({ 5: [
      ...column(['Premièrement le gardien compte les marches une à une,', 'et la dédicace finale à Paul'], 31, 140),
      glyphs('Le Phare', 260, 60, 26, LABEL), ...column(['Fictif dit assez son amour du large.', 'La brume se lève enfin.'], 291, 140, SERIF, 10.4),
    ] }, [item({ opening: 'Premièrement le gardien compte les marches', closing: 'La brume se lève enfin.' })])
    expect(parts(articles[0]).filter(([type]) => type === 'text').map(([, text]) => text).join(' ¶ ')).toContain('à Paul Fictif dit assez')
  })

  it('takes a short bold line that asks something for an intertitle in an article, and for a question in an interview', () => {
    const page = { 5: [...column(body, 31, 140), glyphs('Vers une lumière commune ?', 31, 188, 9, LABEL), ...column(body, 31, 200)] }
    const types = (kind) => parts(cut(page, [item({ kind, opening: 'Premièrement le gardien', closing: 'jusqu’à la route.' })])[0]).map(([type]) => type)
    expect(types('article')).toEqual(['text', 'heading', 'text'])
    expect(types('interview')).toEqual(['text', 'question', 'text'])
    const told = { 5: ['Enfance', 'Le large', 'Le retour', 'Gardien solitaire ?'].flatMap((title, index) => [glyphs(title, 31, 140 + index * 60, 9, LABEL), ...column(body, 31, 152 + index * 60)]) }
    expect(parts(cut(told, [item({ kind: 'interview', opening: 'Premièrement le gardien', closing: 'jusqu’à la route.' })])[0]).find(([, text]) => text === 'Gardien solitaire ?')).toEqual(['heading', 'Gardien solitaire ?'])
  })

  it('marks the paragraphs of the print, not its lines', () => {
    const articles = cut({ 5: [...column(['Premièrement le gardien compte les marches', 'et la lumière tombe enfin sur la jetée.'], 31, 140),
      glyphs('La brume avance ensuite jusqu’à la route', 41, 164, 10, SERIF), glyphs('et personne ne la voit venir ce soir.', 31, 176, 10, SERIF)] },
    [item({ opening: 'Premièrement le gardien', closing: 'venir ce soir.' })])
    expect(parts(articles[0]).map(([, text]) => text.split(/\s*\u2029\s*/u))).toEqual([[
      'Premièrement le gardien compte les marches et la lumière tombe enfin sur la jetée.', 'La brume avance ensuite jusqu’à la route et personne ne la voit venir ce soir.',
    ]])
  })

  it('takes what a person put right on the page over what was read', () => {
    const pieces = [item({ opening: 'Premièrement le gardien compte les marches', closing: 'jusqu’à la route.' })]
    const corrected = cut({ 5: column(body, 31, 140) }, pieces, { corrections: [
      { page: 5, insert: 'Un chapeau recopié à la main.', type: 'standfirst', before: 'Premièrement' }, { page: 5, from: 'la brume avance', to: 'la brume recule' },
    ] })
    expect(parts(corrected[0])).toEqual([['standfirst', 'Un chapeau recopié à la main.'], ['text', expect.stringContaining('la brume')]])
  })

  it('splits, joins and puts in place what a person marked on the page', () => {
    const pieces = [item({ opening: 'Premièrement le gardien compte les marches', closing: 'jusqu’à la route.' })]
    const corrected = (corrections) => parts(cut({ 5: column(body, 31, 140) }, pieces, { corrections })[0])
    const split = { page: 5, split: 'puis la brume', type: 'quote' }
    expect(corrected([split]).map(([type, text]) => [type, text.split(' ')[0]])).toEqual(expect.arrayContaining([['text', 'Premièrement'], ['quote', 'puis']]))
    expect(corrected([{ ...split, type: 'text' }, { page: 5, starts: 'puis la brume', join: true }])).toHaveLength(1)
    expect(corrected([{ ...split, type: 'heading' }, { page: 5, starts: 'puis la brume', type: 'signature', late: true }]).map(([type]) => type)).toContain('signature')
  })

  it('takes a page laid out as a table or a poster from the record alone', () => {
    const articles = cut({ 5: column(body, 31, 140) }, [item({ title: 'Le Conseil inventé', kind: 'list' })], { corrections: [
      { page: 5, piece: 'Le Conseil inventé', parts: [{ type: 'heading', text: 'Dix avis' }, { type: 'text', text: 'Les Dunes (Paul Fictif) : Marc Songe ★★\nLa Marée (Jeanne Fictive) : Léa Supposée ●' }] },
    ] })
    expect(parts(articles[0])[0]).toEqual(['heading', 'Dix avis'])
    expect(parts(articles[0])[1][1].split(/\s*\u2029\s*/u)).toEqual(['Les Dunes (Paul Fictif) : Marc Songe ★★', 'La Marée (Jeanne Fictive) : Léa Supposée ●'])
  })

  it('keeps an introduction that names the same people as the line under the title', () => {
    const intro = 'Le nouveau film de Nora Prétendue, montré cet automne au festival des Dunes, suit un gardien que la mer isole et que la ville oublie peu à peu.'
    const articles = cut({ 5: column(body, 31, 200) }, [item({ title: 'La Marée', film: 'La Marée de Nora Prétendue', section: 'Ressorties / DVD / Livres', opening: 'Premièrement le gardien compte les marches', closing: 'jusqu’à la route.' })],
      { corrections: [{ page: 5, insert: intro, type: 'standfirst', before: 'Premièrement' }] })
    expect(parts(articles[0])).toContainEqual(['note', 'La Marée de Nora Prétendue'])
    expect(parts(articles[0])).toContainEqual(['standfirst', intro])
  })

  it('sets who sells a disc apart from the introduction', () => {
    const articles = cut({ 5: column(body, 31, 200) }, [item({ opening: 'Premièrement le gardien compte les marches', closing: 'jusqu’à la route.' })],
      { corrections: [{ page: 5, insert: 'Version restaurée en salles le 6 mai.', type: 'text', before: 'Premièrement' }] })
    expect(parts(articles[0]).map(([type]) => type)).toEqual(['text', 'text'])
    const noted = cut({ 5: [glyphs('Version restaurée en salles le 6 mai.', 31, 170, 8.5, 'TradeGothicLTStd-Cn18'), ...column(body, 31, 200)] }, [item({ opening: 'Premièrement le gardien compte les marches', closing: 'jusqu’à la route.' })])
    expect(parts(noted[0]).filter(([type]) => type === 'standfirst')).toEqual([])
  })

  it('keeps who plays in a series, and where it is shown, with its notice', () => {
    const sheet = ['Pays imaginaire, 2031. Avec Léa Supposée,', 'Marc Songe. 6 épisodes de 40 minutes.', 'Diffusion sur Phare+.'].map((line, index) => glyphs(line, 31, 152 + index * 11, 8.5, LABEL))
    const [article] = cut({ 5: [glyphs('La Marée', 31, 130, 14, LABEL), ...sheet, ...column(body, 31, 200)] }, [item({ title: 'La Marée', opening: 'Premièrement le gardien', closing: 'jusqu’à la route.' })])
    expect(article.credits.join(' ')).toContain('Diffusion sur Phare+')
    expect(JSON.stringify(parts(article))).not.toContain('Diffusion')
  })

  it('gives a film sheet to the review of that film, not to the one beside it', () => {
    const sheet = ['LA MARÉE (THE TIDE)', 'Pays imaginaire, 2031', 'Réalisation Jeanne Fictive', 'Scénario Paul Fictif', 'Durée 1h40', 'Sortie 6 mai'].map((line, index) => glyphs(line, 31, 300 + index * 11, 8, 'TradeGothicLTStd-Cn18'))
    const other = ['Ensuite les dunes gagnent sur la ville', 'et personne ne songe encore à partir,', 'car le sable étouffe toutes les voix. ■']
    const articles = cut({ 5: [...column(body, 31, 140), ...sheet, ...column(other, 291, 140)] }, [
      item({ title: 'Eaux basses', film: 'La Marée de Jeanne Fictive', kind: 'review', section: 'Cahier critique', opening: 'Premièrement le gardien', closing: 'jusqu’à la route.' }),
      item({ title: 'Grains', film: 'Les Dunes de Paul Fictif', kind: 'review', section: 'Cahier critique', opening: 'Ensuite les dunes gagnent', closing: 'toutes les voix.' }),
    ])
    expect(articles.map((article) => article.credits.join(' ').slice(0, 8))).toEqual(['LA MARÉE', ''])
  })

  it('says first who is interviewed', () => {
    const [article] = cut({ 5: [glyphs('Le Phare', 31, 100, 26, LABEL), glyphs('Entretien avec Jeanne Fictive', 31, 120, 16, LABEL), ...column(body, 31, 160)] },
      [item({ subtitle: 'Entretien avec Jeanne Fictive', opening: 'Premièrement le gardien', closing: 'jusqu’à la route.' })])
    expect(parts(article).filter(([, text]) => text.startsWith('Entretien'))).toEqual([['standfirst', 'Entretien avec Jeanne Fictive']])
    expect(parts(article)[0][0]).toBe('standfirst')
  })

  it('does not let the dates of the film club take the end of an interview on the same page', () => {
    const articles = cut({ 5: [
      ...column(body, 31, 140),
      glyphs('PRÉSENTATIONS ET DÉBATS', 31, 420, 26, LABEL), glyphs('Le 6 mai à 20h au Cinéma du Port', 31, 450, 8.5, LABEL), glyphs('Claire Inventée présente son film.', 31, 461, 8.5, 'TradeGothicLTStd-Cn18'),
    ] }, [item({ opening: 'Premièrement le gardien', closing: 'jusqu’à la route.' }), item({ section: 'Avec les Cahiers', title: 'Présentations et débats', kind: 'rubrique' })])
    expect(articles.map((article) => parts(article).map(([type]) => type))).toEqual([['text'], ['heading', 'text']])
    expect(parts(articles[0])[0][1]).toMatch(/jusqu’à la route\.$/u)
  })
})

describe('what the recognition of a scan gets wrong', () => {
  it('takes each line from the reading closest to the others', () => {
    const line = (text) => [{ text, x: 0.1, y: 0.2, w: 0.3, h: 0.01 }]
    expect(agreedLines([line('Il dit « non » et part'), line('Il dit « non i et part'), line('Il dit « non » et part')]).map((one) => one.text)).toEqual(['Il dit « non » et part'])
    expect(agreedLines([line('Une trace'), [], []])).toEqual([])
  })

  it('spaces and accents the French way', () => {
    expect(recognisedText('Qui vient?')).toBe('Qui vient ?')
    expect(recognisedText('l’Etat au XXI siècle')).toBe('l’État au XXIe siècle')
    expect(recognisedText('A travers la brume')).toBe('À travers la brume')
  })

  it('writes centuries and quotation marks the French way', () => {
    expect(printedText('« bonsoir »')).toMatch(/^«\sbonsoir\s»$/u)
    expect(printedText('«bonsoir»')).toMatch(/^«\sbonsoir\s»$/u)
    expect(printedText('la iiie République')).toBe('la IIIe République')
  })

  it('reads a line with the text above and below it as text', () => {
    const line = (str, y, over = {}) => ({ str, x: 31, y, w: 200, size: 10, font: 'Bembo', eol: true, ...over })
    const settled = settleScan([line('la lumière tombe sur', 100), line('une ligne prise pour une légende', 111, { font: 'TradeGothic', size: 7 }), line('la jetée déserte.', 122)])
    expect(settled.map((item) => item.size)).toEqual([10, 10, 10])
  })
})
