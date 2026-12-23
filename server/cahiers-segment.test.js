import { describe, expect, it } from 'vitest'
import { parseCahiersToc, tocAuthor, tocLineTitle } from './cahiers-toc.mjs'
import { matchKey, readCahiersPage, segmentCahiersIssue, titleLikeness } from './cahiers-segment.mjs'

// Every title, name and sentence below is invented; the geometry (sizes, faces, margins) is the magazine's.
const SANS = 'TradeGothicLTStd-BdCn20'
const SANS_ITALIC = 'TradeGothicLTStd-BdCn20Obl'
const SERIF = 'BemboStd'
const SERIF_ITALIC = 'BemboStd-Italic'
const SHEET = 'TradeGothicLTStd-Cn18'
const HEIGHT = 760

const glyphs = (str, x, y, size, font, extra = {}) => ({ str, x, y, w: str.length * size * 0.45, size, font, rotated: false, eol: false, ...extra })
/** Lines of one column, one glyph run per line, 12 points apart. */
const column = (lines, x, y, font = SERIF, size = 10) => lines.map((line, index) => glyphs(line, x, y + index * 12, size, font, { eol: true }))
const furniture = (section, folio) => [
  glyphs(section, 246, 25, 8, 'TradeGothicLTStd-Bold'),
  glyphs(String(folio), 31, 742, 6.5, 'TradeGothicLTStd-Bold'),
  glyphs('MOIS 2031', 460, 743, 6.5, 'TradeGothicLTStd'),
]

describe('the contents page', () => {
  const tocItems = [
    glyphs('MOIS 2031 / Nº 999', 42, 45, 13, SANS),
    glyphs('Couverture : une image inventée', 42, 85, 7, 'TradeGothicLTStd'),
    // Left column.
    glyphs('8', 50, 153, 8.5, SANS), glyphs('Événement', 59, 153, 11, SANS),
    glyphs('Dossier inventé', 59, 164, 8.5, SANS),
    glyphs('8', 50, 176, 8.5, SANS), glyphs('Le palmarès de l’équipe', 59, 176, 8.5, SANS),
    glyphs('14', 46, 187, 8.5, SANS), glyphs('Lumière par la bande', 59, 187, 8.5, SANS), glyphs('par Claire Inventée', 160, 187, 9, SERIF),
    glyphs('26', 46, 210, 8.5, SANS), glyphs('Films du mois', 59, 210, 11, SANS),
    glyphs('Les Rives imaginaires', 59, 221, 8.5, SANS_ITALIC), glyphs('de Paul Fictif', 150, 221, 8.5, SANS),
    glyphs('28', 46, 232, 8.5, SANS), glyphs('À hauteur d’eau', 59, 232, 8.5, SANS), glyphs('par Léa Supposée', 130, 232, 9, SERIF),
    glyphs('30', 46, 243, 8.5, SANS), glyphs('Une affaire de courant', 59, 243, 8.5, SANS),
    glyphs('Entretien avec Paul Fictif', 59, 254, 9, SERIF),
    glyphs('36', 46, 265, 8.5, SANS), glyphs('Minuit moins une', 59, 265, 8.5, SANS_ITALIC), glyphs('de Nora Prétendue', 130, 265, 8.5, SANS),
    glyphs('38', 46, 276, 8.5, SANS), glyphs('Le renoncement', 59, 276, 8.5, SANS), glyphs('par Léa Supposée', 125, 276, 9, SERIF),
    glyphs('Portrait d’un inconnu', 59, 287, 8.5, SANS), glyphs('Entretien avec Nora Prétendue', 150, 287, 9, SERIF),
    glyphs('42', 46, 310, 8.5, SANS), glyphs('Cahier critique', 59, 310, 11, SANS),
    glyphs('42', 46, 321, 8.5, SANS), glyphs('La Marée basse', 59, 321, 8.5, SANS_ITALIC), glyphs('de Jeanne Fictive', 125, 321, 9, SERIF),
    glyphs('66', 46, 332, 8.5, SANS), glyphs('Notes sur d’autres films', 59, 332, 8.5, SANS),
    // Right column.
    glyphs('Une image inventée (2031).', 292, 368, 7, 'TradeGothicLTStd'),
    glyphs('94', 294, 402, 8.5, SANS), glyphs('5', 309, 402, 11, SANS), glyphs('e', 314.5, 399, 6.4, SANS), glyphs('Prix du faux', 320, 402, 11, SANS),
    glyphs('96', 294, 425, 8.5, SANS), glyphs('Archives', 309, 425, 11, SANS),
    glyphs('96', 294, 436, 8.5, SANS), glyphs('Comptes d’automne', 309, 436, 8.5, SANS), glyphs('par Marc Songe', 395, 436, 9, SERIF),
    glyphs('APPEL', 306, 668, 9, SANS),
    glyphs('Un encadré qui ne fait pas partie du sommaire.', 306, 680, 7, 'TradeGothicLTStd'),
  ]
  const { entries } = parseCahiersToc(tocItems, { pageCount: 100 })
  const line = (title) => entries.find((entry) => entry.title === title)

  it('reads sections, their page and the pieces under them', () => {
    expect(entries.filter((entry) => entry.kind === 'section').map((entry) => [entry.section, entry.page])).toEqual([
      ['Événement', 8], ['Films du mois', 26], ['Cahier critique', 42], ['5e Prix du faux', 94], ['Archives', 96],
    ])
    expect(line('Le palmarès de l’équipe')).toMatchObject({ kind: 'entry', section: 'Événement', page: 8, tail: '', author: '', group: 'Dossier inventé' })
  })

  it('separates the title from what follows it and takes the author from « par »', () => {
    expect(line('Lumière par la bande')).toMatchObject({ page: 14, tail: 'par Claire Inventée', author: 'Claire Inventée' })
    expect(line('La Marée basse')).toMatchObject({ page: 42, tail: 'de Jeanne Fictive', author: '' })
    expect(line('Une affaire de courant')).toMatchObject({ page: 30, tail: 'Entretien avec Paul Fictif' })
    expect(tocLineTitle(line('Lumière par la bande'))).toBe('Lumière par la bande')
    expect(tocLineTitle(line('La Marée basse'))).toBe('La Marée basse de Jeanne Fictive')
    expect(tocAuthor('Entretien avec Paul Fictif')).toBe('')
  })

  it('keeps a film heading apart from the pieces about the film, with or without a page number', () => {
    expect(line('Les Rives imaginaires de Paul Fictif')).toMatchObject({ kind: 'group' })
    expect(line('Les Rives imaginaires de Paul Fictif').page).toBeUndefined()
    expect(line('Minuit moins une de Nora Prétendue')).toMatchObject({ kind: 'group', page: 36 })
    expect(line('À hauteur d’eau').group).toBe('Les Rives imaginaires de Paul Fictif')
    expect(line('Le renoncement').group).toBe('Minuit moins une de Nora Prétendue')
  })

  it('lists a piece the magazine prints without a page number', () => {
    expect(line('Portrait d’un inconnu')).toMatchObject({ kind: 'entry', tail: 'Entretien avec Nora Prétendue', group: 'Minuit moins une de Nora Prétendue' })
    expect(line('Portrait d’un inconnu').page).toBeUndefined()
  })

  it('leaves out the cover caption, the photo caption and the boxed notice', () => {
    const everything = entries.map((entry) => `${entry.title} ${entry.tail}`).join(' ')
    expect(everything).not.toMatch(/Couverture|image inventée|APPEL|encadré/u)
  })
})

describe('matching a title of the contents to a page', () => {
  it('ignores accents, case, punctuation and the letters a ligature loses', () => {
    expect(matchKey('Les Cœurs affamés')).toBe(matchKey('LES CŒURS AFAMÉS'))
    expect(titleLikeness('À hauteur d’eau', 'À HAUTEUR D’EAU')).toBe(1)
    expect(titleLikeness('La Marée basse', 'Le Grand Large')).toBeLessThan(0.72)
  })
})

describe('a page sorted into its parts', () => {
  const page = readCahiersPage([
    ...furniture('CAHIER CRITIQUE', 44),
    glyphs('La Marée basse', 103, 62, 14, SERIF_ITALIC), glyphs('de Jeanne Fictive', 200, 62, 14, SERIF),
    glyphs('Sans se mouiller', 196, 106, 32, SANS),
    glyphs('par Marc Songe', 252, 130, 12, SANS),
    glyphs('L', 30, 176, 23.3, SANS),
    ...column(['a mer se retire et le film avec', 'elle, sans un mot de trop. ■'], 44, 164),
    ...column(['LA MARÉE BASSE', 'Réalisation Jeanne Fictive', 'Durée 1h31', 'Sortie 4 mars'], 31, 600, SHEET, 8),
    glyphs('© STUDIO INVENTÉ', 536, 300, 4, 'TradeGothicLTStd-Light', { rotated: true }),
    glyphs('Une légende sous la photographie.', 292, 368, 7, 'TradeGothicLTStd'),
  ], { height: HEIGHT })

  it('takes the running head and the folio out of the text', () => {
    expect(page.head).toBe('CAHIER CRITIQUE')
    expect(page.folio).toBe(44)
    expect(page.runs.map((run) => run.text).join(' ')).not.toMatch(/CAHIER CRITIQUE|MOIS 2031|44/u)
  })

  it('keeps titles and the byline apart from the prose', () => {
    expect(page.display.map((block) => block.text)).toEqual(['La Marée basse de Jeanne Fictive', 'Sans se mouiller'])
    expect(page.bylines.map((byline) => byline.name)).toEqual(['Marc Songe'])
  })

  it('reads the prose as one story that opens on its drop cap and closes on the end mark', () => {
    const [story, sheet] = page.runs
    expect(story.dropCap).toBe(true)
    expect(story.endMark).toBe(true)
    expect(story.text.replace(/\s+/gu, ' ')).toBe('La mer se retire et le film avec elle, sans un mot de trop. ■ ')
    expect(sheet.sheet).toBe(true)
  })

  it('drops photo credits and captions', () => {
    expect(page.runs.map((run) => run.text).join(' ')).not.toMatch(/STUDIO|légende/u)
  })
})

describe('an issue cut by its contents page', () => {
  const toc = [
    { kind: 'section', section: 'Films du mois', title: 'Films du mois', tail: '', author: '', page: 6 },
    { kind: 'group', section: 'Films du mois', title: 'Les Rives imaginaires de Paul Fictif', tail: '', author: '' },
    { kind: 'entry', section: 'Films du mois', group: 'Les Rives imaginaires de Paul Fictif', page: 8, title: 'À hauteur d’eau', tail: 'par Léa Supposée', author: 'Léa Supposée' },
    { kind: 'section', section: 'Cahier critique', title: 'Cahier critique', tail: '', author: '', page: 10 },
    { kind: 'entry', section: 'Cahier critique', page: 10, title: 'La Marée basse', tail: 'de Jeanne Fictive', author: '' },
    // The magazine prints 12; the title stands on page 11.
    { kind: 'entry', section: 'Cahier critique', page: 12, title: 'Le Grand Large', tail: 'de Hugo Rêvé', author: '' },
    { kind: 'entry', section: 'Cahier critique', page: 13, title: 'Un titre introuvable', tail: 'de Personne', author: '' },
    { kind: 'entry', section: 'Cahier critique', title: 'Sans page ni trace', tail: 'Entretien avec Personne', author: '' },
    { kind: 'section', section: 'Événement', title: 'Événement', tail: '', author: '', page: 14 },
    { kind: 'entry', section: 'Événement', page: 14, title: 'Le palmarès de l’équipe', tail: '', author: '' },
  ]
  const ranking = Array.from({ length: 12 }, (_, index) => [
    glyphs(String((index % 10) + 1), 31, 100 + index * 12, 9, SANS, { eol: false }),
    glyphs(`Film inventé numéro ${index}`, 45, 100 + index * 12, 8.5, SANS, { eol: true }),
  ]).flat()
  const pages = new Map([
    [4, []],
    [5, [
      glyphs('ÉDITORIAL', 343, 25, 8, 'TradeGothicLTStd-Bold'), glyphs('5', 522, 742, 6.5, SANS),
      glyphs('Une saison de plus', 216, 78, 30, SANS), glyphs('par Marc Songe', 216, 108, 10, SANS),
      glyphs('V', 194, 152, 23.3, SANS),
      ...column([
        'oici un éditorial inventé pour le besoin de ce test, écrit en phrases simples', 'qui ne viennent d’aucune revue et qui parlent de salles vides et pleines,',
        'de spectateurs patients, de films attendus, de projections tardives et de', 'débats sans fin sur ce que voir veut dire quand la lumière revient dans', 'la salle et que chacun cherche ses mots avant de sortir dans la rue. ■',
      ], 208, 142),
      ...Array.from({ length: 22 }, (_, index) => glyphs(`ligne ${index} du même éditorial, toujours inventée, pour faire nombre et rien d’autre ici`, 208, 220 + index * 12, 10, SERIF, { eol: true })),
    ]],
    // A double-page picture: the film's name in display type, a caption, nothing to read.
    [6, [glyphs('FILMS DU MOIS', 40, 600, 60, SANS, { rotated: true }), glyphs('Une légende.', 100, 700, 7, SANS)]],
    [7, []],
    [8, [
      ...furniture('FILMS DU MOIS', 8),
      glyphs('Les Rives imaginaires', 135, 380, 40, SANS_ITALIC), glyphs('de Paul Fictif', 200, 410, 25, SANS),
      glyphs('À HAUTEUR D’EAU', 166, 516, 30, SANS), glyphs('par Léa Supposée', 235, 539, 12, SANS),
      glyphs('E', 30, 607, 23.3, SANS),
      ...column(['ntre deux berges le film avance', 'sans se presser vers la mer.'], 44, 595),
    ]],
    [9, [...furniture('FILMS DU MOIS', 9), ...column(['Il arrive enfin, et tout le monde', 'descend du bateau. ■'], 31, 62)]],
    [10, [
      ...furniture('CAHIER CRITIQUE', 10),
      glyphs('La Marée basse', 103, 62, 14, SERIF_ITALIC), glyphs('de Jeanne Fictive', 200, 62, 14, SERIF),
      glyphs('Sans se mouiller', 196, 106, 32, SANS), glyphs('par Marc Songe', 252, 130, 12, SANS),
      glyphs('L', 30, 176, 23.3, SANS),
      ...column(['a mer se retire et le film avec', 'elle, sans un mot de trop, puis'], 44, 164),
    ]],
    // The next review's text comes first in the content stream, as in the magazine's files: the close of
    // the review before it stands in the left column, beside the new title.
    [11, [
      ...furniture('CAHIER CRITIQUE', 11),
      glyphs('A', 201, 448, 23.3, SANS),
      ...column(['u large rien ne bouge, sinon', 'la caméra qui tangue un peu. ■'], 214, 437),
      ...column(['elle revient comme si de rien', 'n’était, et le film s’achève. ■'], 31, 62),
      ...column(['LA MARÉE BASSE', 'Réalisation Jeanne Fictive', 'Durée 1h31', 'Sortie 4 mars'], 31, 561, SHEET, 8),
      glyphs('Le Grand Large', 243, 312, 14, SERIF_ITALIC), glyphs('de Hugo Rêvé', 332, 312, 14, SERIF),
      glyphs('Calme plat', 233, 355, 32, SANS), glyphs('par Claire Inventée', 320, 380, 12, SANS),
    ]],
    [12, [glyphs('UNE RÉCLAME', 100, 300, 40, SANS), ...column(['Achetez ceci.'], 100, 400, SANS, 9)]],
    [13, []],
    [14, [...furniture('TOP 10', 14), ...ranking, ...ranking.map((item) => ({ ...item, x: item.x + 250 }))]],
  ].map(([number, items]) => [number, readCahiersPage(items, { height: HEIGHT })]))
  const { articles, check } = segmentCahiersIssue({ toc, pages, first: 4, pageCount: 14 })
  const piece = (title) => articles.find((article) => article.tocTitle === title || article.title === title)
  const textOf = (article) => article.blocks.flatMap((block) => block.parts.map((part) => part.text)).join(' ').replace(/\s+/gu, ' ')

  it('makes one piece of the editorial, which the contents does not list', () => {
    expect(piece('Une saison de plus')).toMatchObject({ section: 'Éditorial', author: 'Marc Songe', authorSource: 'page', pages: [5], front: true })
    expect(check.frontMatter).toEqual([{ title: 'Une saison de plus', page: 5 }])
  })

  it('gives the opening double page of a film to the first piece about it', () => {
    expect(piece('À hauteur d’eau')).toMatchObject({ pages: [6, 7, 8, 9], startPage: 8, author: 'Léa Supposée', authorSource: 'sommaire', endMark: true })
    expect(textOf(piece('À hauteur d’eau'))).toBe('Entre deux berges le film avance sans se presser vers la mer. Il arrive enfin, et tout le monde descend du bateau. ■ ')
  })

  it('divides a page two reviews share at the end mark, whatever the order of the content stream', () => {
    const first = piece('La Marée basse')
    const second = piece('Le Grand Large')
    expect(first.pages).toEqual([10, 11])
    expect(textOf(first)).toBe('La mer se retire et le film avec elle, sans un mot de trop, puis elle revient comme si de rien n’était, et le film s’achève. ■ ')
    expect(second.pages).toEqual([11])
    expect(textOf(second)).toBe('Au large rien ne bouge, sinon la caméra qui tangue un peu. ■ ')
  })

  it('takes the reviewer from the byline, the headline from the page, and keeps the film sheet out of the text', () => {
    expect(piece('La Marée basse')).toMatchObject({ title: 'La Marée basse de Jeanne Fictive', headline: 'Sans se mouiller', author: 'Marc Songe', authorSource: 'page' })
    expect(piece('La Marée basse').credits.join(' ')).toMatch(/Réalisation Jeanne Fictive/u)
    expect(textOf(piece('La Marée basse'))).not.toMatch(/Réalisation|Durée/u)
    expect(piece('Le Grand Large')).toMatchObject({ headline: 'Calme plat', author: 'Claire Inventée' })
  })

  it('reports a title found on another page than the contents prints', () => {
    expect(check.pageDiffers).toEqual([{ title: 'Le Grand Large', tocPage: 12, foundPage: 11 }])
  })

  it('does not guess where a title it cannot find starts', () => {
    expect(piece('Un titre introuvable')).toBeUndefined()
    expect(piece('Sans page ni trace')).toBeUndefined()
    expect(check.notLocated.map((entry) => entry.title)).toEqual(expect.arrayContaining(['Un titre introuvable', 'Sans page ni trace']))
    // The page the contents gives for the first is empty, and the second has no page at all.
    expect(check.withoutText.map((entry) => entry.title)).toEqual(['Un titre introuvable'])
    expect(check.notLocated.find((entry) => entry.title === 'Sans page ni trace').reason).toMatch(/未切出/u)
  })

  it('marks a page of rankings as a list, not as prose', () => {
    expect(piece('Le palmarès de l’équipe')).toMatchObject({ kind: 'list', located: false, pages: [14] })
    // Its title is not on the page: it starts at the top of the page the contents gives, and the table says so.
    expect(check.notLocated.find((entry) => entry.title === 'Le palmarès de l’équipe')).toMatchObject({ tocPage: 14 })
  })

  it('lists the pages no piece covers', () => {
    expect(check.uncovered.map((entry) => entry.page)).toEqual([4, 12, 13])
    expect(articles.flatMap((article) => article.blocks.flatMap((block) => block.parts.map((part) => part.text))).join(' ')).not.toMatch(/Achetez/u)
  })
})

describe('what a piece is made of, and where it starts and stops', () => {
  const PLAIN = 'TradeGothicLTStd'
  const BOLD = 'BemboStd-Bold'
  const filler = (count, about) => Array.from({ length: count }, (_, index) => `la phrase inventée numéro ${index} sur ${about} avance sans hâte,`)
  const toc = [
    { kind: 'section', section: 'Journal', title: 'Journal', tail: '', author: '', page: 4 },
    { kind: 'entry', section: 'Journal', page: 4, title: 'Parler bas', tail: 'Entretien avec Nora Prétendue', author: '' },
    { kind: 'section', section: 'Livres', title: 'Livres', tail: '', author: '', page: 5 },
    { kind: 'entry', section: 'Livres', page: 5, title: 'Le Phare éteint', tail: 'de Paul Fictif', author: '' },
    { kind: 'entry', section: 'Livres', page: 6, title: 'Les Dunes', tail: 'de Jeanne Fictive', author: '' },
    { kind: 'entry', section: 'Livres', page: 7, title: 'Trois colonnes', tail: 'par Marc Songe', author: 'Marc Songe' },
    { kind: 'entry', section: 'Livres', page: 9, title: 'Sans fin', tail: 'par Léa Supposée', author: 'Léa Supposée' },
  ]
  const sheets = new Map([
    [4, { images: [[364, 400, 530, 600]], items: [
      ...furniture('JOURNAL', 4),
      glyphs('Parler bas', 31, 80, 30, SANS),
      // The standfirst stands in the right-hand column, far from the first line of the text.
      ...column(['RENCONTRE. Une cinéaste inventée raconte comment elle', 'tourne sans jamais hausser la voix, ni sur le plateau ni ailleurs.'], 364, 120, PLAIN, 10),
      glyphs('O', 30, 176, 23.3, SANS),
      ...column(['n ne l’entend presque pas, et pourtant', 'tout le monde se tait quand elle arrive.'], 44, 164),
      ...column(['Pourquoi tourner si bas ?'], 31, 200, SANS, 8.5),
      ...column(['« Parce que le bruit fatigue les images.', 'Je préfère attendre que la salle se calme. »'], 31, 212),
      glyphs('« Je chuchote, donc on m’écoute. »', 197, 140, 16, SERIF_ITALIC),
      ...column(['Et les acteurs, vous suivent-ils ?'], 197, 180, SANS, 8.5),
      ...column(['« Ils finissent par parler comme moi.', 'C’est contagieux, et c’est tant mieux. »'], 197, 192),
      glyphs('Claire Inventée', 280, 216, 10, BOLD, { eol: true }),
      ...column(['Propos recueillis à Lyon,', 'le 3 mars.'], 197, 240, SERIF_ITALIC),
      glyphs('Parler bas sort en salles le 4 mars.', 364, 700, 8, PLAIN, { eol: true }),
      // Words of a poster reproduced on the page, and the caption under it.
      glyphs('AU CINÉMA LE 4 MARS', 380, 420, 9, SANS, { eol: true }),
      glyphs('Une légende sous l’affiche.', 364, 612, 7, PLAIN),
    ] }],
    [5, { items: [
      ...furniture('LIVRES', 5),
      glyphs('Le Phare éteint', 31, 60, 14, SANS),
      ...column(['de Paul Fictif', 'Éditions du Vent, 2031.'], 31, 78, PLAIN, 11),
      ...column(['Chaque soir le gardien du phare compte', 'les marches, et chaque soir le gardien monte'], 31, 110),
    ] }],
    // The second column comes first in the content stream. The first column opens on the last lines of the
    // piece before, above the title of the next one, which then runs on at the top of the second column.
    [6, { items: [
      ...furniture('LIVRES', 6),
      ...column(['le sable vers la route. Rien d’autre.'], 197, 62),
      glyphs('Léa Supposée', 290, 74, 10, BOLD, { eol: true }),
      ...column(['encore une fois, puis il redescend.'], 31, 62),
      glyphs('Marc Songe', 130, 74, 10, BOLD, { eol: true }),
      glyphs('Les Dunes', 31, 300, 14, SANS),
      ...column(['de Jeanne Fictive', 'Éditions du Vent, 2031.'], 31, 318, PLAIN, 11),
      ...column(['Sur la plage personne ne marche,', 'et tout l’après-midi le vent pousse'], 31, 350),
    ] }],
    // Three columns set in two frames: the middle one first in the stream, then the first and the third as one.
    [7, { items: [
      ...furniture('LIVRES', 7),
      glyphs('Trois colonnes', 31, 80, 30, SANS),
      ...column([...filler(20, 'la deuxième colonne'), 'et la deuxième colonne passe à la suivante,'], 197, 140),
      glyphs('D', 17, 152, 23.3, SANS),
      ...column(['ans la première colonne tout commence,', ...filler(20, 'la première colonne')], 31, 140),
      ...column([...filler(6, 'la troisième colonne'), 'et la troisième colonne ferme la marche. ■'], 364, 140),
    ] }],
    // No running head, nothing in the text face: an order form after a piece that has closed.
    [8, { items: column(['Abonnez-vous dès maintenant et recevez chaque mois la revue chez vous,', 'avec un cadeau inventé pour l’occasion, une réduction sur les anciens numéros,',
      'un accès aux archives en ligne, des invitations à des projections qui n’existent pas,', 'et la satisfaction de soutenir une publication imaginaire.'], 60, 200, PLAIN, 10) }],
    [9, { items: [
      ...furniture('LIVRES', 9),
      glyphs('Sans fin', 31, 80, 30, SANS),
      glyphs('C', 17, 152, 23.3, SANS),
      ...column(['ette fois le texte commence bien,', ...filler(24, 'un texte coupé'), 'mais il s’arrête au milieu d’une'], 31, 140),
    ] }],
  ].map(([number, { items, images }]) => [number, readCahiersPage(items, { height: HEIGHT, images })]))
  const { articles, check } = segmentCahiersIssue({ toc, pages: sheets, first: 4, pageCount: 9 })
  const piece = (title) => articles.find((article) => article.tocTitle === title)
  const parts = (title) => piece(title).blocks.flatMap((block) => block.parts)
  const running = (title) => parts(title).filter((part) => part.type === 'text' || part.type === 'question').map((part) => part.text).join(' ').replace(/\s+/gu, ' ').trim()

  it('says what each story of a piece is, in the order it is read', () => {
    expect(parts('Parler bas').map((part) => part.type)).toEqual(['standfirst', 'quote', 'text', 'question', 'text', 'question', 'text', 'signature', 'note', 'note'])
    expect(parts('Parler bas')[0].text).toMatch(/^RENCONTRE\. Une cinéaste inventée/u)
    expect(parts('Parler bas').find((part) => part.type === 'quote').text).toBe('« Je chuchote, donc on m’écoute. »')
    expect(parts('Parler bas').find((part) => part.type === 'signature').text).toBe('Claire Inventée')
    expect(parts('Parler bas').filter((part) => part.type === 'note').map((part) => part.text.replace(/\s+/gu, ' ').trim())).toEqual(['Propos recueillis à Lyon, le 3 mars.', 'Parler bas sort en salles le 4 mars.'])
  })

  it('keeps the running text free of everything set apart from it', () => {
    expect(running('Parler bas')).toBe('On ne l’entend presque pas, et pourtant tout le monde se tait quand elle arrive. Pourquoi tourner si bas ? « Parce que le bruit fatigue les images. Je préfère attendre que la salle se calme. » Et les acteurs, vous suivent-ils ? « Ils finissent par parler comme moi. C’est contagieux, et c’est tant mieux. »')
  })

  it('leaves words printed on a picture out of every piece, and counts them', () => {
    expect(parts('Parler bas').map((part) => part.text).join(' ')).not.toMatch(/AU CINÉMA|légende/u)
    expect(check.pictureText).toEqual([{ page: 4, words: 5 }])
  })

  it('gives the last lines above a title to the piece before, and the top of the next column to the new one', () => {
    expect(running('Le Phare éteint')).toBe('Chaque soir le gardien du phare compte les marches, et chaque soir le gardien monte encore une fois, puis il redescend.')
    expect(piece('Le Phare éteint')).toMatchObject({ pages: [5, 6], author: 'Marc Songe', authorSource: 'signature' })
    expect(running('Les Dunes')).toBe('Sur la plage personne ne marche, et tout l’après-midi le vent pousse le sable vers la route. Rien d’autre.')
    expect(piece('Les Dunes')).toMatchObject({ pages: [6], author: 'Léa Supposée' })
    // The reference under each title (author, publisher) is not part of the text.
    expect(parts('Les Dunes')[0]).toMatchObject({ type: 'standfirst' })
  })

  it('reads a column that stands between two columns of the same frame in its place', () => {
    const text = running('Trois colonnes')
    expect(text).toMatch(/^Dans la première colonne tout commence,/u)
    expect(text.indexOf('la première colonne avance')).toBeLessThan(text.indexOf('la deuxième colonne avance'))
    expect(text.indexOf('et la deuxième colonne passe à la suivante,')).toBeLessThan(text.indexOf('la troisième colonne avance'))
    expect(text).toMatch(/et la troisième colonne ferme la marche\. ■$/u)
  })

  it('does not hang an order form on the piece that closed before it', () => {
    expect(piece('Trois colonnes').pages).toEqual([7])
    expect(check.uncovered.find((entry) => entry.page === 8)).toMatchObject({ reason: expect.stringMatching(/广告/u) })
  })

  it('reports whether a piece opens and closes cleanly', () => {
    expect(piece('Trois colonnes').edges).toEqual({ start: '', end: '' })
    expect(check.roughEdges).toEqual([{ title: 'Sans fin', page: 9, start: '', end: '最后一段没有停在句末' }])
    expect(check.cleanEdges).toBe(1)
  })
})
