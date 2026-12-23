// Splitting extracted magazine text into reading paragraphs.

/** Breaks one extracted page into reading-sized paragraphs at sentence ends. */
export function readingParagraphs(text: string, target = 520): string[] {
  // A closing quotation mark (after a no-break space) stays with its sentence.
  const sentences = text.match(/[^.!?…]+(?:[.!?…]+(?:[\s\u00a0]*[»”)])*\s*|$)/gu) ?? [text]
  const paragraphs: string[] = []
  let current = ''
  for (const sentence of sentences) {
    current += sentence
    if (current.length >= target) { paragraphs.push(current.trim()); current = '' }
  }
  if (current.trim()) paragraphs.push(current.trim())
  return paragraphs
}

/**
 * Whether a printed paragraph left without a full stop really goes on in the next one. A greeting, a line
 * such as « En présence de… » or a closing « (Rires) » ends without one and still stands by itself.
 */
function goesOn(last: string, next: string): boolean {
  // Nothing ends on « l’évolution du ».
  if (/^\s*\p{Ll}/u.test(next) || /(?:^|\s)(?:de|du|des|d’|la|le|les|l’|un|une|et|ou|à|au|aux|que|qui|en|dans|sur|par|pour)\s*$/u.test(last)) return true
  if (/^\s*Présentation et débat/u.test(next)) return false
  if (/\)\s*$/u.test(last) || /^\s*(?:\*|(?:\p{Lu}\p{Ll}?\.\s?-?){2,}\s*:)/u.test(next)) return false
  return last.trim().split(/\s+/u).length > 12 || /^\s*\p{Ll}/u.test(last)
}

/**
 * Paragraphs per page, with a sentence that runs over a page break kept whole on
 * the page where it starts (« en roue » … « libre »). Text that keeps the printed
 * paragraphs, one to a line, is divided there and nowhere else.
 * `closed[index]`: something of its own (an intertitle, a question, a signature)
 * stands after that text, so nothing of the next one belongs to it.
 */
export function pageParagraphs(texts: string[], printed = false, closed: readonly boolean[] = []): string[][] {
  const pages = texts.map((text) => (printed ? text.split('\n') : readingParagraphs(text)).filter((paragraph) => paragraph.trim()))
  for (let index = 0; index < pages.length - 1; index += 1) {
    const last = pages[index].at(-1)
    const at = pages.findIndex((page, later) => later > index && page.length)
    if (!last || at < 0 || closed.slice(index, at).some(Boolean)) continue
    const following = pages[at]
    const first = following[0]
    // A quotation or a colon may close the page in the middle of a sentence; a small letter then says so.
    if (/[.!?…■]\s*$/u.test(last) || (/[»”:]\s*$/u.test(last) && !(printed && /^\s*\p{Ll}/u.test(first)))) continue
    if (printed && !goesOn(last, first)) continue
    const end = first.search(/[.!?…](?:[\s\u00a0]*[»”)])*(?:\s+(?![\p{Ll},;)»])|$)/u)
    const cut = end < 0 ? first.length : first.slice(end).match(/^[.!?…](?:[\s\u00a0]*[»”)])*/u)![0].length + end
    pages[index][pages[index].length - 1] = `${last} ${first.slice(0, cut).trim()}`
    const rest = first.slice(cut).trim()
    if (rest) following[0] = rest
    else following.shift()
  }
  return pages
}
