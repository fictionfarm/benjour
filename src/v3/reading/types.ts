// What the local service returns for 电影手册 and for a selection translated in the text.

export interface CahiersArticleSummary {
  id: string
  section?: string
  issueId: string
  title: string
  author: string
  level: 'B1' | 'B2'
  pages: number[]
  readMinutes: number
  cadenceDays: 1 | 2
  wordCount: number
  focusZh: string
  questionZh: string
}

export interface CahiersIssueSummary {
  id: string
  documentId: string
  title: string
  number: string
  pageCount: number
  indexedThroughPage: number
  articles: CahiersArticleSummary[]
}

export interface CahiersArchiveIndex {
  generatedAt: string
  counts: { issues: number; articles: number; readingDays: number }
  issues: CahiersIssueSummary[]
}

export interface CahiersArticleReading {
  issue: Pick<CahiersIssueSummary, 'id' | 'title' | 'number' | 'documentId'> & { textSource?: 'ocr' }
  article: CahiersArticleSummary & {
    /** What the piece is, in an issue cut by its contents page: `visual` is a picture page. */
    kind?: 'article' | 'rubrique' | 'list' | 'visual'
    /** The film a review is about, when the title is the review's own headline. */
    film?: string
    /** A review's film sheet (title, country, crew, running time, release), kept out of the body. */
    credits?: string
    spreads: Array<{
      page: number
      text: string
      wordCount: number
      illustratedOpener?: boolean
      standfirst?: string
      section?: string
      /** Issues cut by their contents page: every story of the page in reading order, with what it is. */
      blocks?: Array<{ type: 'text' | 'standfirst' | 'quote' | 'heading' | 'question' | 'signature' | 'note'; text: string }>
    }>
  }
  originalUrl: string
  sequence: { index: number; total: number }
}

export interface SelectionTranslation {
  kind: 'lexical' | 'sentence'
  selection: string
  lemma: string
  partOfSpeech: string
  gender: '' | 'm' | 'f' | 'm/f'
  meaningZh: string
  translationZh: string
  noteZh: string
  cached: boolean
}
