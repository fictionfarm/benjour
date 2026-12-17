// What a person (or a model looking at the page images) noted while leafing through an issue: every piece
// with the title printed over it, its writer, its pages and its first and last words. The contents page
// misprints page numbers and names reviews by their film; a note made on the page itself does not.
//
// A reading is { number, pieces: [{ section, title, film, tag, authors, kind, pages, titlePage, opening,
// closing, items, note }], other: [{ pages, what }] }, page numbers being PDF pages. It quotes the magazine,
// so readings stay with the private library and never enter this repository.

import { matchKey, titleLikeness } from './cahiers-segment.mjs'

const KINDS = { article: 'article', interview: 'article', rubrique: 'rubrique', list: 'list', visual: 'visual' }
export const readingKind = (piece) => KINDS[piece.kind] ?? 'article'

/** Where `wanted` ends and starts in `text` (both as match keys), allowing for a few misread letters. */
export function findKey(text, wanted, { last = false } = {}) {
  if (wanted.length < 4) return undefined
  const exact = last ? text.lastIndexOf(wanted) : text.indexOf(wanted)
  if (exact >= 0) return { start: exact, end: exact + wanted.length, errors: 0 }
  if (wanted.length < 10) return undefined
  // Sellers: the cheapest edit distance of `wanted` against any stretch of `text`.
  const allowed = Math.floor(wanted.length * 0.22)
  let row = Array.from({ length: wanted.length + 1 }, (_, index) => ({ cost: index, start: 0 }))
  let best
  for (let at = 1; at <= text.length; at += 1) {
    const next = [{ cost: 0, start: at }]
    for (let index = 1; index <= wanted.length; index += 1) {
      const swap = { cost: row[index - 1].cost + (wanted[index - 1] === text[at - 1] ? 0 : 1), start: row[index - 1].start }
      const skip = { cost: row[index].cost + 1, start: row[index].start }
      const add = { cost: next[index - 1].cost + 1, start: next[index - 1].start }
      next.push([swap, skip, add].sort((left, right) => left.cost - right.cost)[0])
    }
    row = next
    const end = row[wanted.length]
    if (end.cost <= allowed && (!best || end.cost < best.errors || (last && end.cost === best.errors))) best = { start: end.start, end: at, errors: end.cost }
  }
  return best
}

/** The match key of a text with, for each of its letters, where that letter stands in the text. */
export function keyed(text) {
  let key = ''
  const at = []
  for (const { index, segment } of new Intl.Segmenter('fr', { granularity: 'grapheme' }).segment(String(text ?? ''))) {
    for (const letter of matchKey(segment)) { key += letter; at.push(index) }
  }
  return { key, at, length: String(text ?? '').length }
}

/** Where the piece's first words start in a text, and where its last words stop. */
export function openingAt(text, opening) {
  const source = keyed(text)
  const found = findKey(source.key, matchKey(opening))
  if (!found) return undefined
  let start = source.at[found.start]
  while (start > 0 && /[\p{L}\p{M}’'«“"]/u.test(text[start - 1])) start -= 1
  // The key leaves out f, i and l (the ligatures are lost in some issues), and « Il » with them.
  const short = /^[«“"\s]*([FILfil]{1,4})(?=[\s’'])/u.exec(opening)?.[1]
  if (short && new RegExp(`(?:^|[^\\p{L}])${short}\\s*$`, 'iu').test(text.slice(0, start))) start = text.slice(0, start).trimEnd().length - short.length
  // Whoever speaks first, or the number of the question answered, opens the line.
  start -= /(?:^|\n)\s*((?:\p{Lu}[\p{L}.’' -]{0,40}\s?:\s*|\d{1,2}\s*)[«“"]?\s*)$/u.exec(text.slice(0, start))?.[1].length ?? 0
  return start - (/[«“"]\s*$/u.exec(text.slice(0, start))?.[0].length ?? 0)
}
export function closingAt(text, closing) {
  const source = keyed(text)
  const found = findKey(source.key, matchKey(closing), { last: true })
  if (!found) return undefined
  let end = source.at[found.end - 1] + 1
  while (end < source.length && /[\p{L}\p{M}]/u.test(text[end])) end += 1
  return end + (/^[\s»”"’)\].!?…]*[»”"’)\].!?…]/u.exec(text.slice(end))?.[0].length ?? 0)
}

/** The line of the contents page each piece answers to, so that it keeps its identifier. */
export function matchContents(pieces, entries, offset = 0) {
  const pairs = []
  for (const [at, piece] of pieces.entries()) {
    for (const [index, entry] of entries.entries()) {
      const names = [piece.title, piece.film, `${piece.title} ${piece.film}`, ...(piece.tag && /^(?:journal|en marge|à la marge)/iu.test(piece.section) ? [piece.tag] : [])].filter((name) => matchKey(name).length >= 3)
      const wanted = [entry.title, `${entry.title} ${entry.tail ?? ''}`.trim(), ...(matchKey(entry.tail).length >= 8 ? [entry.tail] : [])]
      const likeness = Math.max(0, ...names.flatMap((name) => wanted.map((value) => titleLikeness(name, value))))
      const distance = entry.page === undefined ? 3 : Math.min(...piece.pages.map((page) => Math.abs(page - offset - entry.page)))
      // A line whose page is right but whose words are not those on the page: « Le top de la rédaction ».
      const score = likeness >= 0.6 ? likeness + 1 - Math.min(distance, 10) * 0.05 : distance === 0 && entry.page !== undefined && piece.pages[0] - offset === entry.page ? 0.5 + likeness : 0
      if (score > 0) pairs.push({ at, index, score })
    }
  }
  const result = new Map()
  const used = new Set()
  for (const { at, index } of pairs.sort((left, right) => right.score - left.score)) {
    if (result.has(at) || used.has(index)) continue
    result.set(at, entries[index])
    used.add(index)
  }
  return { matched: result, unmatched: entries.filter((_, index) => !used.has(index)) }
}

/**
 * An article that was already in the index keeps its number, which the learning records refer to: the same
 * title on one of the same pages. `articles` are changed in place; returns how many numbers were kept so.
 */
export function keepNumbers(articles, previous) {
  const now = new Set(articles.map((article) => article.id))
  const before = new Set(previous.map((article) => article.id))
  const names = (article) => [article.title, article.headline, article.title?.split(' · ').at(-1), `${article.headline ?? ''} ${article.title}`].filter((name) => matchKey(name ?? '').length >= 3)
  // « Le Phare » and « Le Phare de Paul Fictif », opening on the same page, are one piece.
  const longer = (one, two) => { const [short, long] = [matchKey(one), matchKey(two)].sort((left, right) => left.length - right.length); return short.length >= 3 && long.startsWith(short) ? 0.86 : 0 }
  const alike = (old, article) => Math.max(0, ...names(old).flatMap((one) => names(article).map((two) => Math.max(titleLikeness(one, two), old.pages[0] === article.pages[0] ? longer(one, two) : 0))))
  const pairs = previous.filter((old) => !now.has(old.id)).flatMap((old) => articles.filter((article) => !before.has(article.id) && article.pages.some((page) => old.pages.includes(page)))
    .map((article) => ({ old, article, score: alike(old, article) - Math.abs(article.pages[0] - old.pages[0]) * 0.01 })))
    .filter(({ score }) => score >= 0.85).sort((left, right) => right.score - left.score)
  const used = new Set()
  for (const { old, article } of pairs) {
    if (used.has(old.id) || used.has(article)) continue
    used.add(old.id)
    used.add(article)
    article.id = old.id
  }
  return used.size / 2
}
