// Cuts an issue of Cahiers du cinéma into its pieces from the contents page (cahiers-toc.mjs) and the
// glyph runs of every page. The contents page says which pieces exist; the page says where each one
// starts (its title in display type), where it ends (the end mark ■) and what on the page is not prose:
// running head, folio, photo credits set vertically, captions, the film sheet after a review.
//
// Nothing is guessed silently: a title that is not found on the pages, a page number that differs from
// the printed contents, a piece without its end mark and every page no piece covers are reported in
// `check`, for a person to look at.
//
// An item is { str, x, y, w, size, font, rotated, eol }: PDF points, y from the top of the page to the
// baseline, in the order of the page's content stream (which follows the magazine's text frames, so a
// story's lines come in reading order even when its columns sit beside another story).

import { plateBlocks, plateItems, plateOf } from './cahiers-lists.mjs'
import { closingAt, findKey, matchContents, openingAt, readingKind } from './cahiers-reading.mjs'
import { tocAuthor, tocLineTitle } from './cahiers-toc.mjs'

const END_MARK = /[■▪◼]/u
const isSerif = (font) => /Bembo|Garamond|Times/iu.test(font ?? '')
const isDingbat = (font) => /Dingbat|Wingding/iu.test(font ?? '')
const words = (text) => String(text ?? '').split(/\s+/u).filter(Boolean).length

/** Letters and digits only, unaccented, and without f, i, l: the text layer drops them from ligatures. */
export function matchKey(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/œ/gu, 'oe').replace(/æ/gu, 'ae')
    .replace(/[^\p{L}\p{N}]+/gu, '').replace(/[fil]/gu, '')
}

function bigrams(key) {
  const grams = new Map()
  for (let at = 0; at < key.length - 1; at += 1) grams.set(key.slice(at, at + 2), (grams.get(key.slice(at, at + 2)) ?? 0) + 1)
  return grams
}

/** 0–1: how alike two titles are, by shared letter pairs; one inside the other counts as the same. */
export function titleLikeness(left, right) {
  const a = matchKey(left)
  const b = matchKey(right)
  if (a.length < 3 || b.length < 3) return a && a === b ? 1 : 0
  if (a === b) return 1
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  if (short.length >= 6 && long.includes(short)) return 0.9 + 0.1 * (short.length / long.length)
  const one = bigrams(a)
  const two = bigrams(b)
  let shared = 0
  for (const [gram, count] of one) shared += Math.min(count, two.get(gram) ?? 0)
  return (2 * shared) / (a.length - 1 + b.length - 1)
}

/** Between two paragraphs of a story. White space to every other rule here. */
export const PARAGRAPH = '\u2029'

function joinItems(items) {
  let text = ''
  for (const item of items) {
    text += `${text && item.opensParagraph ? PARAGRAPH : item.spaceBefore && text && !/\s$/u.test(text) ? ' ' : ''}${item.str}${item.eol ? '\n' : ''}`
  }
  return text
}

/**
 * The magazine's own paragraphs: a line set in from the margin of its column, after a line that closes a
 * sentence (the lines beside a drop cap are set in too, but follow nothing), or a line after a blank one.
 */
function markParagraphs(run) {
  const lines = []
  for (const item of run.items) {
    if (!item.str.trim() || END_MARK.test(item.str)) continue
    const line = lines.at(-1)
    if (line && !line.ended && Math.abs(line.y - item.y) <= item.size * 0.6 && item.x >= line.x) { line.text += item.str; line.ended = item.eol; continue }
    lines.push({ item, x: item.x, y: item.y, size: item.size, text: item.str, ended: item.eol })
  }
  const letter = run.dropCap ? run.items.find((item) => item.size >= 16.5) : undefined
  for (const [index, line] of lines.entries()) {
    const before = lines[index - 1]
    const after = lines[index + 1]
    if (!before || /^\s*\p{Ll}/u.test(line.text) || !/[.!?…:»”")\]]\s*[\d⁰¹²³⁴⁵⁶⁷⁸⁹]?\s*$/u.test(before.text)) continue
    // The lines beside a first letter are set in by it.
    if (letter && line.y <= letter.y + 2 && line.x > letter.x) continue
    // The margin: where the nearest lines of the same column begin.
    const near = lines.filter((other, at) => at !== index && Math.abs(at - index) <= 6 && Math.abs(other.x - line.x) < 24 && Math.abs(other.size - line.size) < 1)
    const margin = Math.min(...near.map((other) => other.x))
    const set = line.x - margin
    const flush = !after || after.x < line.x - 4 || after.y < line.y || /[.!?…»]\s*$/u.test(line.text)
    const indented = near.length > 0 && set >= 5 && set <= 20 && flush
    const apart = Math.abs(before.x - line.x) < 24 && line.y - before.y > line.size * 1.9 && line.y - before.y < line.size * 5
    if (indented || apart) line.item.opensParagraph = true
  }
}

function displayBlocks(all, columns = []) {
  // A title drawn twice (outline over fill) is in the text layer twice at the same place.
  const items = all.filter((item, index) => !all.slice(0, index).some((other) => other.str === item.str && Math.abs(other.x - item.x) < 1.5 && Math.abs(other.y - item.y) < 1.5))
  const lines = []
  for (const item of items) {
    const level = lines.filter((candidate) => Math.abs(candidate.y - item.y) <= item.size * 0.35 && Math.abs(candidate.size - item.size) <= 1.2)
    // The titles of two short pieces side by side are level with each other: each stands at the head of its column.
    const heads = item.size <= 24 && columns.some((x) => Math.abs(x - item.x) < 4)
    const line = level.find((candidate) => !heads || Math.abs(candidate.items[0].x - item.x) < 4 || candidate.items.some((other) => other.x < item.x && item.x - (other.x + (other.w || 0)) < 4)) ?? (heads ? undefined : level.findLast((candidate) => candidate.items[0].x <= item.x) ?? level[0])
    if (line) line.items.push(item)
    else lines.push({ y: item.y, size: item.size, items: [item] })
  }
  for (const line of lines) {
    line.items.sort((left, right) => left.x - right.x)
    line.x0 = line.items[0].x
    line.x1 = Math.max(...line.items.map((item) => item.x + (item.w || item.str.length * item.size * 0.45)))
    let text = ''
    let end
    for (const item of line.items) {
      const gap = end === undefined ? 0 : item.x - end
      text += `${text && gap > item.size * 0.12 && !/\s$/u.test(text) ? ' ' : ''}${item.str}`
      end = item.x + (item.w || item.str.length * item.size * 0.45)
    }
    line.text = text.replace(/\s+/gu, ' ').trim()
  }
  const blocks = []
  for (const line of lines.sort((left, right) => left.y - right.y)) {
    // « AFRIQUE » in capitals heads a group of titles; it is not the first line of the one under it.
    const region = (candidate) => candidate.size <= 24 && words(candidate.text) <= 2 && !/\p{Ll}/u.test(candidate.text) && /\p{Ll}/u.test(line.text)
    const block = blocks.find((candidate) => !region(candidate) && Math.abs(candidate.size - line.size) <= 1.2 && line.y - candidate.y1 <= line.size * 1.45 && line.y > candidate.y1
      && line.x0 < candidate.x1 && line.x1 > candidate.x0)
    if (block) {
      block.text = `${block.text} ${line.text}`
      block.y1 = line.y
      block.x0 = Math.min(block.x0, line.x0)
      block.x1 = Math.max(block.x1, line.x1)
    } else blocks.push({ text: line.text, size: line.size, x0: line.x0, x1: line.x1, y0: line.y - line.size * 0.8, y1: line.y, serif: isSerif(line.items[0].font), order: line.items[0].order })
  }
  return blocks.filter((block) => block.text)
}

const SHEET_WORD = /\b(?:Réalisation|Scénario|Interprétation|Distribution|Durée|Sortie|Production|Montage)\b/u

// « T.M. », « Ch.G. »: the writer of a notice, by the first letters of the name.
const INITIALS = /^(?:\p{Lu}\p{Ll}?\.\s?-?){2,4}$/u

/** Text, word count, face and closing signature of a story once its lines are gathered. */
function finishRun(candidate, images = []) {
  const body = candidate.items.filter((item) => item.size >= 7.7)
  const characters = body.reduce((sum, item) => sum + item.str.length, 0) || 1
  const condensed = body.filter((item) => /Cn\d*/u.test(item.font ?? '') && item.size <= 8.7).reduce((sum, item) => sum + item.str.length, 0)
  markParagraphs(candidate)
  const text = joinItems(candidate.items)
  candidate.sheet = condensed / characters >= 0.8 && (text.match(new RegExp(SHEET_WORD, 'gu')) ?? []).length >= 2
  candidate.text = text
  candidate.words = words(text)
  candidate.face = faceOf(body.length ? body : candidate.items)
  // Words printed on a picture (a poster, an advertisement, a still with its titles) are part of the picture.
  // A long passage over a tinted ground is still the magazine's own text.
  const top = candidate.y0 - candidate.face.size
  candidate.onImage = candidate.onImage ?? (candidate.words <= 60 && images.some(([x0, y0, x1, y1]) => candidate.x0 >= x0 - 2 && candidate.x1 <= x1 + 2 && top >= y0 - 2 && candidate.y1 <= y1 + 2))
  const tail = candidate.items.filter((item) => item.str.trim() && !END_MARK.test(item.str)).at(-1)
  candidate.lastBold = tail && /Bold|Semibold|Black/iu.test(tail.font ?? '') && isSerif(tail.font) ? tail.str.trim() : ''
  // The writer's name closes the last column in bold: kept apart from the sentence before it.
  const strong = (item) => /Bold|Semibold|Black/iu.test(item.font ?? '') && isSerif(item.font)
  // Under it, in italics, where and when an interview took place.
  let end = candidate.items.length
  while (end > 0 && (!candidate.items[end - 1].str.trim() || (isSerif(candidate.items[end - 1].font) && /Ital/iu.test(candidate.items[end - 1].font ?? '')))) end -= 1
  if (end === candidate.items.length || !COLOPHON.test(joinItems(candidate.items.slice(end)).trim())) end = candidate.items.length
  let cut = end
  while (cut > 0 && (!candidate.items[cut - 1].str.trim() || END_MARK.test(candidate.items[cut - 1].str) || strong(candidate.items[cut - 1]))) cut -= 1
  const name = joinItems(candidate.items.slice(cut, end).filter((item) => !END_MARK.test(item.str))).trim()
  if (cut > 0 && cut < end && name && words(name) <= 12 && SIGNED.test(name)) {
    candidate.signed = name
    candidate.unsigned = `${joinItems(candidate.items.slice(0, cut)).trimEnd()}${candidate.endMark ? ' ■' : ''}\n`
    candidate.colophon = end < candidate.items.length ? joinItems(candidate.items.slice(end)) : ''
  } else if (cut > 0 && cut < end && INITIALS.test(name)) {
    candidate.initials = name
    candidate.unsigned = `${joinItems(candidate.items.slice(0, cut)).trimEnd()}\n`
  }
  return candidate
}

/** The box of each column a story passes through. */
function frames(run) {
  const cuts = [0, ...(run.breaks ?? []), run.items.length]
  return cuts.slice(1).map((end, index) => run.items.slice(cuts[index], end)).filter((lines) => lines.length)
    .map((lines) => ({ x0: Math.min(...lines.map((item) => item.x)), x1: Math.max(...lines.map((item) => item.x + (item.w || 0))), y0: Math.min(...lines.map((item) => item.y)), y1: Math.max(...lines.map((item) => item.y)) }))
}

/** Stories in reading order: column by column from the left, each from the top. An indent does not make a column. */
function byColumns(list, box = (entry) => entry) {
  const left = (entry) => box(entry).firstX
  const columns = []
  for (const x of list.map(left).sort((one, two) => one - two)) if (!columns.length || x - columns.at(-1) > 34) columns.push(x)
  const place = (x) => columns.findLastIndex((start) => start <= x)
  // The first column of a story: where its lines start and end before it jumps to the next one.
  const span = (entry) => {
    const run = box(entry)
    const lines = run.items.slice(0, run.breaks?.[0] ?? run.items.length)
    return { x0: Math.min(...lines.map((item) => item.x)), x1: Math.max(...lines.map((item) => item.x + (item.w || 0))), y0: Math.min(...lines.map((item) => item.y)), y1: Math.max(...lines.map((item) => item.y)) }
  }
  const spans = new Map(list.map((entry) => [entry, span(entry)]))
  // A column narrowed by a picture beside it starts further in, and is still the same column.
  const column = (entry) => {
    const own = spans.get(entry)
    // What is centred over two columns or more is read before them.
    if (own.x1 - own.x0 > 250 && list.filter((other) => other !== entry && spans.get(other).x0 < own.x1 && spans.get(other).x1 > own.x0).length > 1
      && list.every((other) => other === entry || spans.get(other).y0 > own.y1) && new Set(list.filter((other) => other !== entry).map((other) => place(left(other)))).size > 1) return -1
    const wider = list.find((other) => {
      const around = spans.get(other)
      return other !== entry && own.x0 - around.x0 > 34 && Math.abs(around.x1 - own.x1) < 8 && around.x1 - around.x0 < (own.x1 - own.x0) * 1.5 && own.x1 - own.x0 > 90 && (own.y1 < around.y0 ? around.y0 - own.y1 < 24 : own.y0 > around.y1 && own.y0 - around.y1 < 24)
    })
    if (wider) return place(left(wider))
    // A line set in from the edge (a centred standfirst, a signature flush right) stays with the lines it stands by.
    const beside = own.y1 - own.y0 < 4 && list.find((other) => {
      const around = spans.get(other)
      return other !== entry && own.x0 - around.x0 > 34 && own.x1 <= around.x1 + 8 && around.x1 - around.x0 > 90 && (own.y1 < around.y0 ? around.y0 - own.y1 < 30 : own.y0 - around.y1 < 30)
    })
    if (beside) return place(left(beside))
    // The same under the column a story ends in, when it started in another.
    const foot = own.y1 - own.y0 < 4 && box(entry).words <= 8 && list.flatMap((other) => (other === entry ? [] : frames(box(other)).slice(1)))
      .find((frame) => own.x0 - frame.x0 > 34 && own.x1 <= frame.x1 + 8 && frame.x1 - frame.x0 > 90 && own.y0 - frame.y1 > 0 && own.y0 - frame.y1 < 30)
    if (foot) return Math.max(0, place(foot.x0 + 4))
    // So does a title of two or three lines centred over them.
    const centred = own.y1 - own.y0 < 40 && box(entry).words <= 25 && !box(entry).face.serif && list.find((other) => {
      const around = spans.get(other)
      return other !== entry && around.x1 - around.x0 > 90 && around.y0 > own.y1 && around.y0 - own.y1 < 30 && own.x0 - around.x0 > 5 && Math.abs(own.x0 + own.x1 - around.x0 - around.x1) < 16
    })
    if (centred) return Math.max(0, place(left(centred)))
    // A title over it goes with it.
    const under = own.x1 - own.x0 <= 90 && list.find((other) => other !== entry && Math.abs(spans.get(other).x0 - own.x0) < 4 && spans.get(other).x1 - spans.get(other).x0 > 90)
    return under ? Math.max(0, column(under)) : place(left(entry))
  }
  return [...list].sort((one, two) => column(one) - column(two) || box(one).firstY - box(two).firstY)
}

/** A story cut in two where it jumps to another column. */
function splitRun(run, at) {
  const first = run.items.slice(0, at)
  const rest = run.items.slice(at)
  const box = (items) => ({ x0: Math.min(...items.map((item) => item.x)), x1: Math.max(...items.map((item) => item.x + (item.w || 0))), y0: Math.min(...items.map((item) => item.y)), y1: Math.max(...items.map((item) => item.y)) })
  const head = finishRun({ ...run, signed: undefined, initials: undefined, unsigned: undefined, colophon: undefined, items: first, ...box(first), endMark: false, breaks: [], onImage: false })
  const tail = finishRun({ ...run, signed: undefined, initials: undefined, unsigned: undefined, colophon: undefined, items: rest, ...box(rest), firstX: rest[0].x, firstY: rest[0].y, order: rest[0].order, dropCap: false, breaks: run.breaks.filter((index) => index > at).map((index) => index - at), onImage: false })
  return [head, tail]
}

/**
 * One page sorted into what it is made of:
 *   head     the running head (the section, in the top margin)
 *   folio    the printed page number, when the bottom margin has one
 *   display  blocks of display type: titles, the film line over a review, banners, pull quotes
 *   bylines  « par Claire Inventée » set apart from the text
 *   runs     stories: lines of running text that follow one another, each with its place on the page,
 *            whether it opens on a drop cap, whether it closes on the end mark, and whether it is a
 *            film sheet (credits) rather than prose
 * Rotated photo credits, captions and the margins are left out.
 */
export function readCahiersPage(rawItems, { height, width = 560, images = [] } = {}) {
  let head = ''
  let folio
  const display = []
  const bylines = []
  const runs = []
  let run
  let pendingSpace = false
  let previous
  let numeric = 0
  let bodyItems = 0
  let dropCap
  const close = () => { run = undefined }
  const open = (item) => {
    run = { items: [], x0: item.x, x1: item.x, y0: item.y, y1: item.y, firstX: item.x, firstY: item.y, order: item.order, dropCap: false, endMark: false, breaks: [] }
    runs.push(run)
  }
  const push = (item) => {
    run.items.push(item)
    run.x0 = Math.min(run.x0, item.x)
    run.x1 = Math.max(run.x1, item.x + (item.w || 0))
    run.y0 = Math.min(run.y0, item.y)
    run.y1 = Math.max(run.y1, item.y)
  }
  let footnote
  const footnotes = []
  for (const [order, raw] of rawItems.entries()) {
    const str = String(raw.str ?? '')
    if (!str.trim()) {
      if (previous && run && raw.eol) { previous.eol = true; run.items.at(-1).eol = true } else if (str) pendingSpace = true
      continue
    }
    const item = { ...raw, str, order, spaceBefore: pendingSpace, eol: Boolean(raw.eol) }
    pendingSpace = false
    if (item.rotated) continue
    const text = str.trim()
    if (item.y < 36 && item.size <= 9.6) {
      // Older issues letterspace the running head by hand: « C A H I E R  C R I T I Q U E ».
      const label = /^(?:\p{Lu}\s+){3,}\p{Lu}$/u.test(text) ? text.split(/\s{2,}/u).map((word) => word.replace(/\s/gu, '')).join(' ') : text
      if (/\p{L}{3}/u.test(label) && !head) head = label
      continue
    }
    if (item.y > height - 26) { if (/^\d{1,3}$/u.test(text)) folio = Number(text); continue }
    if (isDingbat(item.font) || (END_MARK.test(text) && text.length <= 2)) {
      if (run) { run.endMark = true; push({ ...item, str: ' ■', eol: true }) }
      close()
      continue
    }
    // « J’ai », « L’or »: the apostrophe of the first letter is a piece of its own.
    if (dropCap && /^[’']$/u.test(text) && item.size >= 16.5 && Math.abs(item.y - dropCap.y) < 3) { dropCap = { ...dropCap, str: `${dropCap.str.trim()}${text}` }; continue }
    // The quotation mark a piece opens on hangs in the margin, beside its first letter.
    if (/^[«“]$/u.test(text) && item.size <= 12.6) {
      const opened = runs.find((other) => other.dropCap && !/^[«“]/u.test(other.items[0].str) && other.items[0].x - item.x > 0 && other.items[0].x - item.x - (item.w || 0) < 12 && Math.abs(other.items[0].y - item.y) < other.items[0].size)
      if (opened) { opened.items[0].str = `${text} ${opened.items[0].str}`; continue }
    }
    if (item.size >= 16.5 && item.size <= 70 && text.length <= 2 && /^[\p{Lu}\p{N}«“"‘]/u.test(text) && !isSerif(item.font)) {
      dropCap = item
      close()
      continue
    }
    if (item.size >= 12.6) { display.push(item); close(); continue }
    if (item.size < 7.7) {
      // A footnote opens on its number, at the start of a line; a caption does not.
      const level = footnote && Math.abs(item.y - footnote.y) <= 4
      if (item.size < 6 && /^\d{1,2}$/u.test(text) && !level && !(previous && Math.abs(previous.y - item.y) <= previous.size * 0.6 && item.x - (previous.x + (previous.w || 0)) < previous.size && item.x > previous.x)) {
        footnote = { x: item.x, y: item.y, size: 0, items: [item] }
        continue
      }
      if (footnote && (level ? item.x > footnote.x && item.x < footnote.x + 280 : footnote.size && Math.abs(item.x - footnote.x) < 8 && item.y > footnote.y && item.y - footnote.y <= 12 && Math.abs(item.size - footnote.size) < 0.3)) {
        if (!footnote.size && item.size >= 6) { footnote.size = item.size; footnotes.push(footnote) }
        if (!level && footnote.items.length) footnote.items.at(-1).eol = true
        footnote.items.push(item)
        footnote.y = item.y
        continue
      }
      // A superscript or small capital inside a line stays in it; anything else this small is a caption or a note.
      // A caption level with the last line of the column beside it does not.
      const inLine = /^(?:[\d\p{Lu}]{1,8}|[eo]|er|ers|re|es|nd|nde|ème|[^\p{L}\d]{1,3})$/u.test(text)
      if (run && previous && inLine && Math.abs(previous.y - item.y) <= previous.size * 0.6 && item.x - (previous.x + (previous.w || 0)) < previous.size) {
        // The number of a footnote, raised over the line, is told from the word it stands against.
        if (/^\d{1,2}$/u.test(text) && item.size < 6.5 && previous.y - item.y > 1) item.str = item.str.replace(/\d/gu, (digit) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[digit])
        push(item); previous = { ...previous, x: item.x, w: item.w } }
      continue
    }
    if (/^par\s+\p{Lu}/u.test(text) && !/,\s+\p{Ll}/u.test(text) && text.length <= 70 && !isSerif(item.font) && (!run || Math.abs(previous.y - item.y) > item.size * 0.6)
      // A question that runs on « par Cristian Inventé avec… » is not signed there.
      && !(run && isSerif(previous.font) === isSerif(item.font) && /Bold|Bd|Black|Heavy/u.test(previous.font ?? '') === /Bold|Bd|Black|Heavy/u.test(item.font ?? '') && previous.size === item.size && item.y > previous.y && item.y - previous.y <= item.size * 1.5 && Math.abs(item.x - run.lineX) < 4)) {
      bylines.push({ text, name: text.replace(/^par\s+/u, '').trim(), x: item.x, y: item.y, size: item.size })
      close()
      continue
    }
    bodyItems += 1
    if (/^\d{1,2}$/u.test(text)) numeric += 1
    // Level with the line before, but across a gutter, is another column.
    // Nor does the title of the next notice carry on the signature that happens to end level with it.
    const signedOff = previous && /Bold|Semibold|Black/iu.test(previous.font ?? '') && isSerif(previous.font) && !isSerif(item.font) && item.x - (previous.x + (previous.w || 0)) > item.size * 0.6
    const sameLine = previous && !signedOff && Math.abs(item.y - previous.y) <= Math.max(previous.size, item.size) * 0.6 && item.x - (previous.x + (previous.w || 0)) <= 45
    const nextLine = previous && run && item.y - previous.y > 0 && item.y - previous.y <= Math.max(previous.size, item.size) * 3.4 && item.x >= run.x0 - 40
      // A signature is set flush right under the last line of its column.
      && (item.x <= previous.x + (previous.w || 0) + 4 || item.x + (item.w || 0) <= run.lineRight + 6)
    const nextColumn = previous && item.y < previous.y - 8 && item.x > (run?.lineX ?? previous.x) + 50
    // A film sheet is set in a small condensed face; prose never continues into it or out of it.
    const condensed = (entry) => /Cn\d*/u.test(entry.font ?? '') && entry.size <= 8.7
    // Nor does a line in the sans face carry on a paragraph in the text face: a reference under a title,
    // a tag over the next piece.
    const strong = (entry) => /Bold|Bd|Black|Heavy/u.test(entry.font ?? '')
    // In an interview set in one face, the questions are told apart by their weight.
    const faceChange = previous && !sameLine && (condensed(previous) !== condensed(item) || isSerif(previous.font) !== isSerif(item.font)
      || (!isSerif(item.font) && !condensed(item) && strong(previous) !== strong(item)))
    // « FESTIVAL. La cinéaste… » opens a piece wherever it stands.
    const tagged = !sameLine && /^(?:\p{Lu}\p{M}?){5,}\.\s+\p{Lu}/u.test(text)
    if (!run || faceChange || tagged || !(sameLine || nextLine || nextColumn)) {
      open(item)
      if (dropCap && Math.abs(dropCap.y - item.y) <= dropCap.size * 1.3 && item.x - dropCap.x < dropCap.size * 2.2 && item.x > dropCap.x) {
        run.dropCap = true
        run.firstX = dropCap.x
        run.items.push({ ...dropCap, str: dropCap.str.trim(), eol: false, spaceBefore: false })
        item.spaceBefore = /\d$/u.test(dropCap.str.trim())
      }
      dropCap = undefined
    }
    else if (!sameLine && !nextLine && nextColumn) run.breaks.push(run.items.length)
    if (!sameLine) { run.lineX = item.x; run.lineRight = Math.max(run.lineRight ?? 0, previous && run.items.length ? previous.x + (previous.w || 0) : 0) }
    push(item)
    previous = item
    // The end mark typed at the end of a line, rather than set as a dingbat of its own.
    if (END_MARK.test(text)) { run.endMark = true; item.eol = true; close() }
    // So do the writer's initials, under the last line or at its end.
    else if (item.eol && INITIALS.test(text) && isSerif(item.font) && /Semibold|Bold/iu.test(item.font ?? '') && run.items.length > 1) close()
  }
  for (const { items } of footnotes) {
    // A bare reference or a short gloss counts when the notes around it do, or when it is an address.
    if (words(joinItems(items)) < 5 && !/https?:|www\.|\p{L}\.(?:org|com|fr|net)\//u.test(joinItems(items)) && !(words(joinItems(items)) >= 1 && footnotes.some((other) => words(joinItems(other.items)) >= 5))) continue
    run = undefined
    open(items[0])
    for (const [index, item] of items.entries()) push(index === 1 && /^\d{1,2}$/u.test(items[0].str.trim()) ? { ...item, spaceBefore: true } : item)
    run.footnote = true
    run = undefined
  }
  // A first letter set in the text face, or very large, was put with the titles: it goes back to its word.
  for (const letter of display.filter((item) => item.size >= 16.5 && /^[«“"]?\s*\p{Lu}[’']?$/u.test(item.str.trim()))) {
    const opened = runs.find((other) => !other.dropCap && /^[\p{Ll}’']/u.test(other.items[0].str.trim()) && other.firstX > letter.x && other.firstX - letter.x < letter.size * 2.2 && Math.abs(letter.y - other.firstY) <= letter.size * 1.3)
    if (!opened) continue
    display.splice(display.indexOf(letter), 1)
    opened.dropCap = true
    opened.firstX = letter.x
    opened.items[0].spaceBefore = false
    opened.items.unshift({ ...letter, str: letter.str.trim(), eol: false, spaceBefore: false })
    opened.breaks = opened.breaks.map((index) => index + 1)
  }
  // What a regular column says of itself over its title, in letters nearly as large as a title's: « PAGES ARRACHÉES. … ».
  const tag = rawItems.find((item) => item.size >= 11 && item.size < 16.5 && /^(?:\p{Lu}\p{M}?){4,}(?: (?:\p{Lu}\p{M}?)+)*\.$/u.test(item.str.trim()))
  if (tag) {
    const own = display.filter((item) => (isSerif(item.font) && item.str.trim() !== tag.str.trim() && item.size < 16.5 && item.x >= tag.x - 4 && item.y >= tag.y - 2 && item.y - tag.y < 70))
    if (words(joinItems(own)) >= 12) {
      for (const item of own) display.splice(display.indexOf(item), 1)
      const loose = runs.findIndex((other) => words(joinItems(other.items)) <= 3 && joinItems(other.items).includes(tag.str.trim()))
      if (loose >= 0) runs.splice(loose, 1)
      const shown = display.findIndex((item) => item.str.trim() === tag.str.trim())
      if (shown >= 0) display.splice(shown, 1)
      own.unshift({ ...tag })
      run = undefined
      open(own[0])
      for (const [index, item] of own.entries()) push({ ...item, eol: !own[index + 1] || own[index + 1].y > item.y + 2, spaceBefore: index > 0 })
      run = undefined
    }
  }
  for (const candidate of [...runs]) {
    finishRun(candidate, images)
    // A tag, or the quotation mark hung beside a drop cap, drawn just before the next column is not its first line.
    const at = candidate.breaks[0]
    if (!at || words(joinItems(candidate.items.slice(0, at))) > 3) continue
    const [mark, rest] = splitRun(candidate, at)
    runs.splice(runs.indexOf(candidate), 1, ...(/\p{L}/u.test(mark.text) ? [mark, rest] : [rest]))
    const opened = /[«“"]/u.test(mark.text) && runs.find((other) => other.dropCap && Math.abs(other.firstX - mark.firstX) < 40 && Math.abs(other.firstY - mark.firstY) < 45)
    if (opened) { opened.items.unshift({ ...mark.items[0], eol: false }); finishRun(opened, images) }
  }
  // A word or two of capitals on its own is a piece of a banner or a tag (« LIVRE »), not prose.
  // An advertisement on the page is set in faces the magazine does not use.
  const foreign = (candidate) => candidate.items.every((item) => item.font && !/Bembo|Garamond|Times|Gothic|Dingbat|Wingding/iu.test(item.font))
  // Unless it stands over a text as its title: « ASIE », « THE SEBALDIST ».
  const heads = (candidate) => candidate.face.bold > 0.9 && !candidate.face.serif && candidate.face.size >= 9 && candidate.firstY > 40
    && runs.some((other) => other !== candidate && other.words >= 8 && Math.abs(other.firstX - candidate.firstX) < 24 && other.firstY - candidate.y1 > 4 && other.firstY - candidate.y1 < 30)
  const prose = runs.filter((candidate) => candidate.text.trim() && !candidate.onImage && !foreign(candidate) && (heads(candidate) || INITIALS.test(candidate.text.trim()) || !(candidate.words <= 2 && !candidate.endMark && !candidate.dropCap && !/\p{Ll}/u.test(candidate.text))))
  return { head, folio, display: displayBlocks(display, prose.map((candidate) => candidate.firstX)), bylines, runs: prose, onImage: runs.filter((candidate) => candidate.onImage).reduce((sum, candidate) => sum + candidate.words, 0), numeric, bodyItems, width, height, items: placedItems(rawItems) }
}

/** The items of a page with their order, and whether a space was typed before each. */
function placedItems(rawItems) {
  let space = false
  return rawItems.flatMap((item, order) => {
    const str = String(item.str ?? '')
    if (!str.trim()) { space = space || Boolean(str); return [] }
    const placed = { ...item, str, w: item.w || 0, order, spaceBefore: space }
    space = false
    return [placed]
  })
}

// « Claire Inventée (Lyon) » under a reader's letter, and the address for writing in.
const LETTER_SIGNED = /^(?=.*\p{Ll}{2})\p{Lu}[\p{L}’'.-]*(?:\s[\p{L}’'.-]+){0,4},?\s*\(\p{Lu}[^()\d]{1,40}\)$/u
const LETTERS_ADDRESS = /^Merci d[’']envoyer vo(?:tre correspondance|s lettres)/u

/** What a story is set in: the share of its letters in the text face, in italics, in bold, and their size. */
function faceOf(items) {
  let total = 0
  let serif = 0
  let italic = 0
  let bold = 0
  const sizes = new Map()
  for (const item of items) {
    const length = item.str.trim().length
    if (!length || item.size >= 16.5) continue
    total += length
    if (isSerif(item.font)) serif += length
    if (/Ital|Obl/iu.test(item.font ?? '')) italic += length
    if (/Bold|Semibold|Black|Heavy|Bd/u.test(item.font ?? '')) bold += length
    const size = Math.round(item.size * 2) / 2
    sizes.set(size, (sizes.get(size) ?? 0) + length)
  }
  const size = [...sizes].sort((left, right) => right[1] - left[1])[0]?.[0] ?? 0
  return { serif: total ? serif / total >= 0.5 : false, italic: total ? italic / total : 0, bold: total ? bold / total : 0, size }
}

const LABEL = /^\p{Lu}[\p{Lu}\p{M} ’'-]{2,28}[.:]?$/u

function labelItems(page) {
  // « HOMMAGE. » opens a Journal piece in body-size capitals; the contents page lists it as « Hommage ».
  return page.runs.flatMap((run) => run.items.slice(0, 1).filter((item) => LABEL.test(item.str.trim()) && !isSerif(item.font))
    .map((item) => ({ text: item.str.trim().replace(/[.:]$/u, ''), dot: /[.:]$/u.test(item.str.trim()), size: item.size, x0: run.x0, x1: run.x1, y0: run.firstY - item.size, y1: item.y, label: true, order: item.order })))
}

function strongLines(page) {
  // A title set in the bold sans face at text size, as over a book or DVD note.
  // A tag (« LIVRE ») may sit on the line above it, at the head of the same story.
  return page.runs.flatMap((run) => run.items.filter((item) => item.size >= 9.4 && !isSerif(item.font) && /Bold|Bd|Black|Heavy/u.test(item.font ?? '') && item.str.trim().length >= 4)
    .map((item) => ({ text: item.str.trim(), size: item.size, x0: run.x0, x1: run.x1, y0: (run.items.indexOf(item) <= 2 ? run.firstY : item.y) - item.size, y1: item.y, strong: true, order: item.order })))
}

function sameLabel(left, right) {
  const a = matchKey(left)
  const b = matchKey(right)
  if (a.length < 4 || b.length < 4) return false
  return a === b || (Math.abs(a.length - b.length) <= 1 && (a.startsWith(b) || b.startsWith(a)))
}

/** Where on the pages an entry of the contents starts: its title in display type, or its label. */
function locate(entry, pages, { from, to, tocPage, taken }) {
  const subject = entry.tail && !entry.author && !/^(?:de\s|d[’']|entretien|portrait|par\s)/iu.test(entry.tail) ? entry.tail : ''
  const wanted = [entry.title, `${entry.title} ${entry.tail}`.trim(), ...(matchKey(subject).length >= 6 ? [subject] : [])].filter((value) => matchKey(value).length >= 3)
  let best
  for (let number = from; number <= to; number += 1) {
    const page = pages.get(number)
    if (!page) continue
    const candidates = [...page.display, ...labelItems(page)]
    for (const block of [...candidates, ...strongLines(page)]) {
      if (taken.has(`${number}:${block.order}`)) continue
      let score = block.label ? (sameLabel(block.text, entry.title) || sameLabel(block.text, entry.title.split(/\s*:\s*/u)[0]) ? 0.86 : 0) : Math.max(...wanted.map((value) => titleLikeness(block.text, value)))
      // A sentence that merely contains the title (a pull quote, a caption) is not the title.
      if (score < (block.strong ? 0.96 : 0.72) || (!block.label && matchKey(block.text).length > Math.max(...wanted.map((value) => matchKey(value).length)) * 2.6)) continue
      if (block.strong) score -= 0.1
      // Titles in display type rank above the same words in a smaller line; the printed page breaks ties.
      score += Math.min(block.size, 40) / 400 - (tocPage ? Math.abs(number - tocPage) * 0.04 : (number - from) * 0.01)
      if (!best || score > best.score) best = { score, page: number, block }
    }
  }
  return best
}

function headingCluster(page, block) {
  const cluster = { x0: block.x0, x1: block.x1, y0: block.y0, y1: block.y1, blocks: [block] }
  let grew = true
  while (grew) {
    grew = false
    for (const other of page.display) {
      if (cluster.blocks.includes(other)) continue
      const gap = other.y0 > cluster.y1 ? other.y0 - cluster.y1 : cluster.y0 > other.y1 ? cluster.y0 - other.y1 : 0
      if (gap <= 42 && other.x0 < cluster.x1 + 60 && other.x1 > cluster.x0 - 60) {
        cluster.blocks.push(other)
        cluster.x0 = Math.min(cluster.x0, other.x0); cluster.x1 = Math.max(cluster.x1, other.x1)
        cluster.y0 = Math.min(cluster.y0, other.y0); cluster.y1 = Math.max(cluster.y1, other.y1)
        grew = true
      }
    }
  }
  const byline = page.bylines.filter((candidate) => candidate.y >= cluster.y0 - 6 && candidate.y - cluster.y1 <= 48)
    .sort((left, right) => Math.abs(left.y - cluster.y1) - Math.abs(right.y - cluster.y1))[0]
  if (byline) cluster.y1 = Math.max(cluster.y1, byline.y)
  return { ...cluster, byline }
}

// Who publishes the book or the disc reviewed, and when it is out: small print, not an introduction.
const PUBLISHED = /^(?:Versions? restaurée|Films? inédit|Inédit|En salles|Coffret|Combo|DVD|Blu-ray|\d+ (?:DVD|combo)|[ÉE]ditions |Illustrations de |dirigé par )|, (?:19|20)\d\d\.\s*$|versions? restaurées? (?:\S+ )?(?:en salles|de )/u
const escapeWords = (value) => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
const COLOPHON = /^(?:Propos|Entretien\s+(?:réalisé|mené)|Traduit|Traduction|Table ronde|Remerciements|Conversation\s+(?:réalisée|menée)|Interprète|Interprétariat)(?!\p{L})/u
const COLOPHON_INSIDE = /(?<=[.!?…»”)]\s*)(?:Entretiens?\s+(?:réalisés?|menés?)|Propos\s+recueillis)(?!\p{L})[^\n]{0,40}\spar\s/u
const SIGNED = /^\p{Lu}[\p{L}’'.-]+(?:[ ,]+(?:et\s+)?(?:\p{Lu}[\p{L}’'.-]+|de|du|d[’']|von|van|le|la))+$/u

/** The face most of a piece's words are set in. */
function mainFace(runs) {
  const faces = new Map()
  for (const run of runs) {
    const key = `${run.face.serif ? 'S' : 'N'}${run.face.size}`
    faces.set(key, { serif: run.face.serif, size: run.face.size, words: (faces.get(key)?.words ?? 0) + run.words })
  }
  return [...faces.values()].sort((left, right) => right.words - left.words)[0] ?? { serif: true, size: 10 }
}

/**
 * What a story is within its piece, told by how it is set against the piece's own text face:
 *   text        the running text
 *   standfirst  the lines that introduce the piece (larger, or in the sans face over a text in serif)
 *   quote       an epigraph or a sentence lifted out of the text and set large
 *   heading     an intertitle
 *   question    the interviewer's question, in bold
 *   signature   the writer's name at the foot
 *   note        small print: where the interview took place, where the film can be seen, a footnote
 *   credits     the first line of a film sheet
 */
function roleOf(run, main) {
  const { face, words: count } = run
  const text = run.text.replace(new RegExp(`\\s*${END_MARK.source}\\s*$`, 'u'), '').trim()
  const same = face.serif === main.serif && Math.abs(face.size - main.size) <= 0.5
  if (run.dropCap && same) return 'text'
  if (face.bold > 0.7) {
    if (face.serif) return count <= 12 && SIGNED.test(text) ? 'signature' : same ? 'text' : 'standfirst'
    if ((/^(?:de\s|du\s|d[’'])/u.test(text) && /\b(?:19|20)\d\d\b/u.test(text)) || (/\b(?:19|20)\d\d\./u.test(text) && /\b\d+\s?h(?:\s?\d\d)?\b|\b\d\d min/u.test(text) && /\bSortie\b/u.test(text))) return 'credits'
    if (LETTERS_ADDRESS.test(text)) return 'note'
    if (count <= 6 && SIGNED.test(text) && !main.serif) return 'signature'
    return /\?\s*$/u.test(text) || count > 14 ? 'question' : 'heading'
  }
  if (face.italic > 0.7 && face.serif && count <= 45 && COLOPHON.test(text)) return 'note'
  if (face.italic > 0.7 && face.serif && count <= 45 && !run.endMark) return face.size > main.size + 0.5 ? 'quote' : 'note'
  if (same) return 'text'
  if (face.serif) return face.size < main.size && main.serif ? 'note' : /^[«“"]/u.test(text) ? 'quote' : 'standfirst'
  return face.size <= 8.7 && (main.serif || main.size > face.size + 0.4) ? 'note' : 'standfirst'
}

/**
 * The first and last words read on the pages bound the running text: what the text layer runs in before
 * the first (a tag, a reference, a standfirst) or after the last (a signature, small print, the copy of an
 * advertisement) is set apart, and reported when it is long enough to be somebody's paragraph.
 */
function tailInText(run, rest) {
  const wanted = rest.replace(/\s+/gu, '')
  let whole = ''
  const spans = run.items.map((item) => { const from = whole.length; whole += item.str.replace(/\s+/gu, ''); return { item, from, to: whole.length } })
  const at = whole.lastIndexOf(wanted)
  return at >= 0 && spans.filter(({ from, to }) => to > at && from < at + wanted.length).every(({ item }) => !item.str.trim() || (isSerif(item.font) && !/Bold|Semibold|Black|Ital/iu.test(item.font ?? '')))
}

function trimToReading(article, pageNumbers, check, offset, shared) {
  const { piece } = article.entry
  if (!['article', 'interview'].includes(piece.kind)) return
  const prose = () => pageNumbers.flatMap((number) => article.pages.get(number).map((part) => ({ number, part }))).filter(({ part }) => part.type === 'text' || part.type === 'question')
  const apart = []
  const all = () => pageNumbers.flatMap((number) => article.pages.get(number))
  const first = all().find((part) => part.run?.opens === piece)
  if (piece.kind === 'interview' && first && ['note', 'standfirst', 'heading'].includes(first.type)) first.type = 'question'
  const opens = prose().map((place) => ({ ...place, at: openingAt(place.part.text, piece.opening) })).find((place) => place.at !== undefined)
  if (opens) {
    for (const { part } of prose()) { if (part === opens.part) break; apart.push(part); part.type = part.run?.face.serif ? 'standfirst' : 'note' }
    const before = opens.part.text.slice(0, opens.at)
    if (/\p{L}{2}/u.test(before)) {
      const list = article.pages.get(opens.number)
      list.splice(list.indexOf(opens.part), 0, { type: 'standfirst', text: before })
      opens.part.text = opens.part.text.slice(opens.at)
      apart.push({ text: before })
    }
  }
  if (opens) {
    // A drop cap that was not read, or was read into the next word: « ans le nouveau », « Àla différence ».
    const { part } = opens
    const wanted = piece.opening.trim()
    if (/^\p{Ll}/u.test(part.text) && /^\p{Lu}/u.test(wanted) && matchKey(part.text).startsWith(matchKey(wanted.slice(1)).slice(0, 10))) part.text = `${wanted.slice(0, /^\p{Lu}\s/u.test(wanted) ? 2 : 1)}${part.text}`
    else if ((/^\p{Lu}\s\p{Ll}/u.test(wanted) || /^À\s/u.test(wanted)) && part.text[0] === wanted[0] && /\p{L}/u.test(part.text[1] ?? '')) part.text = `${wanted[0]} ${part.text.slice(1)}`
  }
  if (piece.kind === 'interview' && opens) {
    // Between its first and last words, an interview in the text face has nothing else in the sans face but questions.
    const parts = all()
    const until = parts.findLastIndex((part) => closingAt(part.text, piece.closing) !== undefined)
    for (const part of parts.slice(parts.indexOf(opens.part) + 1, Math.max(0, until))) {
      if (part.run && !part.run.face.serif && part.run.words >= 4 && ['note', 'standfirst'].includes(part.type) && !COLOPHON.test(part.text.trim()) && parts.some((other) => other.type === 'text' && other.run?.face.serif)) part.type = 'question'
    }
  }
  // The film's name over the title, or a line of the title, is in the heading already; a writer's name is a signature.
  const names = [piece.title, piece.film].map(matchKey).filter((name) => name.length >= 4)
  for (const number of pageNumbers) {
    const list = article.pages.get(number)
    for (const part of [...list]) {
      const key = matchKey(part.text.replace(/[•■]/gu, ''))
      if (!key || words(part.text) > 25) continue
      if (piece.authors?.some((name) => matchKey(name) === key || `et${matchKey(name)}` === key)) part.type = 'signature'
      else if (part.type === 'heading' && !part.run && (names.some((name) => key.length >= 5 && name.includes(key)) || /^\([^()]{2,30}\)$/u.test(part.text.trim()))) list.splice(list.indexOf(part), 1)
      else if (number === piece.pages[0] && part.run && names.some((name) => name === key || (part.type === 'heading' && key.length >= 4 && name.includes(key) && !(opens?.part.run && part.run.firstY > opens.part.run.firstY + 4)) || (key.length >= 12 && key.length <= name.length * 1.3 && titleLikeness(part.text, piece.film || piece.title) >= 0.9))) list.splice(list.indexOf(part), 1)
    }
  }
  // Last words run in with the place and date of the interview, in italics, were taken for small print.
  if (!prose().some(({ part }) => closingAt(part.text, piece.closing) !== undefined)) {
    const hidden = all().findLast((part) => part.type === 'note' && part.run?.face.serif && closingAt(part.text, piece.closing) !== undefined)
    if (hidden) hidden.type = 'text'
  }
  let closes = prose().map((place) => ({ ...place, at: closingAt(place.part.text, piece.closing) })).findLast((place) => place.at !== undefined)
  if (closes) {
    const read = prose().map(({ part }) => part)
    for (const part of read.slice(read.indexOf(closes.part) + 1)) {
      // Text of this piece past the words noted as its last: the note stopped a column short. It is kept, and reported.
      const { number } = prose().find((place) => place.part === part)
      apart.push(part)
      if (/^\d\s+\p{Lu}/u.test(part.text)) { part.type = 'note'; continue }
      if ((part.type === 'question' && piece.kind === 'interview') || part.run?.face.serif) {
        if (part.run?.face.italic > 0.6) { part.type = 'quote'; continue }
        // Past the mark that ends the piece there is nothing of it left.
        if (!shared(number) && !END_MARK.test(closes.part.text.slice(closes.at - 3))) continue
      }
      part.type = words(part.text) > 60 ? 'outside' : 'note'
    }
    // The note stopped a sentence or two short of the place and date of the interview: those still end the text.
    const placed = words(closes.part.text.slice(closes.at)) > 25 ? COLOPHON_INSIDE.exec(closes.part.text.slice(closes.at)) : undefined
    if (placed) closes.at += placed.index
    const rest = closes.part.text.slice(closes.at)
    if (words(rest) > 25 && closes.part.run?.face.serif && !COLOPHON.test(rest.trim())) apart.push({ text: rest })
    // The note stopped a sentence short: what is left is still set in the text face.
    else if (words(rest) >= 4 && /[.!?…»]\s*$/u.test(rest) && closes.part.run && tailInText(closes.part.run, rest)) closes.at = closes.part.text.length
    else if (/\p{L}{2}/u.test(rest)) {
      const list = article.pages.get(closes.number)
      closes.part.text = `${closes.part.text.slice(0, closes.at)}${END_MARK.test(rest) ? ' ■' : ''}`
      const left = rest.replace(/[■▪◼]/gu, '').trim()
      // The writer's name and the dates of a festival under it, run together.
      const writer = (piece.authors ?? []).find((author) => left.startsWith(author) && left.length > author.length + 3 && !/^\s*(?:,|et\s)/u.test(left.slice(author.length)))
      const name = writer ?? left
      list.splice(list.indexOf(closes.part) + 1, 0, { type: SIGNED.test(name) && words(name) <= 12 ? 'signature' : 'note', text: writer ?? rest.replace(/[■▪◼]/gu, '') }, ...(writer ? [{ type: 'note', text: left.slice(writer.length).trim() }] : []))
      apart.push({ text: rest })
    }
  }
  // A word misread in the note: the piece still stops on the noted last word.
  if (!closes && piece.closing) {
    const final = prose().at(-1)
    const word = matchKey(piece.closing.trim().split(/\s+/u).at(-1))
    if (final && word.length >= (final.part.run?.endMark ? 3 : 5) && matchKey(final.part.text).endsWith(word)) closes = final
  }
  const loose = apart.reduce((sum, part) => sum + words(part.text), 0)
  const begins = opens ?? (first?.type === 'standfirst' ? first : undefined)
  if ((piece.opening && !begins) || (piece.closing && !closes) || loose > 60) {
    (check.againstReading ??= []).push({ title: piece.title || piece.film, page: piece.pages[0] - offset, opening: Boolean(begins), closing: Boolean(closes), apart: loose })
  }
}

const RUBRIQUES = /^(?:notes sur d[’']autres films|disparitions?|nouvelles du monde|festivals?|courrier des lect\w+|avec les cahiers|hors salles|en bref|brèves)$/iu
const NAME = /^\p{Lu}[\p{L}’'.-]+(?:\s+(?:\p{Lu}[\p{L}’'.-]+|de|du|d[’']|von|van|le|la))*\s+\p{Lu}[\p{L}’'.-]+$/u

/**
 * The pieces of an issue.
 *   toc      entries from parseCahiersToc (printed page numbers)
 *   pages    Map of PDF page number → readCahiersPage(...)
 *   offset   PDF page number minus printed page number (0 when the cover is page 1)
 *   first    the first page after the contents and masthead that can carry a piece
 *   reading  what was noted on the pages themselves (cahiers-reading.mjs); it overrules the contents page
 * Returns { articles, check }. An article's `blocks` are per page: { page, parts: [{ type, text }] } with
 * type 'text' | 'heading' | 'credits'; the caller cleans the text and builds the stored record.
 */
/** Where the first words of a piece stand on a page: the story and the line in it. */
function findOpening(page, opening) {
  const wanted = matchKey(opening)
  if (wanted.length < 4) return undefined
  let best
  for (const run of page.runs) {
    const keys = run.items.map((item) => matchKey(item.str))
    const found = findKey(keys.join(''), wanted)
    if (!found || (best && found.errors >= best.errors)) continue
    let at = 0
    let count = 0
    while (at < keys.length - 1 && count + keys[at].length <= found.start) { count += keys[at].length; at += 1 }
    // A drop cap, or letters the match key leaves out, still belong to the first word.
    while (at > 0 && !keys[at - 1] && !run.items[at - 1].eol && /\p{L}|[«“"]/u.test(run.items[at - 1].str)) at -= 1
    // « Claire Inventée : … », the number of a question: a story starts with its line.
    while (at > 0 && !run.items[at - 1].eol && (run.items[at - 1].size >= 16.5 || Math.abs(run.items[at - 1].y - run.items[at].y) < run.items[at].size * 0.6)) at -= 1
    best = { run, at, errors: found.errors }
  }
  return best
}

const BANNER = /^(?:courrier des lect\p{L}+|hors salles|festivals?|journal|cahier critique|(?:éditions\s+)?(?:(?:dvd|blu[- ]?ray|livres?|ressorties?)[\s/]*)+)$/iu
const TAGS = /^(?:(?:RESSORTIE|DVD|BLU[- ]?RAY|LIVRE|S|COFFRET|\/)\s*)+(?=\p{Lu}|[«“"\p{N}])/u
const bold = (item) => !isSerif(item.font) && /Bold|Bd|Black|Heavy|Semibold/u.test(item.font ?? '')

/** The lines in bold at the head of a story, grouped by their size and capitals, and where the rest starts. */
function boldLead(run, heavy = bold) {
  const groups = []
  let at = 0
  while (at < run.items.length) {
    let end = at
    while (end < run.items.length - 1 && !run.items[end].eol && Math.abs(run.items[end + 1].y - run.items[at].y) < run.items[at].size * 0.6) end += 1
    const line = run.items.slice(at, end + 1).filter((item) => item.str.trim())
    if (!line.length || !line.every(heavy)) break
    const size = Math.max(...line.map((item) => item.size))
    const capitals = !/\p{Ll}/u.test(joinItems(line))
    const last = groups.at(-1)
    if (last && Math.abs(last.size - size) < 0.5 && last.capitals === capitals) last.end = end + 1
    else groups.push({ at, end: end + 1, size, capitals })
    at = end + 1
  }
  return { groups, rest: at }
}

/**
 * What the eye tells apart at once on the page and a story's outline does not: the title over a news item,
 * the question before the first speaker's name, the writer's name printed under the title, a running head.
 */
function tidyParts(article, pageNumbers, reading) {
  const { piece } = article.entry
  const news = /^nouvelles du monde/iu.test(piece.title ?? '')
  const deaths = /^disparitions?/iu.test(piece.title ?? '')
  const rubrique = readingKind(piece) === 'rubrique'
  const lists = pageNumbers.map((number) => article.pages.get(number))
  for (const list of lists) {
    for (const part of [...list]) {
      if (!part.run || !['text', 'heading', 'question', 'standfirst'].includes(part.type)) continue
      const { run } = part
      const { groups, rest } = boldLead(run, rubrique && !news ? (item) => /Bold|Bd|Black|Heavy|Semibold/u.test(item.font ?? '') : bold)
      if (!groups.length) continue
      const size = run.items.slice(rest).find((item) => item.str.trim())?.size ?? 9
      const pieces = []
      let from = 0
      if (news) {
        for (const group of groups) {
          if (group.size < size + 0.6 && !(group.capitals && words(joinItems(run.items.slice(group.at, group.end))) <= 2 && group.at === 0 && groups.length > 1)) break
          pieces.push({ type: 'heading', text: joinItems(run.items.slice(group.at, group.end)) })
          from = group.end
        }
      } else if (rest < run.items.length && !rubrique) {
        const next = run.items.slice(rest)
        const speaks = bold(next[0]) && /^(?:[^.!?]{2,60}|(?:\p{Ll}?\p{Lu}\p{Ll}{0,2}\.?[\s-]?){2,4})\s?:\s*$/u.test(`${joinItems(next.slice(0, next.findIndex((item) => !bold(item) && item.str.trim())))}${/^\s*:/u.test(next.find((item) => !bold(item) && item.str.trim())?.str ?? '') ? ':' : ''}`)
        if (speaks) { pieces.push({ type: groups.every((group) => group.capitals) && words(joinItems(run.items.slice(0, rest))) <= 10 ? 'heading' : 'question', text: joinItems(run.items.slice(0, rest)) }); from = rest }
      }
      // In a column of films to see, each one's title and year.
      else if (rubrique && rest < run.items.length && /\((?:19|20)\d\d\)\s*$/u.test(joinItems(run.items.slice(0, rest)))) { pieces.push({ type: 'heading', text: joinItems(run.items.slice(0, rest)) }); from = rest }
      if (!pieces.length) continue
      // The signature and the place of an interview may have been taken off its end already.
      const lead = joinItems(run.items.slice(0, from))
      if (!part.text.startsWith(lead.trimEnd())) continue
      const left = part.text.slice(lead.trimEnd().length).trimStart()
      const tail = left.trim() ? [{ ...part, type: 'text', text: left }] : []
      list.splice(list.indexOf(part), 1, ...pieces, ...tail)
    }
    // A speaker introduced over two lines: « Claire Inventée (autrice et co-/scénariste) : ».
    for (let index = 0; index < list.length - 1; index += 1) {
      const [part, next] = [list[index], list[index + 1]]
      if (part.type !== 'question' || next.type !== 'text' || !next.run || /[.!?…»:)]\s*$/u.test(part.text) || !bold(next.run.items[0]) || !/^[^.!?\n]{1,60}\)?\s?:/u.test(next.text)) continue
      next.text = `${part.text.trimEnd()}\n${next.text}`
      list.splice(index, 1)
    }
    // The country's name on a line of its own opens the item under it.
    for (let index = 0; news && index < list.length - 1; index += 1) {
      const [part, next] = [list[index], list[index + 1]]
      if (next.type !== 'text' || !['text', 'heading'].includes(part.type) || !part.run || part.run.face.bold < 0.9 || /[.!?…]\s*$/u.test(part.text) || !part.text.trim()) continue
      next.text = `${part.text.trimEnd()}\n${next.text}`
      list.splice(index, 1)
      index -= 1
    }
  }
  // What a person put right on the page itself: a story's kind or place, or a title the outline missed.
  for (const fix of reading.corrections ?? []) {
    if (fix.late || !pageNumbers.includes(fix.page) || !(fix.starts || (fix.insert && (fix.before || fix.after)))) continue
    const list = article.pages.get(fix.page)
    const at = (words) => (words === '*' ? 0 : list.findIndex((part) => (fix.exact ? matchKey(part.text) === matchKey(words) : matchKey(part.text).startsWith(matchKey(words)))))
    const index = fix.starts ? at(fix.starts) : -1
    if (fix.starts ? index < 0 : at(fix.before ?? fix.after) < 0) continue
    if (fix.join) { if (index > 0) list[index - 1].text = `${list[index - 1].text.trimEnd()}\n${list.splice(index, 1)[0].text}`; continue }
    const part = fix.starts ? list.splice(index, 1)[0] : { type: 'heading', text: fix.insert.replaceAll('\n', PARAGRAPH) }
    part.fixed = true
    if (fix.type) part.type = fix.type
    const anchor = fix.before ? at(fix.before) : fix.after ? at(fix.after) : -1
    list.splice(anchor < 0 ? index : fix.after ? anchor + 1 : anchor, 0, part)
  }
  for (const list of lists) {
    for (let index = 0; index < list.length - 1; index += 1) {
      const [part, next] = [list[index], list[index + 1]]
      // A centred introduction comes in pieces: the next line carries on the sentence.
      if (part.type === 'standfirst' && next.type === 'standfirst' && (/,\s*$/u.test(part.text) || (!/[.!?…:»]\s*$/u.test(part.text) && /^\s*[(«\p{Ll}]/u.test(next.text)))) {
        next.text = `${part.text.trimEnd()}\n${next.text}`
        list.splice(index, 1)
        index -= 1
      }
    }
  }
  // A sentence cut in two by the foot of a column.
  for (const list of lists) {
    for (let index = 0; index < list.length - 1; index += 1) {
      const [part, next] = [list[index], list[index + 1]]
      if (part.type !== 'text' || next.type !== 'text' || part.fixed || next.fixed) continue
      // The next column may start on a name, a title in quotation marks or a bracket; not on a speaker or a greeting.
      const runsOn = /[\p{L}\d,)*]\s*$/u.test(part.text) && /^\s*\p{Ll}/u.test(next.text)
      const onName = words(part.text) > 12 && /[\p{L}]\s*$/u.test(part.text) && /^\s*[\p{Lu}\d«(]/u.test(next.text)
        && !/^\s*(?:[\p{L}.’'-]+\s){0,3}[\p{L}.’'-]+\s?:/u.test(next.text) && !/^\s*Ch(?:er|ère)s?\s/u.test(next.text)
      if (!runsOn && !onName) continue
      next.text = `${part.text.trimEnd()}\n${next.text.trimStart()}`
      list.splice(index, 1)
      index -= 1
    }
  }
  const all = () => lists.flat()
  for (const list of rubrique ? lists : []) {
    for (let index = 0; index < list.length - 1; index += 1) {
      const [part, next] = [list[index], list[index + 1]]
      if (part.type !== 'heading' || next.type !== 'heading' || !/^\s*(?:de\s|d[’'])/u.test(next.text)) continue
      next.text = `${part.text.trimEnd()}\n${next.text}`
      list.splice(index, 1)
    }
  }
  if (/lect\p{L}+/iu.test(piece.section ?? '') || /^courrier/iu.test(piece.title ?? '') || all().some((part) => LETTERS_ADDRESS.test(part.text.trim()) || /^courrier des lect/iu.test(part.text.trim()))) {
    for (const part of all()) if (part.run && part.type === 'heading' && LETTER_SIGNED.test(part.text.trim())) part.type = 'signature'
  }
  const first = all().findIndex((part) => part.type === 'text' || part.type === 'question')
  const names = [piece.title, piece.film, `${piece.film ?? ''} ${piece.title ?? ''}`].map((name) => matchKey(name)).filter((name) => name.length >= 4)
  const signed = (text) => (piece.authors ?? []).some((name) => matchKey(text).includes(matchKey(name)) || titleLikeness(text, name) >= 0.8)
  for (const [index, part] of all().entries()) {
    if (part.fixed) continue
    // Two writers sign together.
    if (part.type === 'note' && first >= 0 && index > first && piece.authors?.length > 1 && words(part.text) <= piece.authors.length * 4 && piece.authors.every((name) => matchKey(part.text).includes(matchKey(name)))) { part.type = 'signature'; continue }
    if (!rubrique && part.type === 'heading' && /^(?:par|avec)\s\p{Lu}/u.test(part.text.trim()) && (piece.authors ?? []).filter((name) => matchKey(part.text).includes(matchKey(name))).length >= Math.min(2, piece.authors.length)) { part.type = 'outside'; continue }
    const text = part.text.replace(/\s+/gu, ' ').trim()
    const before = first < 0 || index < first
    if (['heading', 'standfirst', 'note', 'question'].includes(part.type) && BANNER.test(text) && !(rubrique && index > 0 && !before)) part.type = 'outside'
    else if (part.type === 'quote' && /^\([^()]{3,30}\)$/u.test(text)) part.type = 'note'
    else if (part.type === 'quote' && rubrique && !/^[«“"]/u.test(text)) part.type = 'heading'
    else if (rubrique) {
      const next = all()[index + 1]
      if (deaths && part.type === 'signature' && next && ['text', 'note'].includes(next.type)) part.type = 'heading'
    } else if (before) {
      const bare = text.replace(TAGS, '')
      if ((part.type === 'signature' || (part.type === 'heading' && /^par\s/u.test(text))) && signed(text)) part.type = 'outside'
      else if (['heading', 'note', 'standfirst'].includes(part.type) && words(text) <= 25 && names.some((name) => name === matchKey(bare) || (matchKey(bare).length >= 8 && matchKey(bare).length <= name.length * 1.3 && titleLikeness(bare, name) >= 0.9))) part.type = 'outside'
      else if (part.type === 'quote' && !part.run && !/^[«“"]/u.test(text) && words(text) >= 14) part.type = 'standfirst'
      else if (part.type === 'note' && part.run && part.run.face.italic > 0.7 && /^[«“"]/u.test(text)) part.type = 'quote'
      else if (part.type === 'note' && part.run && !part.run.footnote && part.run.face.italic > 0.7 && part.run.face.serif && words(text) >= 14 && /[.!?…]$/u.test(text) && !COLOPHON.test(text)) part.type = 'standfirst'
    }
  }
  for (const part of all()) if (part.type === 'credits') article.credits.unshift(part.text)
}

/** Whether what was noted as the film of a piece is the line of small print under a book's or a disc's title. */
function isReference({ title, film }) {
  const [name, line] = [matchKey(title), matchKey(film)]
  return /^(?:de\s|d[’']|par\s|sous la direction)/u.test(film) || (line.startsWith(name) && line.length > name.length) || /\b(?:DVD|Blu-ray|Coffret|[ÉEé]ditions?|[Vv]ersions? restaurées?)(?!\p{L})/u.test(film)
}

/** The starts of an issue's pieces as they were read on the pages. */
function startsFromReading({ reading, listed, pages, offset, check }) {
  const { matched, unmatched } = matchContents(reading.pieces, listed, offset)
  const taken = new Set()
  const starts = []
  // A frame that jumps over a column where something else stands can carry two pieces, or one out of order.
  for (const page of pages.values()) {
    for (let index = 0; index < page.runs.length; index += 1) {
      const run = page.runs[index]
      const at = run.breaks.find((candidate) => {
        const from = run.items[candidate - 1].x
        const to = run.items[candidate].x
        return to - from > 250 || page.runs.some((other) => other !== run && other.face.serif && other.words >= 12 && other.firstX > Math.min(run.lineX ?? from, from) + 50 && other.firstX < to - 50)
      })
      if (at) page.runs.splice(index, 1, ...splitRun(run, at))
    }
  }
  // A story whose last words stand on the page after those noted for it goes on to that page.
  for (const piece of reading.pieces) {
    const wanted = matchKey(piece.closing)
    if (wanted.length < 10) continue
    const holds = (number) => (pages.get(number)?.runs ?? []).some((run) => matchKey(run.text).includes(wanted))
    const last = Math.max(...piece.pages)
    if (piece.pages.some(holds)) continue
    const beyond = [last + 1, last + 2].find(holds)
    if (beyond) { piece.pages = [...piece.pages, beyond]; (check.extended ??= []).push({ title: piece.title || piece.film, page: beyond - offset }) }
  }
  for (const [index, piece] of reading.pieces.entries()) {
    const line = matched.get(index)
    const entry = { ...(line ?? { tail: '' }), kind: 'entry', section: piece.section || line?.section || '', title: piece.title || piece.film, author: piece.authors.join(', '), line, piece }
    const tocPage = line?.page === undefined ? undefined : line.page + offset
    const own = [...piece.pages].sort((left, right) => left - right)
    const titlePage = own.includes(piece.titlePage) ? piece.titlePage : own[0]
    const page = pages.get(titlePage)
    let found
    for (const name of [piece.title, piece.film, piece.tag]) {
      if (!found && page && matchKey(name).length >= 3) found = locate({ title: name, tail: '' }, pages, { from: titlePage, to: titlePage, tocPage: titlePage, taken })
    }
    // Two stories set in one frame are told apart where the second one starts.
    const openings = own.map((number) => ({ number, found: pages.get(number) && findOpening(pages.get(number), piece.opening) })).filter((candidate) => candidate.found)
    const opening = openings.sort((left, right) => left.found.errors - right.found.errors || left.number - right.number)[0]
    if (opening) {
      let { run } = opening.found
      const { at } = opening.found
      if (at > 0) {
        const list = pages.get(opening.number).runs
        const [head, tail] = splitRun(run, at)
        list.splice(list.indexOf(run), 1, head, tail)
        run = tail
      }
      run.opens = run.opens ?? piece
    } else if (piece.opening) check.notLocated.push({ title: entry.title, page: titlePage - offset, reason: '文字层里没找到看图时记下的正文开头' })
    if (found) {
      taken.add(`${titlePage}:${found.block.order}`)
      const cluster = found.block.label || found.block.strong ? { x0: found.block.x0, x1: found.block.x1, y0: found.block.y0, y1: found.block.y1, blocks: [] } : headingCluster(page, found.block)
      starts.push({ entry, index, tocPage, page: titlePage, located: true, label: Boolean(found.block.label || found.block.strong), matched: found.block, ...cluster })
    } else if (opening?.number === titlePage) {
      const run = pages.get(titlePage).runs.find((candidate) => candidate.opens === piece)
      const box = run ?? opening.found.run
      starts.push({ entry, index, tocPage, page: titlePage, located: true, label: true, x0: box.x0, x1: box.x1, y0: box.firstY - box.face.size, y1: box.firstY, blocks: [] })
    } else starts.push({ entry, index, tocPage, page: titlePage, located: false, x0: 0, x1: Infinity, y0: 0, y1: 0, blocks: [], passive: own.length && reading.pieces.some((other) => other !== piece && other.pages.includes(titlePage)) })
    check.located += line ? 1 : 0
    if (line && tocPage !== undefined && !own.includes(tocPage)) check.pageDiffers.push({ title: entry.title, tocPage: line.page, foundPage: titlePage - offset })
  }
  check.unlisted = reading.pieces.filter((_, index) => !matched.has(index)).map((piece) => ({ title: piece.title || piece.film, page: piece.pages[0] - offset }))
  for (const entry of unmatched) check.notLocated.push({ title: entry.title, ...(entry.page !== undefined ? { tocPage: entry.page } : {}), reason: '目录有这一行，看图记录里没有单独对应的一篇' })
  return starts
}

export function segmentCahiersIssue({ toc, pages, offset = 0, first, pageCount, reading: noted }) {
  // A column of short pieces opens on the first words of its first one and stops on the last words of its last.
  const reading = noted && { ...noted, pieces: noted.pieces.map((piece) => (piece.items?.length ? { ...piece, opening: piece.opening || piece.items[0].opening || '', closing: piece.closing || piece.items.at(-1).closing || '' } : { ...piece })) }
  // Who signs in the issue, notices and letters included: « Claire Inventée (Lyon) ».
  const contributors = new Set((reading?.pieces ?? []).flatMap((piece) => [...(piece.authors ?? []), ...(piece.items ?? []).map((item) => item.author ?? '')])
    .flatMap((name) => [name, name.replace(/\s*\(.*$/u, '')]).map(matchKey).filter((name) => name.length >= 7))
  const check = { tocEntries: 0, located: 0, byTag: [], pageTop: [], pageDiffers: [], notLocated: [], withoutText: [], withoutEndMark: [], uncovered: [], frontMatter: [], authorDiffers: [], roughEdges: [], cleanEdges: 0, pictureText: [] }
  const pdfPage = (printed) => (printed === undefined ? undefined : printed + offset)
  // Sections the contents lists with a page and no piece under them are pieces themselves (« Avec les Cahiers »).
  // So is a section that only names its subject (« Événement », then « Les films les plus attendus »).
  const listed = []
  for (const [index, entry] of toc.entries()) {
    if (entry.kind === 'entry') { listed.push(entry); continue }
    if (entry.kind !== 'section' || entry.page === undefined) continue
    const end = toc.findIndex((candidate, at) => at > index && candidate.kind === 'section')
    const inside = toc.slice(index + 1, end < 0 ? toc.length : end)
    if (inside.some((candidate) => candidate.kind === 'entry')) continue
    const subject = inside.find((candidate) => candidate.kind === 'group')
    listed.push({ ...entry, kind: 'entry', title: subject?.title ?? entry.title, tail: '', author: '', sectionOnly: true })
  }
  check.tocEntries = listed.length
  const groupPage = new Map()
  const sectionPage = new Map()
  for (const entry of toc) {
    if (entry.kind === 'section' && entry.page !== undefined) sectionPage.set(entry.section, pdfPage(entry.page))
    if (entry.kind === 'group' && entry.page !== undefined) groupPage.set(entry.title, pdfPage(entry.page))
  }

  const starts = reading ? startsFromReading({ reading, listed, pages, offset, check }) : []
  const taken = new Set()
  let floor = first
  const missed = []
  for (const [index, entry] of (reading ? [] : listed).entries()) {
    const tocPage = pdfPage(entry.page)
    const nextToc = pdfPage(listed.slice(index + 1).find((candidate) => candidate.page !== undefined)?.page)
    const from = Math.max(floor, tocPage !== undefined ? tocPage - 3 : floor)
    const to = Math.min(pageCount, tocPage !== undefined ? tocPage + 2 : nextToc ?? floor + 4, nextToc !== undefined ? Math.max(nextToc, tocPage ?? 0) : pageCount)
    const found = locate(entry, pages, { from, to, tocPage, taken })
    if (!found) { missed.push({ entry, tocPage, index }); continue }
    taken.add(`${found.page}:${found.block.order}`)
    const page = pages.get(found.page)
    const cluster = found.block.label || found.block.strong ? { x0: found.block.x0, x1: found.block.x1, y0: found.block.y0, y1: found.block.y1, blocks: [] } : headingCluster(page, found.block)
    starts.push({ entry, index, tocPage, page: found.page, located: true, label: Boolean(found.block.label || found.block.strong), matched: found.block, ...cluster })
    floor = found.page
    check.located += 1
    if (tocPage !== undefined && tocPage !== found.page) check.pageDiffers.push({ title: entry.title, tocPage: entry.page, foundPage: found.page - offset })
  }
  // A title that is nowhere on the pages: the piece starts at the top of the page the contents gives, as
  // long as that page lies between the pieces found before and after it. Columns that carry no title of
  // their own (« Notes sur d’autres films ») always start this way.
  for (const { entry, tocPage, index } of missed) {
    // The contents can list two neighbours in the other order: the title is looked for again around its page.
    const again = tocPage !== undefined ? locate(entry, pages, { from: Math.max(first, tocPage - 2), to: Math.min(pageCount, tocPage + 2), tocPage, taken }) : undefined
    if (again) {
      taken.add(`${again.page}:${again.block.order}`)
      const cluster = again.block.label || again.block.strong ? { x0: again.block.x0, x1: again.block.x1, y0: again.block.y0, y1: again.block.y1, blocks: [] } : headingCluster(pages.get(again.page), again.block)
      starts.push({ entry, index, tocPage, page: again.page, located: true, label: Boolean(again.block.label || again.block.strong), matched: again.block, ...cluster })
      check.located += 1
      if (tocPage !== again.page) check.pageDiffers.push({ title: entry.title, tocPage: entry.page, foundPage: again.page - offset })
      continue
    }
    const before = Math.max(first, ...starts.filter((start) => start.located && start.index < index).map((start) => start.page))
    const after = Math.min(pageCount, ...starts.filter((start) => start.located && start.index > index).map((start) => start.page))
    const column = RUBRIQUES.test(entry.title.trim()) || entry.sectionOnly
    // A Journal piece opens on a tag in capitals (« FESTIVAL. ») that need not repeat the contents line:
    // when the page the contents gives has exactly one such tag left, the piece starts there.
    const tags = tocPage !== undefined && tocPage >= before && tocPage <= after && pages.get(tocPage)
      ? labelItems(pages.get(tocPage)).filter((tag) => tag.dot && !taken.has(`${tocPage}:${tag.order}`) && !starts.some((start) => start.page === tocPage && Math.abs(start.y0 - tag.y0) < 20))
      : []
    if (!column && tags.length === 1) {
      const [tag] = tags
      taken.add(`${tocPage}:${tag.order}`)
      starts.push({ entry, index, tocPage, page: tocPage, located: true, label: true, matched: tag, x0: tag.x0, x1: tag.x1, y0: tag.y0, y1: tag.y1, blocks: [] })
      check.byTag.push({ title: entry.title, tocPage: entry.page, tag: tag.text })
      continue
    }
    if (tocPage !== undefined && tocPage >= before && tocPage <= after && !starts.some((start) => start.page === tocPage)) {
      starts.push({ entry, index, tocPage, page: tocPage, located: false, x0: 0, x1: Infinity, y0: 0, y1: 0, blocks: [] })
      if (column) check.pageTop.push({ title: entry.title, tocPage: entry.page })
      else check.notLocated.push({ title: entry.title, tocPage: entry.page, reason: '页面上没找到这个标题，按目录页码从该页页首起' })
    } else {
      check.notLocated.push({ title: entry.title, ...(entry.page !== undefined ? { tocPage: entry.page } : {}), reason: entry.page === undefined ? '目录没给页码，页面上也没找到标题，未切出' : '页面上没找到标题，目录页码处已有别的文章起头或与前后文章的位置矛盾，未切出' })
    }
  }

  // What comes before the first listed piece (editorial, letters): one piece per running head or banner.
  // A page that names nothing new carries on the piece before it; subscription pages come before the editorial.
  const firstStart = Math.min(...starts.map((start) => start.page), pageCount + 1)
  let front
  for (let number = first; !reading && number < firstStart; number += 1) {
    const page = pages.get(number)
    const proseWords = (page?.runs ?? []).filter((run) => !run.sheet).reduce((sum, run) => sum + run.words, 0)
    const bannerOnly = (front || number > first) && page && page.display.some((block) => block.size >= 40 && !/\p{Ll}/u.test(block.text) && block.y0 < 150)
    if (!page || (proseWords < 60 && !bannerOnly)) continue
    const banner = page.display.filter((block) => block.size >= 18 && !/\p{Ll}/u.test(block.text) && block.y0 < 150).sort((left, right) => left.y0 - right.y0)[0]
    // The page right after the contents is a subscription page; its banner names no piece.
    const label = (page.head || (front || number > first ? banner?.text : '') || '').replace(/\s+/gu, ' ').trim()
    const known = ['Éditorial', 'Courrier des lecteurs', 'Courrier des lectrices', ...toc.filter((candidate) => candidate.kind === 'section').map((candidate) => candidate.section)]
    let name = known.find((candidate) => matchKey(candidate) === matchKey(label)) ?? (label ? `${label.slice(0, 1)}${label.slice(1).toLocaleLowerCase('fr')}` : '')
    // The editorial is the first page of prose after the contents, with a title and a byline.
    if (!front && !name && page.bylines.length && proseWords >= 250 && number <= first + 2) name = 'Éditorial'
    if (!front && !name) continue
    if (front && (!name || front.entry.section === name)) continue
    const byline = page.bylines[0]
    const title = byline ? page.display.filter((block) => block !== banner && block.size >= 15 && block.y1 <= byline.y + 2).sort((left, right) => right.y1 - left.y1)[0] : undefined
    // The opening pages of a dossier carry its section as running head; the contents names its subject.
    const section = toc.find((candidate) => candidate.kind === 'section' && matchKey(candidate.section) === matchKey(name))
    const subject = section && toc[toc.indexOf(section) + 1]?.kind === 'group' ? toc[toc.indexOf(section) + 1].title : ''
    front = { entry: { kind: 'entry', section: section?.section ?? name, title: title?.text || subject || name, tail: '', author: '', front: true, ...(subject ? { group: subject } : {}) }, index: -1, tocPage: undefined, page: number, located: true, x0: 0, x1: Infinity, y0: 0, y1: 0, blocks: [], byline, front: true }
    starts.push(front)
    check.frontMatter.push({ title: front.entry.title, page: number - offset })
  }
  starts.sort((left, right) => left.page - right.page || left.y0 - right.y0)

  const articles = starts.map((start) => ({ start, entry: start.entry, open: true, endMark: false, pages: new Map(), credits: [], subheads: 0, numeric: 0, bodyItems: 0, serif: 0, words: 0, lastBold: '' }))
  const byStart = new Map(starts.map((start, index) => [start, articles[index]]))
  for (const article of reading ? articles : []) article.plate = plateOf(article.entry.piece)
  const partsOf = (article, number) => {
    if (!article.pages.has(number)) article.pages.set(number, [])
    return article.pages.get(number)
  }
  const unassigned = new Map()
  let current
  for (let number = first; number <= pageCount; number += 1) {
    const page = pages.get(number)
    if (!page) continue
    // Pages to look up are put together from their lines, apart from the stories that share the page with them.
    const standing = starts.filter((start) => start.page === number && !start.passive)
    const plates = reading ? articles.filter((article) => article.plate && article.entry.piece.pages.includes(number)) : []
    for (const article of plates) {
      const { start, plate } = article
      const title = start.page === number && start.located ? { x: start.x0, y: start.y0 } : undefined
      const others = articles.filter((other) => !other.plate && other.entry.piece.pages.includes(number))
      const boxes = others.filter((other) => other.start.page === number && (!title || other.start.y0 > title.y + 20)).flatMap((other) => {
        const opening = page.runs.find((run) => run.opens === other.entry.piece)
        return other.start.located && other.start.y0 > 0 ? [{ x: other.start.x0, y: other.start.y0 }] : opening ? [{ x: opening.x0, y: opening.firstY - 18 }] : []
      })
      const items = plateItems(plate, page, { title, shared: others.length > 0, boxes })
      const blocks = plateBlocks(plate, items, { title: article.entry.title, paragraph: PARAGRAPH })
      if (!blocks.length) continue
      const taken = new Set(items.map((item) => item.order))
      page.runs = page.runs.filter((run) => run.items.filter((item) => taken.has(item.order)).length < run.items.length * 0.5)
      page.display = page.display.filter((block) => !items.some((item) => item.size >= 12.6 && item.x >= block.x0 - 2 && item.x <= block.x1 && item.y >= block.y0 - 2 && item.y <= block.y1 + 2))
      article.pages.set(number, blocks.map((block) => ({ ...block, plate: true })))
    }
    const isPlate = (article) => plates.includes(article) && article.pages.get(number)?.[0]?.plate
    const here = standing.filter((start) => !isPlate(byStart.get(start)))
    // Read on the pages, a piece is known to stand on this one or not; an advertisement in between is skipped.
    const running = reading ? articles.filter((article) => article.start.page < number && article.entry.piece.pages.includes(number) && !isPlate(article)) : []
    const incoming = reading ? running.findLast((article) => article.open) ?? running.at(-1) : current
    if (reading && incoming) incoming.open = incoming.open || Math.max(...incoming.entry.piece.pages) > number
    const closers = reading ? articles.filter((article) => Math.max(...article.entry.piece.pages) === number && article.entry.piece.closing) : []
    const pick = (x0, x1, y, dropCap, standfirst) => {
      const above = here.filter((start) => start.y0 <= y + 3)
      if (above.length) {
        const over = above.filter((start) => x0 < start.x1 + 15 && x1 > start.x0 - (reading && !start.entry.piece.opening ? 5 : 15))
        const nearest = (over.length ? over : above).sort((left, right) => right.y0 - left.y0)[0]
        // The close of the piece before can stand in the columns to the left of a title, level with it.
        if (!over.length && !dropCap && incoming?.open && x1 <= nearest.x0 + 5 && (y <= nearest.y1 || (reading && !nearest.entry.piece.opening))) return incoming
        return byStart.get(nearest)
      }
      if (dropCap && here.length) return byStart.get([...here].sort((left, right) => Math.abs(left.y0 - y) - Math.abs(right.y0 - y))[0])
      // A standfirst sits just above its title: short, in one block, and not the close of a story.
      const under = standfirst && here.filter((start) => start.located && start.y0 >= standfirst.y1 - 6 && start.y0 - standfirst.y1 <= 75 && x0 < start.x1 + 15 && x1 > start.x0 - 15)
        .sort((left, right) => left.y0 - right.y0)[0]
      if (under) return byStart.get(under)
      if (incoming && (incoming.open || !here.length)) return incoming
      // The piece before has closed: this belongs to the one whose title comes last before it, reading by columns.
      const before = here.filter((start) => start.x0 < x0 - 50 || (start.x0 <= x0 + 5 && start.y0 <= y + 3)).sort((left, right) => right.x0 - left.x0 || right.y0 - left.y0)[0]
      return here.length ? byStart.get(before ?? here[0]) : incoming
    }
    let ended
    const placed = []
    // A page with a few words and no title of a piece is an advertisement or a picture page.
    // The last lines of a piece still open are told apart by the magazine's text face.
    const quiet = !here.length && page.runs.filter((run) => !run.sheet).reduce((sum, run) => sum + run.words, 0) < 40
      && !(incoming?.open && page.runs.some((run) => run.items.some((item) => isSerif(item.font))))
    // Once a piece has closed on its end mark, a page with no title only carries on a column of short pieces
    // (text face, or another end mark); anything else there is an advertisement or a form.
    // The same goes for a page with nothing in the text face after a piece set in it.
    const inTextFace = page.runs.filter((run) => run.face.serif && !run.sheet).reduce((sum, run) => sum + run.words, 0)
    const table = /CONSEIL\s*DES\s*DIX/iu.test(page.head)
    const after = !here.length && incoming && (!page.head || table) && incoming.serif >= 150 && incoming.serif >= incoming.words * 0.6 && inTextFace < (incoming.open ? 10 : 40)
    // Stories are taken column by column, so that a piece is seen to close before what follows it is placed.
    const inOrder = byColumns(page.runs)
    for (const run of inOrder) {
      const known = reading && (articles.find((article) => article.entry.piece === run.opens)
        ?? closers.find((article) => run.words >= 4 && findKey(matchKey(run.text), matchKey(article.entry.piece.closing), { last: true })))
      const found = known || (run.sheet && ended) ? known || ended : !reading && (quiet || after) ? undefined : pick(run.x0, run.x1, run.firstY, run.dropCap, run.words <= 110 && !run.endMark && !run.items.some((item) => isSerif(item.font)) ? run : undefined)
      // The introduction printed over or above the opening picture, before any title: the page is that piece's.
      const pieces = reading && !found && run.words >= 12 ? articles.filter((article) => article.entry.piece.pages.includes(number) && !isPlate(article)) : []
      const owner = found ?? (pieces.length === 1 ? pieces[0] : undefined)
      if (!owner) { unassigned.set(number, (unassigned.get(number) ?? 0) + run.words); continue }
      placed.push({ run, owner })
      if (run.sheet) {
        // A film sheet opens on its film in capitals: it goes with that review, not with the one it stands closest to.
        const film = matchKey(run.text.match(/^(?:[^\p{Ll}\s(]+\s+)+/u)?.[0] ?? '')
        const named = film.length >= 4 ? articles.find((article) => article.entry.piece?.pages.includes(number) && matchKey(article.entry.piece.film ?? '').startsWith(film)) : undefined
        ;(named ?? owner).credits.push(run.text)
        continue
      }
      partsOf(owner, number).push({ type: 'text', text: run.text, order: run.order, y: run.firstY, x: run.firstX, run })
      owner.lastBold = run.lastBold
      if (run.face.serif) owner.serif += run.words
      owner.words += run.words
      if (run.endMark) { owner.open = false; owner.endMark = true; ended = owner }
      // A signature closes a piece that prints no end mark.
      else if (run.signed || (run.face.bold > 0.7 && run.face.serif && run.words <= 12 && SIGNED.test(run.text.trim()))) owner.open = false
    }
    // Two pieces on a page, read column by column: what comes before a piece's first words belongs to the
    // one before it, and what comes after its last words to the one that follows.
    if (reading) {
      const marks = inOrder.map((run) => {
        const opens = articles.find((article) => run.opens === article.entry.piece)
        const closes = closers.find((article) => run.words >= 4 && findKey(matchKey(run.text), matchKey(article.entry.piece.closing), { last: true }))
        return { opens, closes }
      })
      for (const entry of placed) {
        const at = inOrder.indexOf(entry.run)
        const { owner } = entry
        if (marks[at].opens || marks[at].closes || entry.run.sheet) continue
        const opened = marks.findIndex((mark) => mark.opens === owner)
        const closed = marks.findIndex((mark) => mark.closes === owner)
        const list = owner.entry.piece.kind !== 'list' && !entry.run.face.serif ? articles.find((article) => article.entry.piece.kind === 'list' && article.entry.piece.pages.includes(number) && !isPlate(article)) : undefined
        if (!list && entry.run.words < 12) continue
        const early = opened >= 0 && at < opened && (list || entry.run.face.serif || entry.run.words > 90 || marks.some((mark, index) => index > at && index < opened && mark.closes))
        const late = closed >= 0 && at > closed && (list || entry.run.face.serif)
        if (!early && !late) continue
        let target
        if (list) target = list
        else if (early) target = marks.slice(at + 1, opened).find((mark) => mark.closes)?.closes ?? marks.slice(0, at).findLast((mark) => mark.opens && !marks.slice(0, at).some((other) => other.closes === mark.opens))?.opens ?? (incoming !== owner && !marks.slice(0, at).some((mark) => mark.closes === incoming) ? incoming : undefined)
        else target = marks.slice(closed + 1, at).findLast((mark) => mark.opens)?.opens ?? marks.slice(at + 1).find((mark) => mark.closes)?.closes ?? marks.slice(at + 1).find((mark) => mark.opens)?.opens ?? marks.slice(0, at).findLast((mark) => mark.opens && mark.opens !== owner && !marks.some((other) => other.closes === mark.opens))?.opens
        if (!target || target === owner) continue
        const parts = owner.pages.get(number)
        const part = parts.find((candidate) => candidate.run === entry.run)
        parts.splice(parts.indexOf(part), 1)
        if (!parts.length) owner.pages.delete(number)
        partsOf(target, number).push(part)
        entry.owner = target
      }
    }
    // A footnote belongs to the text it stands under.
    for (const entry of placed.filter(({ run }) => run.footnote)) {
      const above = placed.filter(({ run }) => !run.footnote && !run.sheet)
        .flatMap(({ run, owner }) => run.items.filter((item) => item.y < entry.run.firstY && item.x < entry.run.x1 && item.x + (item.w || 0) > entry.run.x0).map((item) => ({ y: item.y, owner })))
        .sort((left, right) => right.y - left.y)[0]
      if (!above || above.owner === entry.owner) continue
      const parts = entry.owner.pages.get(number)
      const [part] = parts.splice(parts.findIndex((candidate) => candidate.run === entry.run), 1)
      if (!parts.length) entry.owner.pages.delete(number)
      partsOf(above.owner, number).push(part)
      entry.owner = above.owner
    }
    for (const article of new Set(placed.map((entry) => entry.owner))) {
      article.numeric += page.numeric / Math.max(1, new Set(placed.map((entry) => entry.owner)).size)
      article.bodyItems += page.bodyItems / Math.max(1, new Set(placed.map((entry) => entry.owner)).size)
    }
    // Titles inside a piece: the items of a column (« Notes sur d’autres films ») or its intertitles.
    const used = new Set(here.flatMap((start) => [start.matched, ...(start.blocks ?? []).filter((block) => !(start.matched && RUBRIQUES.test(start.entry.title.trim()) && block.size <= start.matched.size * 0.8))]))
    for (const block of page.display) {
      if (used.has(block) || block.size > (here.some((start) => start.entry.piece?.kind === 'rubrique') || incoming?.entry.piece?.kind === 'rubrique' ? 26 : 24) || block.text.length < 3) continue
      const owner = pick(block.x0, block.x1, block.y1, false)
      if (!owner) continue
      const under = placed.filter((entry) => entry.owner === owner && !entry.run.sheet && entry.run.firstY >= block.y1 - 2 && entry.run.x0 < block.x1 + 10 && entry.run.x1 > block.x0 - 10)
        .sort((left, right) => left.run.firstY - right.run.firstY)
      // A notice that goes on into the next column passes under the title of the one that follows it there.
      const below = under.find((entry) => entry.run.firstX <= block.x1 + 10 && entry.run.firstX >= block.x0 - 120) ?? under[0]
      if (!below) continue
      const parts = partsOf(owner, number)
      const at = parts.findIndex((part) => part.order === below.run.order)
      parts.splice(at < 0 ? parts.length : at, 0, { type: 'heading', text: block.text, size: block.size })
      owner.subheads += 1
    }
    if (here.length) current = byStart.get(here.at(-1))
    // Stories in reading order: column by column, each from where it starts.
    for (const article of new Set(placed.map((entry) => entry.owner))) {
      const parts = article.pages.get(number)
      if (!parts) continue
      const stories = []
      for (const part of parts) {
        if (part.type !== 'text') continue
        // A story that jumps over a column where another story of the piece stands was set in two frames:
        // the column in between is read between them.
        let piece = part
        for (let index = 0; index < piece.run.breaks.length; index += 1) {
          const at = piece.run.breaks[index]
          const from = piece.run.items[index ? piece.run.breaks[index - 1] : 0].x
          const to = piece.run.items[at].x
          const top = Math.min(...piece.run.items.map((item) => item.y))
          if (!parts.some((other) => other.type === 'text' && other !== part && other.x > from + 50 && other.x < to - 50 && other.run.y1 > top - 2)) continue
          const [head, tail] = splitRun(piece.run, at)
          stories.push({ ...piece, text: head.text, run: head, lead: piece === part ? [] : undefined, order: piece === part ? part.order : head.order })
          piece = { type: 'text', text: tail.text, order: tail.order, y: tail.firstY, x: tail.firstX, run: tail }
          index = -1
        }
        stories.push({ ...piece, lead: piece === part ? [] : undefined })
      }
      for (const story of stories) story.lead ??= []
      let pending = []
      for (const part of parts) {
        if (part.type === 'heading') pending.push(part)
        else { stories.find((story) => story.order === part.order).lead = pending; pending = [] }
      }
      const ordered = byColumns(stories, (story) => story.run).flatMap(({ lead, ...story }) => [...lead, story])
      const notes = ordered.filter((part) => part.run?.footnote)
      for (const part of notes) part.type = 'note'
      article.pages.set(number, [...ordered.filter((part) => !notes.includes(part)), ...notes])
    }
    // Columns are read from the left: what stands to the right of the column where the piece before closes
    // belongs to a piece that starts on this page, even above its title's line.
    const carried = !reading && incoming && here.length ? incoming.pages.get(number) : undefined
    const closing = carried?.find((part) => part.run && (part.run.endMark || part.run.signed || (part.run.face.bold > 0.7 && part.run.face.serif && part.run.words <= 12 && SIGNED.test(part.run.text.trim()))))
    if (closing) {
      const closeX = closing.run.items.at(-1).x
      for (const part of [...carried]) {
        if (!part.run || part === closing || part.run.firstX <= closeX + 50 || part.run.sheet) continue
        const before = here.filter((start) => start.x0 < part.run.firstX - 50 || (start.x0 <= part.run.firstX + 5 && start.y0 <= part.run.firstY + 3))
          .sort((left, right) => right.x0 - left.x0 || right.y0 - left.y0)[0]
        if (!before) continue
        carried.splice(carried.indexOf(part), 1)
        const target = byStart.get(before)
        const list = partsOf(target, number)
        list.push(part)
        list.sort((left, right) => (left.run && right.run ? Math.round(left.x / 70) - Math.round(right.x / 70) || left.y - right.y : 0))
      }
      if (!carried.length) incoming.pages.delete(number)
    }
    // A piece does not open in the middle of a sentence: such lines under its title close the piece before.
    if (!reading && incoming?.open) {
      for (const start of here) {
        const article = byStart.get(start)
        const parts = article.pages.get(number)
        if (!parts || article.pages.size !== 1 || !incoming.open) continue
        const opening = parts.find((part) => part.run?.face.serif && part.run.words >= 12)
        if (!opening || opening.run.dropCap || !/^[«\s]*\p{Ll}/u.test(opening.text)) continue
        parts.splice(parts.indexOf(opening), 1)
        if (!parts.length) article.pages.delete(number)
        partsOf(incoming, number).push(opening)
        incoming.lastBold = opening.run.lastBold
        if (opening.run.endMark) { incoming.open = false; incoming.endMark = true } else if (opening.run.signed) incoming.open = false
      }
    }
  }

  // A double-page picture before a piece belongs to it when the contents opens its section or film there.
  const covered = new Set(articles.flatMap((article) => [...article.pages.keys(), ...(article.entry.piece?.pages ?? [])]))
  const seenGroup = new Set()
  const seenSection = new Set()
  for (const article of articles) {
    const { entry } = article
    if (reading) { article.openers = entry.piece.pages.filter((number) => !article.pages.has(number)); continue }
    // Only the first piece of a film or of a section takes the opening spread printed for it.
    const anchor = Math.min(
      entry.group && !seenGroup.has(`${entry.section}|${entry.group}`) ? groupPage.get(entry.group) ?? Infinity : Infinity,
      entry.section && !seenSection.has(entry.section) ? sectionPage.get(entry.section) ?? Infinity : Infinity,
      article.start.tocPage ?? Infinity,
    )
    if (entry.group) seenGroup.add(`${entry.section}|${entry.group}`)
    if (entry.section) seenSection.add(entry.section)
    article.openers = []
    for (let number = article.start.page - 1; number >= first && number >= anchor && !covered.has(number) && !(unassigned.get(number) >= 40); number -= 1) {
      article.openers.unshift(number)
      covered.add(number)
    }
  }
  // Picture pages inside a piece, and those that follow it before the next one starts, stay with it.
  for (const [index, article] of articles.entries()) {
    const own = [...article.pages.keys()]
    if (reading || !own.length) { article.pictures = []; continue }
    const nextStart = articles.slice(index + 1).find((candidate) => candidate.pages.size || candidate.openers.length)
    const limit = nextStart ? Math.min(nextStart.start.page, ...nextStart.openers) : Math.max(...own) + 1
    article.pictures = []
    for (let number = Math.min(article.start.page, ...own); number < limit; number += 1) {
      if (covered.has(number) || (unassigned.get(number) ?? 0) > 0) { if (number > Math.max(...own)) break; continue }
      const page = pages.get(number)
      // Past the last page of text, only pages that are pictures (no advertisement copy) are kept.
      if (number > Math.max(...own) && (!article.entry.section || (page?.runs.length ?? 0) > 0)) break
      article.pictures.push(number)
      covered.add(number)
    }
  }

  // A signature printed after the mark that closes a piece is that writer's, whatever column comes next.
  for (const article of reading ? articles : []) {
    for (const [number, list] of article.pages) {
      for (const part of [...list]) {
        if (!part.run || part.run.words > 8 || part.run.face.bold < 0.7) continue
        const by = (other) => other.entry.piece.authors?.some((name) => matchKey(name) === matchKey(part.text))
        const writer = !by(article) && articles.find((other) => other !== article && by(other) && other.pages.has(number))
        if (!writer) continue
        list.splice(list.indexOf(part), 1)
        writer.pages.get(number).push(part)
      }
    }
    // Words the page shows that neither its text layer nor the recognition gave (white on a red ground).
    for (const fix of reading.corrections ?? []) {
      if (!fix.insert || fix.before || fix.after || !fix.piece || matchKey(article.entry.piece.title || article.entry.piece.film) !== matchKey(fix.piece)) continue
      // Put in by hand, a page of a list takes the place of what was read there.
      if (article.plate && !partsOf(article, fix.page).some((part) => part.fixed)) article.pages.set(fix.page, [])
      partsOf(article, fix.page).push({ type: fix.type ?? 'text', text: `${fix.insert.replaceAll('\n', PARAGRAPH)}\n`, fixed: true, plate: Boolean(article.plate) })
    }
    // Two things run together on the page: the words where the second one starts.
    for (const fix of reading.corrections ?? []) {
      const list = fix.split && article.pages.get(fix.page)
      const part = list && list.find((candidate) => candidate.text.replace(/\s+/gu, ' ').includes(fix.split))
      if (!part) continue
      const at = part.text.search(new RegExp(fix.split.split(' ').map(escapeWords).join('\\s+'), 'u'))
      if (at <= 0) continue
      const tail = { ...part, run: undefined, type: fix.type ?? part.type, text: part.text.slice(at), fixed: true }
      part.text = part.text.slice(0, at)
      list.splice(list.indexOf(part) + 1, 0, tail)
    }
    for (const fix of reading.corrections ?? []) {
      const from = fix.piece && fix.starts && article.pages.get(fix.page)
      const target = from && articles.find((other) => other !== article && matchKey(other.entry.piece.title || other.entry.piece.film) === matchKey(fix.piece))
      const part = target && from.find((candidate) => matchKey(candidate.text).startsWith(matchKey(fix.starts)))
      if (!part) continue
      from.splice(from.indexOf(part), 1)
      if (fix.type) Object.assign(part, { type: fix.type, fixed: true })
      if (fix.type === 'standfirst') partsOf(target, fix.page).unshift(part)
      else partsOf(target, fix.page).push(part)
    }
  }

  // A page laid out as a poster (the members of a jury round their portraits) is put down whole, in the order it is read.
  for (const fix of reading?.corrections ?? []) {
    const article = fix.parts && articles.find((other) => other.entry.piece && matchKey(other.entry.piece.title || other.entry.piece.film) === matchKey(fix.piece))
    if (article) article.pages.set(fix.page, fix.parts.map(({ type, text }) => ({ type, text: `${text.replaceAll('\n', PARAGRAPH)}\n`, fixed: true, plate: true })))
  }

  const endMarks = [...pages.values()].reduce((sum, page) => sum + page.runs.filter((run) => run.endMark).length, 0)
  const result = []
  for (const article of articles) {
    const { entry, start } = article
    const pageNumbers = [...article.pages.keys()].sort((left, right) => left - right)
    const stories = pageNumbers.flatMap((number) => article.pages.get(number))
    const opens = stories.find((part) => part.run && part.run.opens === entry.piece && entry.piece)?.run
    const main = opens && entry.piece.kind === 'article' && opens.face.bold < 0.5 && opens.words >= 20 && stories.filter((part) => part.run && part.run.face.serif === opens.face.serif && Math.abs(part.run.face.size - opens.face.size) <= 0.5).reduce((sum, part) => sum + part.run.words, 0) >= 0.4 * stories.reduce((sum, part) => sum + (part.run?.words ?? 0), 0) ? opens.face : mainFace(stories.filter((part) => part.run).map((part) => part.run))
    for (const part of [...stories]) {
      if (part.plate) continue
      if (part.run) {
        part.type = roleOf(part.run, main)
        if (part.type !== 'text') continue
        const list = article.pages.get(pageNumbers.find((number) => article.pages.get(number).includes(part)))
        if (part.run.initials) {
          part.text = part.run.unsigned
          list.splice(list.indexOf(part) + 1, 0, { type: 'signature', text: part.run.initials })
        }
        if (part.run.signed) {
          part.text = part.run.unsigned
          list.splice(list.indexOf(part) + 1, 0, { type: 'signature', text: part.run.signed }, ...(part.run.colophon ? [{ type: 'note', text: part.run.colophon }] : []))
        }
        // Where and when an interview took place, who translated it: the last lines, not the last sentence.
        const lines = part.text.replace(/\n+$/u, '').split('\n')
        const from = lines.findLastIndex((line) => COLOPHON.test(line))
        if (from > 0 && lines.length - from <= 5 && !END_MARK.test(lines.slice(from).join(' '))) {
          part.text = `${lines.slice(0, from).join('\n')}\n`
          list.splice(list.indexOf(part) + 1, 0, { type: 'note', text: `${lines.slice(from).join('\n')}\n` })
        }
      }
      // A sentence in display type inside a piece is lifted from it, not a title.
      else if (part.type === 'heading' && (/^[«“"]/u.test(part.text) || words(part.text) > 14)) part.type = 'quote'
      // The piece's own title, set again in a smaller line, is not an intertitle.
      else if (part.type === 'heading' && !RUBRIQUES.test(entry.title.trim()) && titleLikeness(part.text.replace(/\s*\(\d{4}\)\s*$/u, ''), entry.title) >= 0.8) part.type = 'outside'
    }
    const sequence = pageNumbers.flatMap((number) => article.pages.get(number))
    // In an interview a bold line that is not a question is still the interviewer speaking.
    if (sequence.filter((part) => part.type === 'question').length >= 3) {
      for (const part of sequence) if (part.type === 'heading' && part.run && (part.run.words >= 5 || (part.run.words >= 2 && /\p{Ll}/u.test(part.text) && /[.?!…]\s*$/u.test(part.text)))) part.type = 'question'
    }
    // Outside an interview a short bold line that asks something is an intertitle: « Quelle censure ? »; so is one among several in an interview told under headings.
    else if (entry.piece && (entry.piece.kind !== 'interview' || sequence.filter((part) => part.type === 'question').length < 2 && sequence.filter((part) => part.type === 'heading').length >= 3)) {
      for (const part of sequence) if (part.type === 'question' && part.run && part.run.words <= 14) part.type = 'heading'
    }
    else if (entry.piece?.kind === 'interview' && sequence.some((part) => part.type === 'question')) {
      for (const part of sequence) if (part.type === 'heading' && part.run && part.run.words >= 6 && /[.?!…]\s*$/u.test(part.text)) part.type = 'question'
    }
    for (const part of sequence) if (part.type === 'question' && part.run && part.run.words <= 10 && !/\p{Ll}/u.test(part.text)) part.type = 'heading'
    for (const [index, part] of sequence.entries()) {
      // The source of an epigraph is set under it.
      if (part.type === 'text' && sequence[index - 1]?.type === 'quote' && part.run && !part.run.dropCap && part.run.words <= 14 && !/[.!?…]\s*$/u.test(part.text.replace(/\d{4}\.\s*$/u, ''))) part.type = 'quote'
    }
    // Nothing but the signature, the film sheet and small print follows the end mark of a piece.
    const closedAt = article.endMark && !entry.group ? sequence.findLastIndex((part) => part.run?.endMark) : -1
    if (closedAt >= 0 && !sequence.slice(closedAt + 1).some((part) => part.type === 'text')) {
      // An introduction centred over the columns is read after them, and still stands above the first line.
      const opening = sequence.find((part) => part.type === 'text' && part.run)?.run
      const over = (part) => part.run && opening && article.pages.get(pageNumbers[0]).includes(part) && part.run.y1 < opening.firstY - 8
      for (const part of sequence.slice(closedAt + 1)) if (['standfirst', 'quote', 'heading', 'question'].includes(part.type) && !over(part)) part.type = COLOPHON.test(part.text.trim()) ? 'note' : 'outside'
    }
    if (reading && !stories.some((part) => part.plate)) {
      trimToReading(article, pageNumbers, check, offset, (number) => articles.some((other) => other !== article && other.pages.has(number)))
      tidyParts(article, pageNumbers, reading)
      const list = pageNumbers.flatMap((number) => article.pages.get(number))
      for (const [index, part] of list.entries()) {
        if (part.fixed) continue
        // Under the title of a notice, who made the film and when it opens: the film sheet in two lines.
        if (['question', 'heading', 'note', 'standfirst'].includes(part.type) && words(part.text) <= 60 && /(?:Avec|Documentaire)\b/u.test(part.text) && /(?:Sortie le|Diffusion sur|\d ?h ?\d\d|^\p{Lu}[\p{L}-]+(?:, \p{Lu}[\p{L}-]+)*, \d{4})/u.test(part.text.replace(/\s+/gu, ' '))) {
          const at = /^(?:de |d[’'])/u.test(part.text) || part.type !== 'heading' ? 0 : part.text.search(/\s(?:de\s|d[’'])\p{Lu}.*\b(?:Avec|Documentaire)\b/su)
          if (at >= 0) article.credits.push(part.text.slice(at).trim())
          if (at > 0) part.text = part.text.slice(0, at)
          else if (at === 0) part.type = 'outside'
          continue
        }
        // « Entretien avec Claire Inventée » under the title of an interview.
        if (part.type === 'heading' && index <= 2 && /^Entretien avec \p{Lu}/u.test(part.text) && words(part.text) <= 12) { part.type = 'outside'; continue }
        if (part.type === 'question' && words(part.text) <= 10 && !/\p{Ll}/u.test(part.text)) part.type = 'heading'
        else if (['text', 'heading'].includes(part.type) && words(part.text) <= 45 && (COLOPHON.test(part.text.trim()) || /^Nous reviendrons sur/u.test(part.text))) part.type = 'note'
        // The name under a letter or a notice; the first line of the next one is never a contributor's name.
        else if (part.type === 'heading' && index > 0 && ['text', 'note', 'question'].includes(list[index - 1].type) && (/^la rédaction$/iu.test(part.text.trim()) || contributors.has(matchKey(part.text)))) part.type = 'signature'
      }
    } else for (const part of sequence) if (part.type === 'credits') article.credits.unshift(part.text)
    if (reading) for (const number of pageNumbers) {
      const list = article.pages.get(number)
      for (const fix of reading.corrections ?? []) {
        const at = fix.join && fix.page === number ? list.findIndex((part) => matchKey(part.text).startsWith(matchKey(fix.starts))) : -1
        if (at > 0) list[at - 1].text = `${list[at - 1].text.trimEnd()}\n${list.splice(at, 1)[0].text}`
        // A kind or a place that can only be put right once the titles of the page stand in it.
        const named = (words) => list.findIndex((part) => matchKey(part.text).startsWith(matchKey(words)))
        if (!fix.late || fix.page !== number || named(fix.starts) < 0) continue
        const [part] = fix.after ? list.splice(named(fix.starts), 1) : [list[named(fix.starts)]]
        if (fix.type) Object.assign(part, { type: fix.type, fixed: true })
        if (fix.after) list.splice(named(fix.after) + 1, 0, part)
      }
      for (const part of [...list]) {
        if (part.type === 'standfirst' && !part.fixed && words(part.text) <= 60 && !/^\s*\p{Lu}{4,}\./u.test(part.text) && PUBLISHED.test(part.text.trim())) { part.type = 'note'; continue }
        if (!part.plate && !part.fixed && ['text', 'heading', 'standfirst', 'question', 'note'].includes(part.type) && INITIALS.test(part.text.trim())) { part.type = 'signature'; continue }
        // Where and when an interview took place, as the last paragraph of its last answer.
        const paragraphs = part.type === 'text' && !part.plate ? part.text.trimEnd().split(PARAGRAPH) : []
        if (paragraphs.length > 1 && COLOPHON.test(paragraphs.at(-1).trim()) && words(paragraphs.at(-1)) <= 45) {
          part.text = paragraphs.slice(0, -1).join(PARAGRAPH)
          list.splice(list.indexOf(part) + 1, 0, { type: 'note', text: paragraphs.at(-1) })
        }
        if (part.type === 'text' && words(part.text) <= 45 && (COLOPHON.test(part.text.trim()) || /^\*\s?\p{Lu}/u.test(part.text))) { part.type = 'note'; continue }
        // « … la lampe éteinte. J.F. »: the writer's initials at the end of the last line.
        const signed = ['text', 'standfirst'].includes(part.type) && !part.plate && /(?<=[.!?…»”])\s+((?:\p{Lu}\p{Ll}?\.(?:\s?-?)){1,3}\p{Lu}\p{Ll}?\.?)\s*©?\s*$/u.exec(part.text)
        if (signed) {
          part.text = part.text.slice(0, signed.index)
          list.splice(list.indexOf(part) + 1, 0, { type: 'signature', text: signed[1] })
        }
      }
      for (let index = 0; index < list.length - 1; index += 1) {
        const part = list[index]
        // A caption left out of the running text does not part the two.
        const next = list.slice(index + 1).find((other) => other.type !== 'outside' && other.type !== 'credits' && other.text.trim())
        if (!next || part.type !== next.type || !['text', 'standfirst'].includes(part.type) || part.plate || next.plate || (part.type === 'text' && (part.fixed || next.fixed))) continue
        // « près du phare | à la tombée… »: a column that opens on a small letter goes on from the one before.
        if (!/^\s*\p{Ll}/u.test(next.text) || !/[\p{L}\d,.)»”]\s*$/u.test(part.text)) continue
        next.text = `${part.text.trimEnd()}\n${next.text}`
        list.splice(index, 1)
        index -= 1
      }
    }
    const text = pageNumbers.flatMap((number) => article.pages.get(number).filter((part) => part.type === 'text' || part.type === 'question').map((part) => part.text)).join('\n')
    const wordCount = words(text)
    const label = entry.front ? entry.title : entry.title
    // A ranking has no running text of its own; its entries still count as what the page carries.
    const carried = sequence.filter((part) => part.run && part.type !== 'outside').reduce((sum, part) => sum + part.run.words, 0)
    if (entry.piece ? entry.piece.opening && ['article', 'interview'].includes(entry.piece.kind) && wordCount < 5 : !pageNumbers.length || carried < 5) {
      check.withoutText.push({ title: label, ...(entry.page !== undefined ? { tocPage: entry.page } : {}), page: start.page - offset })
      if (!article.openers.length && !pageNumbers.length) continue
    }
    const list = article.numeric >= 20 && article.numeric / Math.max(1, article.bodyItems) >= 0.1
    const rubrique = RUBRIQUES.test(entry.title.trim()) || (!entry.author && article.subheads >= 5)
    const kind = entry.piece ? readingKind(entry.piece) : list ? 'list' : rubrique ? 'rubrique' : wordCount < 60 ? 'visual' : 'article'
    const review = /^(?:de\s|d[’'])/u.test(entry.tail)
    const headline = start.located && !start.label && start.blocks?.length
      ? [...start.blocks].filter((block) => titleLikeness(block.text, `${entry.title} ${entry.tail}`) < 0.72 && titleLikeness(block.text, entry.title) < 0.72 && !(entry.group && titleLikeness(block.text, entry.group) >= 0.6) && block.size >= 16 && !block.serif)
        .sort((left, right) => right.size - left.size)[0]?.text
      : undefined
    const pageByline = (start.byline ?? (start.front ? undefined : undefined))?.name ?? ''
    let author = entry.author || tocAuthor(entry.tail) || pageByline
    let authorSource = entry.author ? (entry.piece ? 'page' : 'sommaire') : pageByline ? 'page' : ''
    if (entry.author && pageByline && matchKey(entry.author) !== matchKey(pageByline)) check.authorDiffers.push({ title: label, toc: entry.author, page: pageByline })
    const signedBy = sequence.findLast((part) => part.type === 'signature' && !INITIALS.test(part.text.trim()))?.text.trim() ?? article.lastBold
    if (!author && (kind === 'article' || kind === 'visual') && NAME.test(signedBy) && signedBy.split(/\s+/u).length <= 4) {
      author = signedBy
      authorSource = 'signature'
    }
    const interview = /(?:Entretien|Propos|Conversation)\s+(?:réalisé|recueilli|mené)e?s?\s+par\s+(\p{Lu}[\p{L}’'.-]+(?:\s+(?:et\s+)?\p{Lu}[\p{L}’'.-]+){1,4})/u.exec(text.slice(-600).replace(/-\n\s*/gu, '-').replace(/\s+/gu, ' '))
    if (!author && interview && kind === 'article' && /entretien|conversation|rencontre|propos/iu.test(`${entry.title} ${entry.tail}`)) { author = interview[1]; authorSource = 'entretien' }
    // Reviews and signed features close on ■ in the issues that print it; Journal pieces close on a signature.
    if (endMarks >= 5 && kind === 'article' && !article.endMark && !interview && (review || entry.author) && wordCount >= 150) check.withoutEndMark.push({ title: label, page: start.page - offset })
    // Reading order. What introduces the piece comes before its first line, wherever the page puts it;
    // small print goes after the text of its page instead of breaking a sentence between two columns.
    const firstTextPage = pageNumbers.find((number) => article.pages.get(number).some((part) => part.type === 'text'))
    const blocks = pageNumbers.map((number) => {
      // Anything longer than a banner that stays out of the piece is reported, so that someone looks at the page.
      for (const part of article.pages.get(number)) if (part.type === 'outside' && words(part.text) > 12) (check.leftOut ??= []).push({ title: label, page: number - offset, words: words(part.text), starts: part.text.trim().split(/\s+/u).slice(0, 5).join(' ') })
      let parts = article.pages.get(number).filter((part) => part.type !== 'credits' && part.type !== 'outside')
      if (kind === 'article' || kind === 'visual') {
        const body = parts.findIndex((part) => part.type === 'text')
        // « Intervenants » and the list under it stay together; so do a box and its title.
        const heads = new Set(parts.filter((part, index) => part.type === 'heading' && parts[index + 1]?.type === 'standfirst' && index < body))
        const boxed = new Set(parts.filter((part, index) => part.type === 'heading' && body >= 0 && index > body && parts[index + 1]?.type === 'note'))
        const from = parts.findIndex((part) => heads.has(part))
        const lead = number === firstTextPage ? [...(from < 0 ? [] : parts.slice(0, from).filter((part) => part.type === 'standfirst')), ...parts.filter((part, index) => heads.has(part) || (part.type === 'standfirst' && (from < 0 || index > from))), ...parts.filter((part, index) => part.type === 'quote' && (part.run || index < body))] : []
        // A reference under the title (publisher, release) stays where it is.
        const opened = parts.findIndex((part) => part.type === 'text')
        const small = parts.filter((part, index) => boxed.has(part) || (part.type === 'note' && !(number === firstTextPage && index < opened)))
        // A sentence lifted out and set large has no place in the order of the text: it heads its page.
        const lifted = parts.filter((part) => part.type === 'quote' && !part.run && !lead.includes(part))
        parts = [...lead, ...lifted, ...parts.filter((part) => !lead.includes(part) && !lifted.includes(part) && !small.includes(part)), ...small]
      }
      return { page: number, parts: parts.map((part) => ({ type: part.type, text: part.text, ...(part.run?.dropCap ? { dropCap: true } : {}), ...(part.run?.endMark ? { endMark: true } : {}) })) }
    })
    let edges
    if (kind === 'article' && wordCount >= 150) {
      const body = blocks.flatMap((block) => block.parts.filter((part) => part.type === 'text' || part.type === 'question'))
      const opening = body[0]?.text.trim() ?? ''
      const closing = (body.at(-1)?.text ?? '').replace(new RegExp(`[\\s${END_MARK.source.slice(1, -1)}]+$`, 'u'), '')
      const starts = []
      const ends = []
      if (!/^[\p{Lu}\p{N}«“"‘'(\[—–-]/u.test(opening)) starts.push('第一段不是从句首开始')
      if (body.filter((part) => part.dropCap).length === 1 && !body[0]?.dropCap) starts.push('首字下沉的那段不在最前面')
      if (!/[.!?…»”)\]]$/u.test(closing)) ends.push('最后一段没有停在句末')
      const closed = body.findLastIndex((part) => part.endMark)
      if (closed >= 0 && closed < body.length - 1 && !entry.group && review) ends.push('结束符后面还有正文')
      if (starts.length || ends.length) check.roughEdges.push({ title: label, page: start.page - offset, start: starts.join('；'), end: ends.join('；') })
      else check.cleanEdges += 1
      edges = { start: starts.join('；'), end: ends.join('；') }
    }
    // Under the title of a book or of a disc stands who made it and who sells it: that is no title.
    const reference = entry.piece?.film && entry.piece.title && isReference(entry.piece) ? entry.piece.film : undefined
    if (reference && blocks.length) {
      const told = matchKey(reference)
      const bare = matchKey(reference.replace(entry.piece.title, ''))
      // Noted down short (« … »), the line is taken from the page; an introduction that names the same people stays.
      const whole = /…\s*$/u.test(reference) && blocks[0].parts.find((part) => part.type !== 'text' && matchKey(part.text).startsWith(matchKey(reference.replace(/[\s,;]*…\s*$/u, ''))))
      const repeats = (part) => ['standfirst', 'note', 'heading'].includes(part.type) && (part === whole || told.includes(matchKey(part.text)) || (bare.length >= 12 && matchKey(part.text).includes(bare) && words(part.text) <= words(reference) + 6))
      blocks[0].parts = [{ type: 'note', text: whole ? whole.text : reference }, ...blocks[0].parts.filter((part) => !repeats(part))]
    }
    // The line under the title (« Entretien avec … »), or the title of the set it opens, comes first.
    if (entry.piece?.subtitle && blocks.length) blocks[0].parts.unshift({ type: 'standfirst', text: entry.piece.subtitle })
    const reviewed = entry.piece?.film && entry.piece.title && !reference && matchKey(entry.piece.film) !== matchKey(entry.piece.title)
    result.push({
      // A review goes by its film, with the title printed over it as headline, as the contents page lists it.
      title: entry.piece ? (reviewed ? entry.piece.film : entry.title) : entry.front ? entry.title : tocLineTitle(entry),
      tocTitle: entry.title,
      ...(entry.line ? { lineTitle: tocLineTitle(entry.line) } : {}),
      ...(entry.piece?.tag ? { tag: entry.piece.tag } : {}),
      section: entry.section || '',
      ...(entry.group ? { group: entry.group } : {}),
      author, authorSource, kind,
      ...(entry.piece ? (reviewed ? { headline: entry.piece.title } : {}) : review && headline ? { headline } : {}),
      ...(entry.page !== undefined ? { tocPage: entry.page } : {}),
      startPage: start.page,
      located: start.located,
      front: Boolean(entry.front),
      endMark: article.endMark,
      openers: article.openers,
      pages: [...new Set([...article.openers, ...pageNumbers, ...(article.pictures ?? [])])].sort((left, right) => left - right),
      blocks,
      ...(edges ? { edges } : {}),
      signature: authorSource === 'signature' ? author : '',
      credits: article.credits,
    })
  }

  for (let number = first; number <= pageCount; number += 1) {
    if (pages.get(number)?.onImage) check.pictureText.push({ page: number - offset, words: pages.get(number).onImage })
    if (covered.has(number)) continue
    const page = pages.get(number)
    const loose = unassigned.get(number) ?? 0
    const shown = (page?.display ?? []).length
    const inTextFace = (page?.runs ?? []).filter((run) => run.face.serif).reduce((sum, run) => sum + run.words, 0)
    check.uncovered.push({ page: number - offset, words: loose, reason: /CONSEIL\s*DES\s*DIX/iu.test(page?.head ?? '') ? '评分表（Le Conseil des dix），不是文章' : loose >= 40 && inTextFace < 10 && !page?.head ? '没有页眉也没有正文字体：广告、订阅页或版权页' : loose >= 60 ? '有正文但不属于任何目录条目' : shown || (page?.runs.length ?? 0) ? '只有图片、标题或广告，没有正文' : '空白页或整页图片' })
  }
  return { articles: result, check }
}
