import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { frenchSpacing } from '@/lib/frenchSpacing'
import { Link, useParams } from 'react-router-dom'
import { ReadingTools } from '../reading/ReadingTools'
import { ReadingChrome } from '../reading/ReadingChrome'
import { ParagraphExplanations } from '../reading/Paragraph'
import { MaterialPractice } from '../materials/MaterialPractice'
import { locateMaterialEvidence } from '../materials/locate'
import { ExampleLocation } from '../examples/marks'
import { ToolbarLead } from '../shell/toolbarSlots'
import { ReaderAside, ReaderNotes, ReaderSize } from '../reading/ReaderAside'
import { useHeadingAway, useNoteCount, useReaderSize } from '../reading/readerAsideState'
import { uploadedBooksApi, type ImportedArticleReading, type ImportedArticleSummary } from '../learn/uploadedBooks'
import { ArticleSpreads } from './ArticleSpreads'
import { catalogApi } from '../learn/catalog'
import '@/features/seance/reader.css'
import './pages7.css'
import './cahiers8.css'

/* 电影手册 › an imported magazine's article (/library/magazines/:articleId), on the same page as a
   电影手册 article (Reader.tsx, cahiers8.css): the reading column with its heading on the text's left
   edge, and the side panel with 本期目录, 查过的词 and 出题练习, the type size at its foot.
   An imported PDF has no page images, so there is no « 对照原刊页 »; questions use `kind: 'magazine'`.
   The issue is named by its 书库 title (« Cahiers du cinéma · Mai 2026 »), not the PDF's own; the PDF's
   while that is read or if it fails. */

type Panel = 'contents' | 'notes' | 'practice'

export function ImportedMagazinePage() {
  const { articleId } = useParams()
  return <ReadingChrome key={articleId}><ImportedMagazineReader /></ReadingChrome>
}

function ImportedMagazineReader() {
  const { articleId = '' } = useParams()
  const [loaded, setLoaded] = useState<{ id: string; reading?: ImportedArticleReading; error?: string }>()
  const [contents, setContents] = useState<ImportedArticleSummary[]>(), [contentsError, setContentsError] = useState<string>()
  const [panel, setPanel] = useState<Panel>('contents'), [practiceOpened, setPracticeOpened] = useState(false)
  const [named, setNamed] = useState<{ id: string; title: string }>()
  const [size, setSize] = useReaderSize()
  const article = useRef<HTMLElement>(null), heading = useRef<HTMLHeadingElement>(null), notes = useRef<HTMLDivElement>(null)
  const tabs = useRef(new Map<Panel, HTMLButtonElement>())
  useEffect(() => {
    const controller = new AbortController()
    uploadedBooksApi.article(articleId, controller.signal).then((reading) => setLoaded({ id: articleId, reading }))
      .catch((reason: unknown) => { if (!controller.signal.aborted) setLoaded({ id: articleId, error: reason instanceof Error ? reason.message : '文章读取失败。' }) })
    return () => controller.abort()
  }, [articleId])
  const reading = loaded?.id === articleId ? loaded.reading : undefined
  const error = loaded?.id === articleId ? loaded.error : undefined
  const issueId = reading?.issue.id
  useEffect(() => {
    if (!issueId || named?.id === issueId) return
    const controller = new AbortController()
    catalogApi.get(issueId, controller.signal).then(({ item }) => setNamed({ id: issueId, title: item.title }), () => undefined)
    return () => controller.abort()
  }, [issueId, named?.id])
  const issueTitle = reading && (named?.id === reading.issue.id ? named.title : reading.issue.title)
  useEffect(() => {
    if (contents || !issueId) return
    let alive = true
    void uploadedBooksApi.magazine(issueId).then((value) => { if (alive) setContents(value.articles) },
      (reason: unknown) => { if (alive) setContentsError(reason instanceof Error ? reason.message : '目录没有读出来。') })
    return () => { alive = false }
  }, [contents, issueId])
  const noteCount = useNoteCount(notes, Boolean(reading))
  const headingAway = useHeadingAway(heading, Boolean(reading))
  const ocr = reading?.issue.textSource === 'ocr'
  const shown: Panel = reading ? panel : 'contents'
  const choose = (next: Panel) => { setPanel(next); if (next === 'practice') setPracticeOpened(true) }
  const facts = reading ? [reading.article.section, `约 ${reading.article.readMinutes} 分钟`, `${reading.article.wordCount} 词`, reading.article.level].filter(Boolean).join(' · ') : ''
  return <div className="page3 page5-fixed reader5 cahiers5 cahiers8">
    <ReadingTools key={articleId} root={article} />
    {reading && <ToolbarLead><span className="v8-toolbar-title cahiers8-toolbar-title" lang="fr" aria-hidden="true" data-shown={headingAway || undefined}>{frenchSpacing(reading.article.title)}</span></ToolbarLead>}
    <div className="reader5-body cahiers8-body" data-aside={error ? undefined : ''}>
      <div className="reader-main page5-scroll" tabIndex={0} aria-label="文章阅读区">
        <div className="cahiers8-column" style={{ '--cahiers8-size': `${size}px` } as CSSProperties}>
          {!reading && <h1 className="sr-only" tabIndex={-1}>杂志文章</h1>}
          {error && <div className="cahiers8-empty"><p className="error3" role="alert">{error}</p><Link className="btn3" to="/library/cahiers">回到电影手册</Link></div>}
          {!reading && !error && <p className="note3 cahiers8-opening">正在打开文章…</p>}
          {reading && <>
            <header className="cahiers8-head">
              <p className="cahiers8-issue"><span className="cahiers8-issue-name">{issueTitle}</span>{ocr && <span className="v8-tag" data-tone="oat">扫描版</span>}</p>
              <h1 ref={heading} lang="fr" tabIndex={-1}>{frenchSpacing(reading.article.title)}</h1>
              <p className="reader-meta" lang="zh">{reading.article.author && <><span className="reader-byline" lang="fr">par {reading.article.author}</span><span aria-hidden="true"> · </span></>}{facts}</p>
              {ocr && <p className="reader-scan-note" lang="zh">本机识别的文字，可能串栏或有错字</p>}
            </header>
            <article tabIndex={-1} ref={article} data-reading-source={reading.article.title} data-source-kind="magazine" data-source-id={reading.article.id}
              data-source-label={reading.article.title} data-accuracy={ocr ? 'ocr' : 'original'} className="reader-article" lang="fr" style={{ fontSize: `${size}px` }}>
              <ParagraphExplanations key={articleId} title={reading.article.title} sourceRef={{ kind: 'magazine', id: reading.article.id, label: reading.article.title }}>
                <ArticleSpreads spreads={reading.article.spreads} />
              </ParagraphExplanations>
              <ExampleLocation />
              {!ocr && <p className="reader-note" lang="zh">文字提取自导入的 PDF，可能有断词</p>}
            </article>
          </>}
        </div>
      </div>
      {!error && <ReaderAside label="文章辅助栏" shown={shown} onChoose={choose}
        tabs={[{ id: 'contents', label: '本期目录' }, { id: 'notes', label: '查过的词', count: noteCount, disabled: !reading }, { id: 'practice', label: '出题练习', disabled: !reading }]}
        tabRef={(id, element) => { if (element) tabs.current.set(id, element); else tabs.current.delete(id) }}
        foot={<><span /><ReaderSize size={size} onChange={setSize} /></>}>
        <nav className="cahiers8-panel cahiers8-contents" aria-label="本期目录" hidden={shown !== 'contents'}>
          {issueTitle && <h3>{issueTitle}</h3>}
          {!contents && (contentsError ? <p className="error3" role="alert">{contentsError}</p> : <p className="note3">正在读取…</p>)}
          <div className="cahiers8-list">
            {contents?.map((item) => <Link key={item.id} to={`/library/magazines/${encodeURIComponent(item.id)}`} aria-current={item.id === reading?.article.id ? 'page' : undefined}>
              <span className="t" lang="fr">{frenchSpacing(item.title)}</span>
              <span className="s">{item.author && <><span lang="fr">{item.author}</span> · </>}p. {item.pages[0]} · {item.readMinutes} 分钟</span>
            </Link>)}
          </div>
        </nav>
        <ReaderNotes host={notes} count={noteCount} hidden={shown !== 'notes'} />
        {practiceOpened && reading && <div className="cahiers8-panel cahiers8-practice" hidden={shown !== 'practice'}>
          <MaterialPractice key={reading.article.id} input={{ kind: 'magazine', id: reading.article.id }}
            onClose={() => { setPanel('contents'); tabs.current.get('practice')?.focus() }} onLocate={(position, evidence) => locateMaterialEvidence(article.current, position, evidence)} />
        </div>}
      </ReaderAside>}
    </div>
  </div>
}
