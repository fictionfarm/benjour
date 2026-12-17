import { useState } from 'react'
import { frenchSpacing } from '@/lib/frenchSpacing'
import { pageParagraphs } from '@/features/seance/readingParagraphs'
import { ReadingParagraph } from '../reading/Paragraph'
import { leadingFurniture } from '../reading/furniture'

/** One story of a page and what it is on that page. `text` is the running text; `question` an interviewer's line. */
export interface ArticleBlock { type: 'text' | 'standfirst' | 'quote' | 'heading' | 'question' | 'signature' | 'note'; text: string }
export interface ArticleSpread { page: number; text: string; standfirst?: string; blocks?: ArticleBlock[] }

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
    A page that comes with `blocks` is read block by block: the running text as paragraphs, and what the
    magazine sets apart from it (standfirst, lifted quotation, intertitle, signature, small print) in its own
    style, never run into a paragraph. Intertitles, signatures and small print carry no paragraph number.
    `pageImage` (电影手册 only): show each page's image instead of its text.
    `foldFurniture` (recognised text): a masthead or staff list at the head of the first page is put
    under a disclosure. Its paragraphs keep their numbers and stay in the page. */
export function ArticleSpreads({ spreads, pageImage, foldFurniture = false }: { spreads: ArticleSpread[]; pageImage?: (page: number) => string; foldFurniture?: boolean }) {
  const pages = spreads.map((spread): ArticleBlock[] => spread.blocks
    ?? [...(spread.standfirst ? [{ type: 'standfirst' as const, text: spread.standfirst }] : []), { type: 'text' as const, text: spread.text }])
  // A sentence that runs over a page or a column is kept whole where it starts, unless something else stands between.
  const flat = pages.flat()
  const closed = flat.flatMap((block, at) => (block.type === 'text' ? [flat[at + 1] !== undefined && flat[at + 1].type !== 'text' && flat[at + 1].type !== 'quote'] : []))
  const running = pageParagraphs(flat.filter((block) => block.type === 'text').map((block) => block.text), spreads.some((spread) => spread.blocks), closed)
  const folded = foldFurniture && !spreads[0]?.standfirst && !spreads[0]?.blocks ? leadingFurniture(running[0] ?? []) : 0
  let number = 0
  let story = 0
  return <>{spreads.map((spread, index) => {
    const body = pages[index].flatMap((block, position) => {
      const key = `${position}-${block.type}`
      if (block.type === 'text') return (running[story++] ?? []).map((paragraph, line) => <ReadingParagraph key={`${key}-${line}`} text={paragraph} number={++number} />)
      if (!block.text.trim()) return []
      if (block.type === 'heading') return [<h3 key={key} className="reader-intertitle" lang="fr">{frenchSpacing(block.text)}</h3>]
      if (block.type === 'signature') return [<p key={key} className="reader-signature" lang="fr">{frenchSpacing(block.text)}</p>]
      if (block.type === 'note') return [<p key={key} className="reader-smallprint" lang="fr">{frenchSpacing(block.text)}</p>]
      return [<ReadingParagraph key={key} text={block.text} number={++number} className={`reader-${block.type}`} />]
    })
    const fold = index === 0 ? folded : 0
    return <section key={`${spread.page}-${index}`} className="reader-page" data-material-page={spread.page} tabIndex={-1} aria-label={`第 ${spread.page} 页`}>
      {/* A page of pictures has nothing to read: no folio stands alone, the section stays to be scrolled to. */}
      {(pageImage || body.length > 0) && <span className="reader-folio" aria-hidden="true">p. {spread.page}</span>}
      {pageImage
        ? <PageImage key={pageImage(spread.page)} src={pageImage(spread.page)} page={spread.page} />
        : <>
            {fold > 0 && <details className="reader-furniture">
              <summary lang="zh">刊头与编辑部名单 · {fold} 段</summary>
              {body.slice(0, fold)}
            </details>}
            {body.slice(fold)}
          </>}
    </section>
  })}</>
}
