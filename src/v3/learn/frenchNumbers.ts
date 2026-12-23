/* 听数字 (流利度): French numbers written out, the day's kinds of number one hears, and how a typed answer is read.
   The words are what is spoken and what is shown afterwards; digits alone would leave the reading to the voice. */

const UNITS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf']
const TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt']

/** 0 to 9 999, as France writes them (soixante-dix, quatre-vingts). `last` is false before another number word. */
export function numberWords(value: number, last = true): string {
  if (!Number.isInteger(value) || value < 0 || value > 9999) throw new RangeError('0–9999')
  if (value < 20) return UNITS[value]
  if (value < 100) {
    const ten = Math.floor(value / 10), rest = ten === 7 || ten === 9 ? value % 10 + 10 : value % 10
    if (rest === 0) return ten === 8 && last ? 'quatre-vingts' : TENS[ten]
    return ten < 8 && (rest === 1 || rest === 11) ? `${TENS[ten]} et ${UNITS[rest]}` : `${TENS[ten]}-${UNITS[rest]}`
  }
  const size = value < 1000 ? 100 : 1000, count = Math.floor(value / size), rest = value % size
  const head = size === 1000 ? (count === 1 ? 'mille' : `${numberWords(count, false)} mille`) : count === 1 ? 'cent' : `${UNITS[count]} cent${rest === 0 && last ? 's' : ''}`
  return rest === 0 ? head : `${head} ${numberWords(rest, last)}`
}

export const NUMBER_KINDS = [['tens', '70–99'], ['price', '价格'], ['time', '时间'], ['year', '年份'], ['phone', '电话']] as const
export type NumberKind = typeof NUMBER_KINDS[number][0]
/** `spoken` is read aloud, `shown` is the answer in figures. */
export interface HeardNumber { kind: NumberKind; spoken: string; shown: string }

const two = (value: number) => String(value).padStart(2, '0')
export function drawNumber(kind: NumberKind, random: () => number, previous?: string): HeardNumber {
  const between = (from: number, to: number) => from + Math.floor(random() * (to - from + 1))
  const make = (): HeardNumber => {
    if (kind === 'tens') { const value = between(70, 99); return { kind, spoken: numberWords(value), shown: String(value) } }
    if (kind === 'price') {
      const euros = between(2, 199), cents = between(1, 19) * 5
      return { kind, spoken: `${numberWords(euros)} euros ${numberWords(cents)}`, shown: `${euros},${two(cents)}` }
    }
    if (kind === 'time') {
      const hour = between(1, 23), minute = between(1, 59)
      const feminine = (value: number) => value === 1 || value === 21 ? `${numberWords(value)}e` : numberWords(value)
      return { kind, spoken: `${feminine(hour)} heure${hour > 1 ? 's' : ''} ${minute % 10 === 1 && minute !== 11 ? `${numberWords(minute)}e` : numberWords(minute)}`, shown: `${hour}:${two(minute)}` }
    }
    if (kind === 'year') { const value = between(1780, 2035); return { kind, spoken: `en ${numberWords(value)}`, shown: String(value) } }
    // 01 to 07 and 09, then four pairs: how a French number is said, two figures at a time.
    const pairs = [[1, 2, 3, 4, 5, 6, 7, 9][between(0, 7)], between(10, 99), between(10, 99), between(10, 99), between(10, 99)]
    return { kind, spoken: pairs.map((pair, index) => index === 0 ? `zéro ${numberWords(pair)}` : numberWords(pair)).join(', '), shown: pairs.map(two).join(' ') }
  }
  let next = make()
  for (let tries = 0; next.shown === previous && tries < 5; tries++) next = make()
  return next
}

/** Only the figures count: 12,5 · 12.50 · 12€50 are one price, 9:05 · 09h05 · 905 one time, spaces are free in a phone number. */
export function sameNumber(item: HeardNumber, answer: string): boolean {
  const figures = (text: string) => text.replace(/\D/gu, '')
  let given = answer.trim()
  if (item.kind === 'price') given = given.replace(/^(\d+)\s*[.,€]\s*(\d)$/u, '$1,$20')
  const a = figures(given), b = figures(item.shown)
  return a !== '' && (item.kind === 'phone' ? a === b : a.replace(/^0+/u, '') === b)
}

/** Numbers that sound close; each half is a button that says it. */
export const CLOSE_NUMBERS: [number, number][] = [[2, 12], [3, 13], [13, 16], [6, 16], [66, 76], [72, 92], [81, 91], [24, 84], [140, 1040], [600, 700],
  [5, 100], [4, 14], [7, 17], [60, 70], [63, 73], [80, 90], [68, 78], [74, 94], [104, 400]]
