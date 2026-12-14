/** A paragraph of page furniture in recognised text: a masthead, a staff list, addresses and telephone
    numbers. Mostly names and labels (« Rédaction : … »), with at least three labels or two contacts.
    Running prose never comes near half its words in capitals, so a sentence is not taken for one. */
export function looksLikeFurniture(text: string): boolean {
  const words = text.match(/\p{L}[\p{L}'’-]*/gu) ?? []
  if (words.length < 12) return false
  const capitals = words.filter((word) => /^\p{Lu}/u.test(word)).length / words.length
  const labels = (text.match(/\p{L}\s?:(?=\s)/gu) ?? []).length
  const contacts = (text.match(/[\w.-]+@[\w-]+\.\w+|\bwww\.|\+?\d{2}(?:[ .]\d{2}){3,}/gu) ?? []).length
  return capitals >= 0.45 && (labels >= 3 || contacts >= 2)
}

/** How many paragraphs at the head of an article's first page are furniture. Only the leading run:
    a paragraph of names in the middle of an article (a list of films) is the article's own. */
export function leadingFurniture(paragraphs: string[]): number {
  const end = paragraphs.findIndex((paragraph) => !looksLikeFurniture(paragraph))
  // A page that is furniture from end to end is left as it is: there would be nothing else to read.
  return end <= 0 ? 0 : end
}
