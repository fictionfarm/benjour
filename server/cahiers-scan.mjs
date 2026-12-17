/**
 * A scanned issue has no text layer: Vision gives lines of text with a box each, and no typeface. These
 * lines are turned into the items readCahiersPage expects, so that a scanned issue is cut like the others.
 * What the magazine sets in its bold sans face (questions, names, film lines) shows as darker lines.
 */
const PAGE = 560
const SERIF = 'Bembo'
const SANS = 'TradeGothic'
// What a film's credits are made of, line by line.
const SHEET = /^(?:Réalisation|Scénario|Image|Son|Montage|Décors|Costumes|Musique|Interprétation|Production|Distribution|Durée|Sortie|Diffusion)(?!\p{L})/u
const isDark = (line) => (line.ink ?? 0) >= 0.215 && line.ink * line.h >= 2

/** The share of dark pixels in a line's box, on a page drawn on a canvas. */
export function lineInk(context, line, { width, height }) {
  const box = [line.x * width, line.y * height, line.w * width, line.h * height].map((value) => Math.max(0, Math.floor(value)))
  const { data } = context.getImageData(box[0], box[1], Math.max(1, box[2]), Math.max(1, box[3]))
  const tones = []
  for (let at = 0; at < data.length; at += 4) tones.push((data[at] + data[at + 1] + data[at + 2]) / 3)
  const paper = [...tones].sort((left, right) => left - right)[Math.floor(tones.length * 0.85)]
  return tones.filter((tone) => tone < paper - 90).length / tones.length
}

/** The commonest light colour of a picture: the paper, or what a text is printed on. */
export function paperTone({ data }) {
  const counts = new Map()
  for (let at = 0; at < data.length; at += 4) {
    if (data[at] + data[at + 1] + data[at + 2] < 480) continue
    const key = ((data[at] >> 2) << 16) | ((data[at + 1] >> 2) << 8) | (data[at + 2] >> 2)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  let [best, most] = [undefined, 0]
  for (const [key, count] of counts) if (count > most) { best = key; most = count }
  return best === undefined ? [0, 0, 0] : [(best >> 16) * 4, ((best >> 8) & 255) * 4, (best & 255) * 4]
}

/**
 * The lines of a block (each with the `tone` it stands on) without the words photographed with a picture: a
 * notebook, index cards, the facsimile of a page. Full lines of text on a colour of their own stay.
 */
export function withoutPictureWords(lines, paper) {
  const apart = lines.filter(({ tone }) => Math.max(...tone.map((value, index) => Math.abs(value - paper[index]))) >= 12)
  const lengths = apart.map((line) => line.text.length).sort((left, right) => left - right)
  const lower = apart.map((line) => line.text).join('').match(/\p{Ll}/gu)?.length ?? 0
  const prose = apart.length >= 3 && lengths[lengths.length >> 1] >= 24 && lower / Math.max(1, lengths.reduce((sum, value) => sum + value, 0)) > 0.6
  return prose ? lines : lines.filter((line) => !apart.includes(line))
}

const overlap = (one, two) => {
  const w = Math.min(one.x + one.w, two.x + two.w) - Math.max(one.x, two.x)
  const h = Math.min(one.y + one.h, two.y + two.h) - Math.max(one.y, two.y)
  return w > 0 && h > 0 ? (w * h) / Math.min(one.w * one.h, two.w * two.h) : 0
}

/** Recognised lines (x, y, w, h as shares of the page, `ink`) as the text items of a page. */
export function scanItems(lines, { width, height }) {
  const ratio = PAGE / width
  const tall = height * ratio
  const placed = lines.map((line) => ({ ...line, text: String(line.text ?? '').replace(/'/gu, '’').trim(), x: line.x * PAGE, w: line.w * PAGE, y: line.y * tall, h: line.h * tall }))
    .filter((line) => line.text && line.h / Math.max(0.1, line.w / line.text.length) <= 6)
    // The same words read twice: the surer reading stays.
    .filter((line, _, all) => !all.some((other) => other !== line && overlap(line, other) > 0.6 && ((other.confidence ?? 1) > (line.confidence ?? 1) || ((other.confidence ?? 1) === (line.confidence ?? 1) && other.text.length > line.text.length))))
  const items = []
  const middle = (values) => [...values].sort((left, right) => left - right)[values.length >> 1]
  const blocks = new Map()
  for (const line of placed) blocks.set(line.block, [...(blocks.get(line.block) ?? []), line])
  for (const [key, block] of blocks) {
    const width = middle(block.map((line) => line.w / line.text.length))
    const known = key !== undefined
    const sheet = known && block.filter((line) => SHEET.test(line.text)).length >= 3
    const caption = known && !sheet && block.length <= 3 && width < 3.45 && block.every((line) => !isDark(line))
    for (const line of block) {
      const text = line.text.replace(/i?(?:[\u1EA0-\u1EF9]i?)+\s*(?=\p{Lu})/gu, '.» ').replace(/[\u1EA0-\u1EF9]+/gu, ' ').replace(/(?<=[.!?…»”’)])\s*[•▪◾■]$/u, ' ■').trim()
      if (!text) continue
      const letter = line.w / text.length
      const dark = isDark(line)
      const capitals = !/\p{Ll}/u.test(text)
      // The names of films over a review are set larger, in the text face.
      const display = line.h >= 17 && letter >= 5.6 && !(text.length === 1) || (!dark && !capitals && letter >= 5.2 && line.h >= 9 && text.length >= 12 && block.length <= 3)
      const scribble = !dark && text.length >= 8 && (text.match(/\p{Ll}/gu) ?? []).length / text.length < 0.45
      const [name, size] = display ? [`${dark ? SANS : SERIF}-Bold`, Math.max(13, line.h * 0.8)]
        : line.y < 34 && capitals ? [`${SANS}-Bold`, 8]
          : sheet || letter < 2.75 ? [`${SANS}-Cn18`, 8]
            : caption || scribble || (!dark && letter < 3.3 && line.w > 300) ? [SANS, 7]
              : dark ? [`${SANS}-Bold`, letter >= 4.6 ? 12 : 9] : [SERIF, 10]
      items.push({ str: text, x: line.x, y: line.y + line.h * 0.8, w: line.w, size, font: name, rotated: false, eol: true })
    }
  }
  return items
}

const NAMED = /^(?:(?:\p{Lu}\p{Ll}?\.-?){2,4}|\p{Lu}[\p{L}’-]+(?:\s+(?:(?:et|de|d’|van|von|Mc)\s*)?\p{Lu}[\p{L}’.-]*){1,5})$/u

/**
 * What a line is on a recognised page shows in its place as much as in its ink: a writer's name stands
 * at the right edge of the column under the last line of the text; the title of a short piece stands over
 * « de … », at the left edge.
 */
export function settleScan(items) {
  const sans = (item) => item?.font === `${SANS}-Bold` && item.size <= 12
  const settled = items.map((item) => ({ ...item }))
  // A line with the text face right above and right below it is a line of that text, however it was read.
  for (const item of settled) {
    if (item.font === SERIF || item.size > 9 || item.str.length < 12 || !(item.size === 7 || (item.font === `${SANS}-Bold` && /^\p{Ll}/u.test(item.str)))) continue
    const beside = (from, to) => settled.some((other) => other.font === SERIF && Math.abs(other.x - item.x) < 14 && other.y - item.y > from && other.y - item.y < to)
    const before = settled.find((other) => other.font === SERIF && Math.abs(other.x - item.x) < 4 && item.y - other.y > 7 && item.y - other.y < 16)
    const unfinished = before && item.size === 7 && !/[.!?»”)]\s*$/u.test(before.str)
    if (beside(-16, -7) && (beside(7, 16) || unfinished)) Object.assign(item, { font: SERIF, size: 10 })
  }
  // In the news of the world the title over each item is what stands out; the country's name is lost in its line.
  const news = settled.some((item) => item.font !== SERIF && item.size > 9 && /^nouvelles du monde$/iu.test(item.str))
  // So is the first line under a title, when its sentence runs on in the text face.
  for (const item of settled) {
    if (!sans(item) || item.size > 9 || item.str.length < 12 || /[.!?:»]\s*$/u.test(item.str)) continue
    const at = (from, to) => settled.find((other) => Math.abs(other.x - item.x) < 4 && other.y - item.y > from && other.y - item.y < to)
    const below = at(7, 16)
    if (sans(at(-16, -7)) && below?.font === SERIF && /^[\p{Ll}(«]/u.test(below.str)) Object.assign(item, { font: SERIF, size: 10 })
  }
  if (news) for (const item of settled) if (sans(item) && item.size === 9) item.size = 11
  for (const [index, item] of settled.entries()) {
    if (item.size > 12 || !NAMED.test(item.str)) continue
    const above = settled.filter((other) => other.font === SERIF && other.y < item.y && item.y - other.y < 70 && other.x < item.x && other.x + other.w > item.x && other.w > 60)
    if (!above.length || item.y - Math.max(...above.map((other) => other.y)) > 32) continue
    const left = Math.min(...above.map((other) => other.x))
    const right = Math.max(...above.map((other) => other.x + other.w))
    if (Math.abs(right - item.x - item.w) < 8 && item.x - left > (right - left) * 0.25) {
      settled[index] = { ...item, font: `${SERIF}-Bold`, size: 10 }
      // Where and when an interview took place, set in under the name.
      const under = settled.slice(index + 1).filter((other) => other.font === SERIF && other.y > item.y && other.x > left + 4 && other.x < left + 24 && other.x + other.w < right + 8)
      if (/^(?:Propos|Entretien|Traduit)/u.test(under[0]?.str ?? '') && under[0].y - item.y < 40) {
        const note = under.findIndex((other, at) => settled.some((line) => /^\d{1,2}\s\p{Lu}/u.test(line.str) && Math.abs(line.x - left) < 4 && line.y > (under[at - 1]?.y ?? item.y) && line.y < other.y))
        for (const line of note < 0 ? under : under.slice(0, note)) line.font = `${SERIF}-Ital`
      }
    }
  }
  // A footnote under the last words of a piece opens on its number.
  for (const item of [...settled]) {
    const number = item.font === SERIF && item.str.match(/^(\d{1,2})\s(?=\p{Lu})/u)
    if (!number || !settled.some((other) => /^(?:Bembo-(?:Bold|Ital))$/u.test(other.font) && other.size === 10 && item.y - other.y > 8 && item.y - other.y < 40 && Math.abs(other.x - item.x) < 130)) continue
    const lines = settled.filter((other) => other !== item && other.font === SERIF && other.y > item.y && other.x - item.x > -2 && other.x - item.x < 12)
    settled.splice(settled.indexOf(item), 0, { ...item, str: number[1], w: 3, size: 5.5, eol: false })
    Object.assign(item, { str: item.str.slice(number[0].length), x: item.x + 5, font: SANS, size: 7 })
    for (const line of lines) Object.assign(line, { font: SANS, size: 7, x: item.x })
  }
  for (const [index, item] of settled.entries()) {
    if (!sans(item) || item.size < 12 || /^\d+$/u.test(item.str) || /^(?:de |d’|par |Entretien)/u.test(item.str)) continue
    const column = settled.filter((other, at) => at > index && Math.abs(other.x - item.x) < 4 && other.y > item.y && other.y - item.y < 48).sort((one, two) => one.y - two.y)
    const film = column.findIndex((other) => sans(other) && /^(?:de |d’)\s*\p{Lu}/u.test(other.str))
    if (film < 0 || film > 2 || column.slice(0, film + 1).some((other, at) => !sans(other) || other.y - (column[at - 1] ?? item).y > 18)) continue
    for (const line of [item, ...column.slice(0, film)]) line.size = 13.6
    column[film].size = 9
  }
  return settled
}

/**
 * The drop caps of a page drawn on a canvas, as boxes in pixels. Vision reads the two lines beside one as
 * a single tall line and loses most of it, so they are taken off the picture first and read on their own.
 * A drop cap is one solid dark letter two lines high, with nothing of its height on the line beside it.
 */
export function dropCaps(image) {
  // At the stricter limit a letter lets go of the one it touches on the line.
  const found = dropCapsAt(image, 330)
  return [...found, ...dropCapsAt(image, 210).filter((letter) => !found.some((other) => Math.abs(other.x0 - letter.x0) < 12 && Math.abs(other.y0 - letter.y0) < 12))]
}

function dropCapsAt({ data, width, height }, limit) {
  const unit = width / PAGE
  const dark = new Uint8Array(width * height)
  const text = new Uint8Array(width * height)
  for (let at = 0; at < dark.length; at += 1) {
    const tone = data[at * 4] + data[at * 4 + 1] + data[at * 4 + 2]
    dark[at] = tone < limit ? 1 : 0
    text[at] = tone < 330 ? 1 : 0
  }
  const letters = []
  const stack = []
  for (let seed = 0; seed < dark.length; seed += 1) {
    if (dark[seed] !== 1) continue
    let [x0, x1, y0, y1, count] = [width, 0, height, 0, 0]
    dark[seed] = 2
    stack.push(seed)
    while (stack.length) {
      const at = stack.pop()
      const x = at % width
      const y = (at - x) / width
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); count += 1
      for (const next of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) {
        if (next >= 0 && next < dark.length && dark[next] === 1) { dark[next] = 2; stack.push(next) }
      }
    }
    const [w, h] = [(x1 - x0 + 1) / unit, (y1 - y0 + 1) / unit]
    if (h >= 9 && h <= 34 && w <= 30) letters.push({ x0, x1, y0, y1, w, h, fill: count / ((x1 - x0 + 1) * (y1 - y0 + 1)) })
  }
  return letters.filter((letter) => letter.h >= 14.5 && letter.h <= 22 && letter.w >= 2.5 && letter.w <= 17 && letter.fill >= 0.2)
    // A title is a row of letters as tall as this one.
    .filter((letter) => !letters.some((other) => other !== letter && other.h >= 10.5 && other.y0 < letter.y1 && other.y1 > letter.y0
      && other.x0 - letter.x1 < 45 * unit && letter.x0 - other.x1 < 45 * unit))
    // It stands on paper, not in a photograph.
    .filter((letter) => {
      const ring = Math.round(1.2 * unit)
      let [light, count] = [0, 0]
      for (let y = letter.y0; y <= letter.y1; y += 1) if (letter.x0 - ring >= 0) { count += 1; if (data[(y * width + letter.x0 - ring) * 4] + data[(y * width + letter.x0 - ring) * 4 + 1] > 400) light += 1 }
      for (let x = letter.x0; x <= letter.x1; x += 1) if (letter.y0 - ring >= 0) { count += 1; if (data[((letter.y0 - ring) * width + x) * 4] + data[((letter.y0 - ring) * width + x) * 4 + 1] > 400) light += 1 }
      return light / count > 0.85
    })
    // Text stands to its right, on two lines with paper between them.
    .filter((letter) => {
      const rows = []
      for (let y = letter.y0 - Math.round(2 * unit); y <= letter.y1 + Math.round(2 * unit); y += 1) {
        let count = 0
        for (let x = letter.x1 + Math.round(2 * unit); x < Math.min(width, letter.x1 + Math.round(70 * unit)); x += 1) if (y >= 0 && y < height && text[y * width + x]) count += 1
        rows.push(count / (68 * unit))
      }
      const third = Math.floor(rows.length / 3)
      const mean = (part) => part.reduce((sum, value) => sum + value, 0) / part.length
      return mean(rows.slice(0, third + 2)) > 0.07 && mean(rows.slice(-third - 2)) > 0.07 && Math.min(...rows.slice(third - 2, -third + 3)) < 0.06 && Math.max(...rows) < 0.7
    })
    .map(({ x0, x1, y0, y1 }) => ({ x0, x1, y0, y1 }))
}

/** Puts each drop cap (its box as shares of the page, and the letter read) back on the line it opens. */
export function withDropCaps(lines, caps) {
  const placed = lines.map((line) => ({ ...line }))
  for (const cap of caps) {
    const beside = placed.filter((line) => line.x > cap.x && line.x - (cap.x + cap.w) < 0.03 && line.y + line.h / 2 > cap.y - cap.h * 0.2 && line.y + line.h / 2 < cap.y + cap.h * 0.62)
      .sort((left, right) => left.y - right.y)[0]
    if (!beside || !cap.text) continue
    // « Il », « I Belong » after an I taken off the line.
    beside.text = cap.text === 'I' ? `I${beside.text.replace(/^[1I|](?=\s)/u, 'l').replace(/^(?=\p{Lu})/u, ' ')}` : `${cap.text}${beside.text}`
    beside.w += beside.x - cap.x
    beside.x = cap.x
  }
  return placed
}

/** The letter that opens the words read with it: « I » comes back as a bar, a slash or a one. */
export function capLetter(text) {
  const first = String(text ?? '').trim().replace(/^[«“"‹<(]\s*/u, '').charAt(0)
  if (/[1l|/!\\[\]]/u.test(first)) return 'I'
  return first === '0' ? 'O' : /\p{L}/u.test(first) ? first.toUpperCase() : ''
}

/**
 * The page cut along its blank strips into columns and blocks, in pixels: first down the gutters, then
 * across wherever more than a line's leading is left blank. Each block is then read on its own, which
 * neither joins two columns nor skips a last word left alone on its line.
 */
export function textRegions({ data, width, height }) {
  const unit = width / PAGE
  const dark = new Uint8Array(width * height)
  for (let at = 0; at < dark.length; at += 1) dark[at] = data[at * 4] + data[at * 4 + 1] + data[at * 4 + 2] < 460 ? 1 : 0
  const count = (box, across) => {
    const sums = new Uint32Array(across ? box.x1 - box.x0 : box.y1 - box.y0)
    for (let y = box.y0; y < box.y1; y += 1) for (let x = box.x0; x < box.x1; x += 1) if (dark[y * width + x]) sums[across ? x - box.x0 : y - box.y0] += 1
    return sums
  }
  const strips = (sums, gap) => {
    const parts = []
    let from = -1
    let blank = 0
    for (let at = 0; at <= sums.length; at += 1) {
      if (at < sums.length && sums[at] > 0) {
        if (from < 0) from = at
        blank = 0
      } else if (from >= 0) {
        blank += 1
        if (blank >= gap || at === sums.length) { parts.push([from, at - blank + 1]); from = -1 }
      }
    }
    return parts
  }
  const leaves = []
  const cut = (box, depth) => {
    const tall = (box.y1 - box.y0) / unit
    const across = strips(count(box, true), (tall > 64 ? 5 : 8.5) * unit)
    if (!across.length) return
    if (across.length > 1) { for (const [from, to] of across) cut({ ...box, x0: box.x0 + from, x1: box.x0 + to }, depth + 1); return }
    const tight = { ...box, x0: box.x0 + across[0][0], x1: box.x0 + across[0][1] }
    const down = strips(count(tight, false), 6.5 * unit)
    if (down.length > 1 && depth < 24) { for (const [from, to] of down) cut({ ...tight, y0: tight.y0 + from, y1: tight.y0 + to }, depth + 1); return }
    if (down.length) leaves.push({ ...tight, y0: tight.y0 + down[0][0], y1: tight.y0 + down[0][1] })
  }
  cut({ x0: 0, x1: width, y0: 0, y1: height }, 0)
  // Credits set upwards along a picture, rules, specks; and the pictures themselves, with their captions.
  const picture = (box) => (box.x1 - box.x0) * (box.y1 - box.y0) > 3000 * unit * unit && count(box, false).reduce((sum, value) => sum + value, 0) / ((box.x1 - box.x0) * (box.y1 - box.y0)) > 0.34
  return leaves.flatMap((box) => (picture(box) ? strips(count(box, false), 1.8 * unit).map(([from, to]) => ({ ...box, y0: box.y0 + from, y1: box.y0 + to })) : [box]))
    .filter((box) => box.x1 - box.x0 >= 7 * unit && box.y1 - box.y0 >= 3.5 * unit && !picture(box))
}

// What Vision makes of a full stop and a guillemet set close: « Vichyạị Tout ».
const ODD = /[\u1EA0-\u1EF9\u00BF]/u

/** Edit distance between two lines of text. */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i]
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/**
 * The same block of print read at several sizes: a closing guillemet after italics comes out as an « i » at one
 * size and takes the words after it away at another, but seldom at most of them. Each printed line is taken from
 * the reading closest to all the others.
 * @param {{ text: string, x: number, y: number, w: number, h: number }[][]} readings the lines of the block, one list per size
 */
export function agreedLines(readings) {
  const rows = []
  for (const [reading, lines] of readings.entries()) for (const line of lines) {
    const middle = line.y + line.h / 2
    let row = rows.find((candidate) => Math.abs(candidate.y - middle) < Math.min(candidate.h, line.h) * 0.5)
    if (!row) rows.push(row = { y: middle, h: line.h, read: readings.map(() => []) })
    row.read[reading].push(line)
  }
  return rows.sort((left, right) => left.y - right.y).flatMap(({ read }) => {
    const found = read.filter((lines) => lines.length).map((lines) => {
      const ordered = lines.toSorted((left, right) => left.x - right.x)
      return { lines: ordered, text: ordered.map((line) => line.text).join(' ') }
    })
    // A line only one size sees is a trace of something else.
    if (found.length < Math.min(2, readings.length)) return []
    const cost = ({ text }) => found.reduce((sum, other) => sum + distance(text, other.text), 0)
    // A guillemet may be missed or turn into odd letters, but none is ever seen where there is none.
    const ranked = found.map((one) => ({ ...one, cost: cost(one), odd: ODD.test(one.text) ? 1 : 0, marks: (one.text.match(/[«»]/gu) ?? []).length }))
    const least = Math.min(...ranked.map((one) => one.cost))
    return ranked.filter((one) => one.cost <= least + 5 * found.length)
      .sort((left, right) => left.odd - right.odd || right.marks - left.marks || left.cost - right.cost)[0].lines
  })
}
