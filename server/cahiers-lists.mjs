/**
 * Pages that are looked up rather than read: the films of the month, the rankings, a festival's selection,
 * the table of stars, the dates of the film club. Their lines are entries, not sentences, so they are put
 * together from where each line stands and how it is set, not as running text.
 */
import { matchKey } from './cahiers-segment.mjs'

const isOblique = (font) => /Obl|Ital/iu.test(font ?? '')
const isBold = (font) => /Bold|Bd|Black|Heavy/u.test(font ?? '')
const isPlain = (item) => !/Cn\d|Cond/iu.test(item.font ?? '') && !isBold(item.font)
const isText = (font) => /Bembo|Garamond|Times/iu.test(font ?? '')
const isSign = (font) => /Dingbat/iu.test(font ?? '')
const capitals = (text) => !/\p{Ll}/u.test(text) && /\p{Lu}{2}|\d{4}/u.test(text)
const MONTH = /^\d{1,2}(?:\s*ER)?\s+(?:JANVIER|F[ÉE]VRIER|MARS|AVRIL|MAI|JUIN|JUILLET|AO[ÛU]T|SEPTEMBRE|OCTOBRE|NOVEMBRE|D[ÉE]CEMBRE)/u

/** What kind of page to look up a piece noted on the pages is, if it is one. */
export function plateOf({ kind, title = '', section = '' }) {
  if (kind === 'list' && /^films du mois/iu.test(title)) return 'films'
  if (kind === 'list' && /conseil des dix/iu.test(title)) return 'stars'
  if (kind === 'list' && /^(?:top (?:ten|10)|sélection officielle|les autres films attendus)/iu.test(title)) return 'entries'
  if (['list', 'rubrique'].includes(kind) && /^avec les cahiers$/iu.test(section) && !/lauréat/iu.test(title)) return 'dates'
  return undefined
}

/** The lines of some items: those level with each other and close, from left to right. */
function linesOf(items, gap, numbered = false) {
  const lines = []
  for (const item of [...items].sort((left, right) => left.x - right.x)) {
    const line = lines.filter((one) => Math.abs(one.y - item.y) <= Math.max(one.size, item.size) * 0.5 && item.x - one.x1 <= Math.max(/^\d{1,2}$/u.test(one.items.at(-1).str.trim()) ? 14 : gap, one.size * 0.8) && item.x - one.x1 > -6 && !(one.size >= 20 && item.size < one.size * 0.5)
      // Two columns can stand closer than two words: a line that was ended takes nothing more.
      && !(one.items.at(-1).eol && item.order !== one.items.at(-1).order + 1 && item.x - one.x1 > 2)
      // The number of the next film opens the column beside.
      && !(numbered && /^\d{1,2}$/u.test(item.str.trim()) && item.x - one.x1 > 5))
      .sort((left, right) => Math.abs(left.y - item.y) - Math.abs(right.y - item.y))[0]
    if (!line) { lines.push({ items: [item], x: item.x, x1: item.x + item.w, y: item.y, size: item.size }); continue }
    if (item.size > line.size) { line.size = item.size; line.y = item.y }
    line.items.push(item)
    line.x1 = Math.max(line.x1, item.x + item.w)
  }
  for (const line of lines) {
    line.text = line.items.reduce((text, item, index) => {
      const before = line.items[index - 1]
      const apart = before && (item.spaceBefore || /\s$/u.test(before.str) || item.x - before.x - before.w > item.size * 0.12) && !/^[,.)\]]/u.test(item.str.trim())
      return `${text.trimEnd()}${apart ? ' ' : ''}${item.str.trim()}`
    }, '').replace(/≈/gu, ' ').replace(/\s+/gu, ' ').trim()
    const set = line.items.filter((item) => /[\p{L}\d]/u.test(item.str))
    line.bold = set.length > 0 && set.every((item) => isBold(item.font))
    const first = set.find((item) => !/^\d+$/u.test(item.str.trim()))
    // A page number drawn against the name before it.
    if (line.bold && set.length > 1 && !isOblique(set.at(-1).font)) line.text = line.text.replace(/(?<=\p{Ll})\s?\d{2,3}$/u, '')
    line.titled = isOblique(first?.font) || /^Projets? sans titre/u.test(line.text ?? '')
    line.whole = set.every((item) => isOblique(item.font) || /^\d+$/u.test(item.str.trim()))
  }
  return lines.filter((line) => line.text)
}

/** Lines column by column, under the large title each stands below. */
function inReadingOrder(lines, large) {
  const titles = []
  for (const line of lines.filter(large).sort((left, right) => left.y - right.y || left.x - right.x)) {
    const over = titles.find((title) => Math.abs(title.x - line.x) < 30 && line.y - title.y1 < line.size * 2.2 && line.y - title.y1 > 0)
    if (over) { over.lines.push(line); over.y1 = line.y } else titles.push({ x: line.x, y: line.y - line.size, y1: line.y, lines: [line], under: [] })
  }
  const top = { lines: [], under: [], x: 0, y: 0 }
  const placed = []
  for (const line of [...lines].sort((left, right) => left.y - right.y)) {
    if (large(line)) continue
    // A box beside the title goes on with the lines it has.
    const before = placed.findLast((one) => Math.abs(one.line.x - line.x) < 2 && line.y - one.line.y > 0 && line.y - one.line.y <= line.size * 2.8)
    if (before) { before.group.under.push(line); placed.push({ line, group: before.group }); continue }
    const above = titles.filter((title) => title.y <= line.y)
    const level = Math.max(...above.map((title) => title.y))
    const row = above.filter((title) => level - title.y < 12).sort((left, right) => right.x - left.x)
    const group = row.find((title) => title.x <= line.x + 8) ?? above.filter((title) => title.x <= line.x + 8).sort((left, right) => right.y - left.y)[0] ?? row.at(-1) ?? top
    group.under.push(line)
    placed.push({ line, group })
  }
  return [top, ...titles].flatMap(({ lines: own, under }) => {
    const columns = []
    for (const line of [...under].sort((left, right) => left.x - right.x)) {
      const column = columns.at(-1)
      if (column && line.x - column.x <= 45) column.lines.push(line)
      else columns.push({ x: line.x, lines: [line] })
    }
    return [...own.map((line) => ({ ...line, large: true })), ...columns.flatMap((column, index) => column.lines.sort((left, right) => left.y - right.y).map((line) => ({ ...line, column: index })))]
  })
}

/** « In Water (Hong Sangsoo) : Morice ★, Garson ★★★ »: the table of stars, a film to a line. */
function starLines(items) {
  const marks = items.filter((item) => isSign(item.font))
  const words = linesOf(items.filter((item) => !isSign(item.font)), 6)
  const films = words.filter((line) => line.x < 60 && /\(.+\)?$/u.test(line.text) && line.y > 80)
  const under = Math.max(0, ...marks.filter((mark) => mark.y > 80 && mark.x > 150).map((mark) => mark.y)) + 4
  if (!films.length) return []
  const first = Math.min(...films.map((line) => line.y))
  const judges = []
  for (const line of words.filter((one) => one.bold && one.y < first - 4 && one.y > first - 40 && one.x > 150).sort((left, right) => left.y - right.y)) {
    const middle = (line.x + line.x1) / 2
    const judge = judges.find((one) => Math.abs(one.x - middle) < 12)
    if (judge) judge.name += ` ${line.text}`
    else judges.push({ x: middle, name: line.text })
  }
  return films.filter((line) => line.y <= under).sort((left, right) => left.y - right.y).map((line) => {
    const given = marks.filter((mark) => Math.abs(mark.y - line.y) < 5 && mark.x > 150).sort((left, right) => left.x - right.x).map((mark) => {
      const judge = [...judges].sort((left, right) => Math.abs(left.x - mark.x - mark.w / 2) - Math.abs(right.x - mark.x - mark.w / 2))[0]
      return judge ? `${judge.name} ${/★/u.test(mark.str) ? mark.str.trim() : '●'}` : ''
    }).filter(Boolean)
    return `${line.text}${given.length ? ` : ${given.join(', ')}` : ''}`
  })
}

/**
 * The items of a page that belong to its plate: all of them when nothing else stands there, otherwise the
 * coloured strip of the films, or what stands under and to the right of the plate's own title; never the
 * box of another piece (« Top 10 des lecteurs »).
 * @param {{ x: number, y: number }[]} boxes where the other pieces of the page start, below the plate
 */
export function plateItems(plate, page, { title, shared, boxes = [] }) {
  const inside = (item) => {
    if (item.rotated || (item.y < 36 && item.size <= 9.6) || (item.y > page.height - 26 && item.size <= 7.8 && (plate !== 'films' || /^\d{1,3}$|^cahiers du cin|^\p{Lu}{3,9}(?:[–-]\p{Lu}{3,9})? 20\d\d$/iu.test(item.str.trim()))) || (isText(item.font) && (shared || plate !== 'dates'))) return false
    if (plate === 'films') return !title || title.x < page.width / 2 ? item.x + item.w <= page.width * 0.35 || item.x < 60 : item.x >= page.width * 0.65
    if (boxes.some((box) => item.y >= box.y - 6 && item.x >= box.x - 25)) return false
    return !shared || !title || (item.x >= title.x - 10 && item.y >= title.y - 8)
  }
  return page.items.filter(inside)
}

/**
 * The blocks of such a page, from the items that stand in its part of the page.
 * @param {'films'|'stars'|'entries'|'dates'} plate
 * @returns {{ type: string, text: string }[]} one entry to a line of `text`, lines of print joined by `\n` inside `join`
 */
export function plateBlocks(plate, items, { title = '', paragraph = ' ' } = {}) {
  if (plate === 'stars') {
    const lines = starLines(items)
    return lines.length ? [{ type: 'text', text: lines.join(paragraph) }] : []
  }
  // Captions are set in the plain face; the numbers beside the films are the pages of this magazine.
  const own = items.filter((item) => !isSign(item.font) && !(isPlain(item) && item.size < 7.8) && !(plate === 'films' && /^\d{1,3}$/u.test(item.str.trim()) && item.x > 150)
    // Beside the name of the film club, the years it runs; and a title can be drawn twice, its outline over it.
    && !(plate === 'dates' && item.size >= 12.6 && /^\d{4}$/u.test(item.str.trim()))
    && !items.slice(0, items.indexOf(item)).some((other) => other.str === item.str && Math.abs(other.x - item.x) < 1.5 && Math.abs(other.y - item.y) < 1.5))
  const large = (line) => line.size >= 12.6 && /\p{Lu}{2}/u.test(line.text) && capitals(line.text)
  const blocks = []
  const add = (type, text) => blocks.push({ type, text })
  const ends = []
  let last
  for (const line of inReadingOrder(linesOf(own, 6, plate === 'entries'), large)) {
    const block = blocks.at(-1)
    const near = last && line.column === last.column && line.y - last.y > 0 && line.y - last.y < line.size * 1.75
    const runsOn = (type) => block?.type === type && (near || (last && line.column !== last.column && !/[.!?…»)]\s*$/u.test(last.text)))
    if (line.large) {
      if (last?.large && Math.abs(last.size - line.size) < 1 && Math.abs(last.x - line.x) < 30) block.text += `\n${line.text}`
      else add('heading', line.text)
    } else if (plate === 'dates') {
      // The film shown is set like the day above it, and opens on its title.
      const film = line.titled || (last?.film && !/^Les? \d/u.test(line.text) && (near || /^\(\d{4}\)$/u.test(line.text)))
      const type = (line.bold || line.size >= 10) && !film ? 'heading' : 'text'
      line.film = film && (line.bold || line.size >= 10)
      // Who wrote the presentation signs under it, in the text face.
      if (line.items.every((item) => isText(item.font)) && line.text.length <= 40) {
        const signed = ends.filter((end) => end.y < line.y && line.y - end.y < 40 && end.x < line.x).sort((left, right) => right.y - left.y)[0]
        blocks.splice(signed ? blocks.indexOf(signed.block) + 1 : blocks.length, 0, { type: 'signature', text: line.text })
        continue
      }
      const opens = /^Présentation et débat/u.test(line.text) || (type === 'heading' && /^Les? \d/u.test(line.text) && !/\b(?:et|,)\s*$/u.test(last?.text ?? ''))
      if (runsOn(type) && !opens && !last.large) block.text += `\n${line.text}`
      else add(type, line.text)
    } else if (capitals(line.text) && line.bold && (!/^\d{1,2}\s/u.test(line.text) || (plate === 'films' && MONTH.test(line.text)))) add('heading', line.text)
    else if (/^\*/u.test(line.text) || (block?.type === 'note' && near)) { if (block?.type === 'note') block.text += `\n${line.text}`; else add('note', line.text) }
    else {
      const small = plate === 'films' && !line.bold
      const entry = !block || block.type !== 'text' ? undefined : last
      const goesOn = entry && !/^Bonus/u.test(line.text) && (/^\d{1,2}\s/u.test(line.text) && plate === 'entries' ? false
        : entry.small !== undefined && entry.small !== small ? false
          : small || entry.bonus ? true
            : /^\(/u.test(line.text) || !line.titled || entry.whole)
      if (entry && goesOn) block.text += `\n${line.text}`
      else if (entry) block.text += `${paragraph}${line.text}`
      else add('text', line.text)
      last = { ...line, small, bonus: /^Bonus/u.test(line.text) || Boolean(entry?.bonus && goesOn) }
      continue
    }
    last = line
    ends.push({ block: blocks.at(-1), x: line.x, y: line.y })
  }
  for (const block of blocks) if (block.type === 'heading' && block.text.length > 110 && !/^(?:Les?|Du) \d/u.test(block.text)) block.type = 'note'
  const named = matchKey(title.replace(/\s*\(.*$/u, ''))
  return blocks.filter((block, index) => !(index < 2 && block.type === 'heading' && matchKey(block.text) === named))
}
