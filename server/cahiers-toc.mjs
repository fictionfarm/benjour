// The printed contents page (« sommaire ») of an issue of Cahiers du cinéma, read from the positions,
// sizes and fonts of its glyph runs. It gives the list of pieces: section, title, what follows the title
// (« par … », « de … », « Entretien avec … ») and the page the magazine prints for it.
//
// The contents page is the list of record, not the measure of where a piece starts: it leaves out the
// editorial and the letters, names a column (« Notes sur d’autres films ») rather than its pieces, and
// sometimes prints a page number against the wrong line. cahiers-segment.mjs finds each title on the
// pages themselves and reports where the two disagree.
//
// An item is { str, x, y, size, font, rotated }: x and y in PDF points, y measured from the top of the
// page to the baseline. Nothing here reads a PDF.

const rounded = (value, step) => Math.round(value / step) * step
const isSerif = (item) => /Bembo|Garamond|Times|Serif(?!.*Sans)/iu.test(item.font ?? '') || (!item.font && item.size > 8.75)
const PAGE_NUMBER = /^\d{1,3}$/u

function rowsOf(items) {
  const rows = []
  for (const item of [...items].sort((left, right) => left.y - right.y || left.x - right.x)) {
    // A superscript (« 5ᵉ ») sits a few points above its line.
    const row = rows.find((candidate) => Math.abs(candidate.y - item.y) <= 4.6)
    if (row) row.items.push(item)
    else rows.push({ y: item.y, items: [item] })
  }
  for (const row of rows) row.items.sort((left, right) => left.x - right.x)
  return rows
}

/** Glyph runs of one line joined as printed: a space wherever the next run starts clear of the last. */
export function joinRuns(items) {
  let text = ''
  let end
  for (const item of items) {
    const value = String(item.str ?? '')
    if (!value.trim()) continue
    const gap = end === undefined ? 0 : item.x - end
    const glued = end !== undefined && gap < Math.max(0.8, item.size * 0.12)
    text += `${text && !glued && !/\s$/u.test(text) && !/^\s/u.test(value) ? ' ' : ''}${value}`
    end = item.x + (item.w || value.length * item.size * 0.45)
  }
  return text.replace(/\s+/gu, ' ').replace(/\s+([,.])/gu, '$1').trim()
}

/** « par Claire Inventée » → the name; anything else → ''. */
export function tocAuthor(tail) {
  const match = String(tail ?? '').match(/(?:^|\s)par\s+(\p{Lu}[^·,.;:]{1,70})$/u)
  return match && match[1].trim().split(/\s+/u).length <= 6 ? match[1].trim() : ''
}

const ARTICLE_TAIL = /^(?:par\s|entretien\b|portrait\b|conversation\b|rencontre\b|dialogue\b|propos\b)/iu

function columnsOf(items) {
  // The left edge of each text column is where the section headings (the largest type) start.
  const headings = items.filter((item) => item.size >= 10.4 && item.size <= 12.5)
  const counts = new Map()
  for (const item of headings) counts.set(rounded(item.x, 2), (counts.get(rounded(item.x, 2)) ?? 0) + 1)
  const lefts = []
  for (const [x] of [...counts].sort((left, right) => right[1] - left[1])) {
    // A heading that opens on a figure (« 5ᵉ Prix … ») starts right of the edge: the edge is the leftmost.
    const near = lefts.findIndex((known) => Math.abs(known - x) <= 60)
    if (near < 0) lefts.push(x)
    else lefts[near] = Math.min(lefts[near], x)
  }
  return lefts.sort((left, right) => left - right).slice(0, 3)
}

/**
 * The contents of one page. `entries` come in printed order, column by column:
 *   { section, group?, page?, title, tail, author, kind }
 * kind is 'section' for a section heading, 'group' for a sub-heading that names a film or a dossier and
 * carries no piece of its own, 'entry' otherwise. `page` is missing where the magazine prints none.
 */
export function parseCahiersToc(rawItems, { pageCount = 400 } = {}) {
  const usable = rawItems
    .map((item) => ({ ...item, str: String(item.str ?? '') }))
    .filter((item) => item.str.trim() && !item.rotated && item.size >= 6 && item.size <= 12.5)
  const lefts = columnsOf(usable)
  if (!lefts.length) return { entries: [], columns: 0 }
  const entries = []
  for (const [index, left] of lefts.entries()) {
    const right = lefts[index + 1] !== undefined ? lefts[index + 1] - 24 : Infinity
    const inColumn = usable.filter((item) => item.x >= left - 22 && item.x < right)
    const rows = rowsOf(inColumn)
    const first = rows.findIndex((row) => row.items.some((item) => item.size >= 10.4 && item.x >= left - 1.5 && item.x <= left + 3))
    if (first < 0) continue
    let section = ''
    let group
    let last
    let lastRunSerif = true
    let previousY
    for (const row of rows.slice(first)) {
      const numbers = row.items.filter((item) => item.x < left - 3 && PAGE_NUMBER.test(item.str.trim()))
      const text = row.items.filter((item) => item.x >= left - 3)
      // Captions and credits near the contents are set smaller than any line of it.
      if (!text.length || text[0].size < 7.8) continue
      // A boxed notice under the contents (« APPEL ») is set apart by more than a blank line.
      if (/^APPEL\b/u.test(text[0].str.trim()) || (previousY !== undefined && row.y - previousY > 40)) break
      previousY = row.y
      const number = numbers.length ? Number(numbers[0].str.trim()) : undefined
      const page = number !== undefined && number >= 1 && number <= pageCount ? number : undefined
      if (text[0].size >= 10.4) {
        section = joinRuns(text).replace(/^(\d+) (er?|e)\b/u, '$1$2')
        group = undefined
        last = { kind: 'section', section, title: section, tail: '', author: '', ...(page ? { page } : {}) }
        entries.push(last)
        lastRunSerif = true
        continue
      }
      const split = text.findIndex((item, at) => isSerif(item) && at > 0)
      const startsSerif = isSerif(text[0])
      // A numbered line that opens in the text face still has a title: the film in italics at its head.
      const italics = startsSerif && page !== undefined ? text.findIndex((item) => !/Ital|Obl/iu.test(item.font ?? '')) : -1
      const cut = startsSerif ? (page === undefined ? 0 : italics < 0 ? text.length : italics) : split < 0 ? text.length : split
      const title = joinRuns(text.slice(0, cut))
      const tail = joinRuns(text.slice(cut))
      const endsSerif = isSerif(text.at(-1))
      const continues = last && last.kind !== 'section' && page === undefined
        && (startsSerif || !lastRunSerif || (tail && !ARTICLE_TAIL.test(tail)))
      if (continues) {
        last.tail = `${last.tail} ${joinRuns(text)}`.trim()
        if (last.kind === 'entry') last.author = tocAuthor(last.tail)
        lastRunSerif = endsSerif
        continue
      }
      if (page === undefined && !tail) {
        group = joinRuns(text)
        last = { kind: 'group', section, title: group, tail: '', author: '' }
        entries.push(last)
        lastRunSerif = true
        continue
      }
      // « 36 Un film de Jeanne Fictive » set wholly in the title face names the film the next pieces are about.
      const filmHead = page !== undefined && !tail && text.length >= 2 && text.slice(1).some((item) => /^(?:de\s|d[’'])/u.test(item.str.trim()))
      last = { kind: 'entry', section, ...(group ? { group } : {}), ...(page ? { page } : {}), title, tail, author: tocAuthor(tail), ...(filmHead ? { filmHead: true } : {}) }
      entries.push(last)
      lastRunSerif = endsSerif
    }
  }
  // A film heading followed by a piece about it is a group; one that stands alone is a piece.
  for (const [index, entry] of entries.entries()) {
    if (!entry.filmHead) continue
    const next = entries[index + 1]
    delete entry.filmHead
    if (next?.kind === 'entry' && next.section === entry.section && ARTICLE_TAIL.test(next.tail)) {
      entry.kind = 'group'
      for (let at = index + 1; at < entries.length && entries[at].kind === 'entry' && entries[at].section === entry.section && !entries[at].filmHead; at += 1) {
        if (!ARTICLE_TAIL.test(entries[at].tail)) break
        entries[at].group = entry.title
      }
    }
  }
  // « 14 Pratique critique » over « 14 Table ronde Critiques, fém. pl. »: a bare heading on the page of
  // the piece that follows names a part of the dossier, not a piece.
  for (const [index, entry] of entries.entries()) {
    const next = entries[index + 1]
    if (entry.kind !== 'entry' || entry.tail || entry.page === undefined || next?.kind !== 'entry' || next.page !== entry.page || next.section !== entry.section || !next.tail) continue
    entry.kind = 'group'
    for (let at = index + 1; at < entries.length && entries[at].kind === 'entry' && entries[at].section === entry.section; at += 1) entries[at].group = entry.title
  }
  return { entries, columns: lefts.length }
}

/** The line as the old index stored it: title and what follows, without « par Auteur ». */
export function tocLineTitle(entry) {
  const tail = entry.author ? entry.tail.replace(/(?:^|\s)par\s+\p{Lu}[^·]*$/u, '') : entry.tail
  return `${entry.title} ${tail}`.replace(/\s+/gu, ' ').trim()
}
