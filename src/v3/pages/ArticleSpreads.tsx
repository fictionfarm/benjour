import { useState } from 'react'
import { pageParagraphs } from '@/features/seance/readingParagraphs'
import { ReadingParagraph } from '../reading/Paragraph'
import { leadingFurniture } from '../reading/furniture'

export interface ArticleSpread { page: number; text: string; standfirst?: string }

/** One page of the printed issue. The frame keeps a page's height while the picture is drawn (a scanned
    page takes a moment), and says so when it could not be: an empty frame read as an article without text. */
function PageImage({ src, page }: { src: string; page: number }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [attempt, setAttempt] = useState(0)
  return <div className="reader-page-image" data-state={state}>
    {state !== 'failed' && <img key={attempt} src={src} alt={`原刊第 ${page} 页`} onLoad={() => setState('ready')} onError={() => setState('failed')} />}
    {state === 'loading' && <p className="reader-page-status" lang="zh" role="status">正在载入原刊第 {page} 页…</p>}
    {state === 'failed' && <p className="reader-page-status" lang="zh" role="alert">原刊第 {page} 页没有载入。
      <button type="button" className="btn3 small" onClick={() => { setAttempt(attempt + 1); setState('loading') }}>重试</button></p>}
  </div>
}

/** An article's pages as running paragraphs, numbered across the pages (a standfirst counts as one).
    Shared by the 电影手册 reader and 书库's imported magazines, so both number paragraphs the same way.
    `pageImage` (电影手册 only): show each page's image instead of its text.
    `foldFurniture` (recognised text): a masthead or staff list at the head of the first page is put
    under a disclosure. Its paragraphs keep their numbers and stay in the page. */
export function ArticleSpreads({ spreads, pageImage, foldFurniture = false }: { spreads: ArticleSpread[]; pageImage?: (page: number) => string; foldFurniture?: boolean }) {
  const paragraphs = pageParagraphs(spreads.map((spread) => spread.text))
  const before = (index: number) => spreads.slice(0, index).reduce((sum, previous, i) => sum + paragraphs[i].length + Number(Boolean(previous.standfirst)), 0)
  const folded = foldFurniture && !spreads[0]?.standfirst ? leadingFurniture(paragraphs[0] ?? []) : 0
  return <>{spreads.map((spread, index) => {
    const first = before(index) + Number(Boolean(spread.standfirst)) + 1
    const body = paragraphs[index].map((paragraph, position) => <ReadingParagraph key={position} text={paragraph} number={first + position} />)
    const fold = index === 0 ? folded : 0
    return <section key={`${spread.page}-${index}`} className="reader-page" data-material-page={spread.page} tabIndex={-1} aria-label={`第 ${spread.page} 页`}>
      <span className="reader-folio" aria-hidden="true">p. {spread.page}</span>
      {pageImage
        ? <PageImage key={pageImage(spread.page)} src={pageImage(spread.page)} page={spread.page} />
        : <>
            {spread.standfirst && <ReadingParagraph text={spread.standfirst} number={before(index) + 1} className="reader-standfirst" />}
            {fold > 0 && <details className="reader-furniture">
              <summary lang="zh">刊头与编辑部名单 · {fold} 段，已折叠</summary>
              {body.slice(0, fold)}
            </details>}
            {body.slice(fold)}
          </>}
    </section>
  })}</>
}
