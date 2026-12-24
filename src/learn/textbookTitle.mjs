/** The name a textbook goes by everywhere it is listed (书架, 课本, 盲听): its source label (« L'atelier B1 »),
    not the file's own title (« L'atelier niv B1 éd2020 Livre Numérique interactif élève »). */
export function textbookTitle(book) {
  const label = typeof book?.sourceRef?.label === 'string' ? book.sourceRef.label.trim() : ''
  return label || book?.title || book?.id || ''
}
/** A unit's own title, without the « Unité 3 - » that some books' tables of contents put in front of it: the page
    writes « Unité 3 · » itself, and B1 read « Unité 1 · Unité 1 - Ecoute ». */
export function unitTitle(unit) {
  return String(unit?.title ?? '').replace(/^Unit[eé]\s+\d+\s*[-–—·:]?\s*/iu, '')
}
