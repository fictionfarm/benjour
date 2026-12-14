import { ReadingTools } from '../reading/ReadingTools'
import { MaterialPractice } from '../materials/MaterialPractice'
import { locateMaterialEvidence } from '../materials/locate'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ReadingChrome } from '../reading/ReadingChrome'
import type { CahiersArticleReading } from '@/lib/api'
import { FilmCredits } from '@/features/seance/FilmCredits'
import '@/features/seance/reader.css'
import { ApiError, libraryApi } from '../api'
import { localDate } from '../learn/schedule'
import { ParagraphExplanations } from '../reading/Paragraph'
import { ArticleSpreads } from './ArticleSpreads'
import { ExampleLocation } from '../examples/marks'
import { cahiersIssues, catalogApi, issueEntry, issueLabel, type CahiersIssue } from '../learn/catalog'
import { SettingsLink } from '../shell/settingsLink'
import { ToolbarLead } from '../shell/toolbarSlots'
import './cahiers8.css'

/* The page (2026-12-14): a reading column of about 66 characters with the article's heading set on
   the text's own left edge, and beside it one fixed panel that holds what used to be toolbar buttons
   and floating layers: 本期目录, the words looked up here, 出题练习, and at its foot 对照原刊页 and
   the type size. The toolbar keeps the way back, 专注 and 速查. Styles: cahiers8.css. */

const SIZES = [15, 17, 19, 21]
const DEFAULT_SIZE = 17

/** A size from the earlier scale (18–24) is not one of these: the reader starts again at the default. */
function readSize(): number {
  try {
    const stored = Number(localStorage.getItem('parcours.reader.size'))
    return SIZES.includes(stored) ? stored : DEFAULT_SIZE
  } catch { return DEFAULT_SIZE }
}

type Panel = 'contents' | 'notes' | 'practice'
const PANELS: readonly (readonly [Panel, string])[] = [['contents', '本期目录'], ['notes', '查过的词'], ['practice', '出题练习']]

/** One Cahiers article, read continuously inside the app shell. */
/** The Cahiers reader inside the v7 reading chrome (looked-up words, focus mode). */
export function ReaderPage() {
  const { articleId } = useParams()
  const [params] = useSearchParams()
  // A new ?issue= opens that issue's contents afresh.
  return <ReadingChrome key={`${articleId ?? ''}:${params.get('issue') ?? ''}`}><CahiersReader /></ReadingChrome>
}

function CahiersReader() {
  const { articleId } = useParams()
  const key = articleId ?? `daily:${localDate(new Date())}`
  const [loaded, setLoaded] = useState<{ key: string; reading?: CahiersArticleReading; error?: string; unset?: boolean }>()
  const current = loaded?.key === key ? loaded.reading : undefined
  const error = loaded?.key === key ? loaded.error : undefined
  // 409: the issues have never been gathered (设置 → 资料来源 → 电影手册 → 重新整理), which is not a failure.
  const unset = loaded?.key === key && loaded.unset === true
  const article = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const notes = useRef<HTMLDivElement>(null)
  const tabs = useRef(new Map<Panel, HTMLButtonElement>())
  const [panel, setPanel] = useState<Panel>('contents')
  // The questions stay as they are while another panel is looked at.
  const [practiceOpened, setPracticeOpened] = useState(false)
  const [noteCount, setNoteCount] = useState(0)
  const [size, setSize] = useState(readSize)
  const [pages, setPages] = useState(false)
  // The toolbar names the article only once its own heading has scrolled away.
  const [headingAway, setHeadingAway] = useState(false)
  // 本期目录: bundled issues and the organised imported ones (one per issue number).
  // /library/cahiers?issue=<id> opens that issue.
  const [params] = useSearchParams()
  const asked = params.get('issue') ?? undefined
  const [contents, setContents] = useState<CahiersIssue[]>()
  const [issueId, setIssueId] = useState<string | undefined>(asked)
  // Until the issues are read, an ?issue= entry does not show the article (it may belong to another issue).
  const [issuesRead, setIssuesRead] = useState(!asked)
  // An imported issue that repeats a bundled one is not in the picker: ?issue= opens the bundled one instead.
  const [twin, setTwin] = useState<string>()
  useEffect(() => {
    let alive = true
    void cahiersIssues().then(async (issues) => {
      if (!alive) return
      setContents(issues)
      if (!asked || issues.some((item) => item.id === asked)) return
      const repeated = await catalogApi.get(asked).then(({ item }) => item.duplicateOf?.id, () => undefined)
      if (alive && repeated && issues.some((item) => item.id === repeated)) { setTwin(repeated); setIssueId(repeated) }
    }, () => { if (alive) setContents([]) }).finally(() => { if (alive) setIssuesRead(true) })
    return () => { alive = false }
  }, [asked])

  useEffect(() => {
    let alive = true
    const load = articleId ? libraryApi.cahiersArticle(articleId) : libraryApi.cahiersDaily(localDate(new Date()))
    load.then((value) => { if (alive) setLoaded({ key, reading: value }) })
      .catch((reason: unknown) => {
        if (!alive) return
        if (reason instanceof ApiError && reason.status === 409) setLoaded({ key, unset: true })
        else setLoaded({ key, error: reason instanceof Error ? reason.message : '文章读取失败。' })
      })
    return () => { alive = false }
  }, [articleId, key])

  useEffect(() => {
    try { localStorage.setItem('parcours.reader.size', String(size)) } catch { /* a reading convenience only */ }
  }, [size])

  useEffect(() => { document.querySelector('.reader-main')?.scrollTo({ top: 0 }) }, [key])

  const issue = contents?.find((item) => item.id === (issueId ?? current?.issue.id)) ?? contents?.[0]
  // ?issue=<id> with an article of another issue on screen (the one read last): open that issue's first
  // article instead. An imported issue never holds a bundled article, so it need not wait for the article.
  const navigate = useNavigate()
  const askedIssue = asked ? contents?.find((item) => item.id === (twin ?? asked)) : undefined
  const settled = loaded?.key === key
  const elsewhere = askedIssue && (settled || askedIssue.source === 'imported') ? issueEntry(askedIssue, current?.article.id) : undefined
  useEffect(() => { if (elsewhere) void navigate(elsewhere, { replace: true }) }, [elsewhere, navigate])
  const reading = issuesRead && !elsewhere ? current : undefined
  const shown: Panel = reading ? panel : 'contents'

  // How many words the chrome has written into 查过的词, for the tab's count.
  useEffect(() => {
    const host = notes.current
    if (!host || !reading) return
    const count = () => setNoteCount(host.querySelectorAll('li').length)
    count()
    const observer = new MutationObserver(count)
    observer.observe(host, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [reading])
  useEffect(() => {
    const title = heading.current, root = title?.closest('.reader-main')
    if (!title || !root || !reading || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setHeadingAway(!entry.isIntersecting), { root })
    observer.observe(title)
    return () => { observer.disconnect(); setHeadingAway(false) }
  }, [reading])

  const choose = (next: Panel) => { setPanel(next); if (next === 'practice') setPracticeOpened(true) }
  const ocr = reading?.issue.textSource === 'ocr'
  const empty = Boolean(reading && !reading.article.spreads.some((spread) => spread.text.trim() || spread.standfirst?.trim()))
  const facts = reading ? [reading.article.section, `约 ${reading.article.readMinutes} 分钟`, `${reading.article.wordCount} 词`, reading.article.level].filter(Boolean).join(' · ') : ''
  return (
    <div className="page3 page5-fixed reader5 cahiers5 cahiers8">
      <ReadingTools key={key} root={article} />
      {reading && <ToolbarLead><span className="v8-toolbar-title cahiers8-toolbar-title" lang="fr" aria-hidden="true" data-shown={headingAway || undefined}>{reading.article.title}</span></ToolbarLead>}
      <div className="reader5-body cahiers8-body" data-aside={unset ? undefined : ''}>
        <div className="reader-main page5-scroll" tabIndex={0} aria-label="文章阅读区">
          <div className="cahiers8-column" style={{ '--cahiers8-size': `${size}px` } as CSSProperties}>
            {!reading && <h1 className="sr-only" tabIndex={-1}>电影手册精读</h1>}
            {error && <p className="error3">{error}</p>}
            {unset && <p className="note3" role="status">还没整理过电影手册。把期刊 PDF 放进 Apple Books 后，到设置的「资料来源」点「重新整理」。 <SettingsLink>去整理</SettingsLink></p>}
            {!reading && !error && !unset && <p className="note3 cahiers8-opening">正在打开文章…</p>}
            {reading && <>
              <header className="cahiers8-head">
                <p className="cahiers8-issue"><span lang="fr">{reading.issue.title}{reading.issue.number ? ` · N° ${reading.issue.number}` : ''}</span>{ocr && <span className="v8-tag" data-tone="oat">扫描版</span>}</p>
                <h1 ref={heading} lang="fr" tabIndex={-1}>{reading.article.title}</h1>
                <p className="reader-meta" lang="zh">{reading.article.author && <><span className="reader-byline" lang="fr">par {reading.article.author}</span><span aria-hidden="true"> · </span></>}{facts}</p>
                {ocr && <p className="reader-scan-note" lang="zh">文字由这台 Mac 识别，可能有串栏和错字；读不通的地方可以对照原刊页。</p>}
              </header>
              <article tabIndex={-1} ref={article} data-reading-source={reading.article.title} data-source-kind="magazine" data-source-id={reading.article.id} data-source-label={reading.article.title}
                data-accuracy={ocr ? 'ocr' : 'original'} className="reader-article" lang="fr" style={{ fontSize: `${size}px` }}>
                {empty && !pages && <div className="cahiers8-empty" lang="zh" role="status">
                  <p>这篇没有提取到文字。</p>
                  <button type="button" className="btn3" onClick={() => setPages(true)}>打开原刊页</button>
                </div>}
                {/* With no text there is nothing to number: the page folios come back with the scanned pages. */}
                {(!empty || pages) && <ParagraphExplanations key={key} title={reading.article.title} sourceRef={{ kind: 'magazine', id: reading.article.id, label: reading.article.title }}>
                  <ArticleSpreads spreads={reading.article.spreads} foldFurniture={ocr}
                    pageImage={pages ? (page) => `/api/library/cahiers/page?id=${encodeURIComponent(reading.issue.id)}&page=${page}&width=1400` : undefined} />
                </ParagraphExplanations>}
                <ExampleLocation />
                {reading.article.credits && !pages && <FilmCredits text={reading.article.credits} />}
                {!empty && !pages && <p className="reader-note" lang="zh">文字由原刊 PDF 提取，段落为方便阅读自动断开，可能有断词或识别错误；有疑问时以原刊页为准。</p>}
              </article>
            </>}
          </div>
        </div>
        {!unset && <aside className="cahiers8-aside" aria-label="文章辅助栏">
          <div className="cahiers8-tabs" role="group" aria-label="辅助栏内容">
            {PANELS.map(([id, label]) => <button key={id} type="button" aria-pressed={shown === id} disabled={id !== 'contents' && !reading}
              ref={(element) => { if (element) tabs.current.set(id, element); else tabs.current.delete(id) }} onClick={() => choose(id)}>
              {label}{id === 'notes' && noteCount > 0 && <span className="cahiers8-count" aria-label={`${noteCount} 个`}>{noteCount}</span>}
            </button>)}
          </div>
          <nav className="cahiers8-panel cahiers8-contents" aria-label="本期目录" hidden={shown !== 'contents'}>
            {contents && contents.length > 1 && (
              <select className="reader-issue-select" aria-label="选择期数" value={issue?.id} onChange={(event) => setIssueId(event.target.value)}>
                {contents.map((item) => <option key={item.id} value={item.id}>{issueLabel(item)}</option>)}
              </select>
            )}
            {issue && !(contents && contents.length > 1) && <h3 lang="fr">{issueLabel(issue)}</h3>}
            {!contents && <p className="note3">正在读取…</p>}
            {contents && !issue && <p className="note3">没有读到目录。</p>}
            <div className="cahiers8-list">
              {issue?.articles.map((item) => (
                <Link key={item.id} to={issue.source === 'imported' ? `/library/magazines/${encodeURIComponent(item.id)}` : `/library/cahiers/${item.id}`}
                  aria-current={item.id === reading?.article.id ? 'page' : undefined}>
                  <span className="t" lang="fr">{item.title}</span>
                  <span className="s">{item.author && <><span lang="fr">{item.author}</span> · </>}p. {item.pages[0]} · {item.readMinutes} 分钟</span>
                </Link>
              ))}
            </div>
          </nav>
          {/* ReadingChrome writes the words looked up in this article here (data-rd-notes), in paragraph order. */}
          <div className="cahiers8-panel cahiers8-notes" hidden={shown !== 'notes'}>
            <div ref={notes} className="rd-margin" data-rd-notes="" role="region" aria-label="这一页查过的词" />
            {noteCount === 0 && <p className="note3">划词翻译过的词会按段落记在这里。</p>}
          </div>
          {practiceOpened && reading && <div className="cahiers8-panel cahiers8-practice" hidden={shown !== 'practice'}>
            <MaterialPractice key={reading.article.id} input={{ kind: 'cahiers', id: reading.article.id }}
              onClose={() => { setPanel('contents'); tabs.current.get('practice')?.focus() }} onLocate={(position, evidence) => locateMaterialEvidence(article.current, position, evidence)} />
          </div>}
          <footer className="cahiers8-foot">
            <button type="button" className="btn3 small" disabled={!reading} aria-pressed={pages} onClick={() => setPages(!pages)}>对照原刊页</button>
            <div className="reader-size" role="group" aria-label="字号">
              {SIZES.map((value, index) => (
                <button key={value} type="button" aria-label={`字号 ${value}`} aria-pressed={size === value} onClick={() => setSize(value)} style={{ fontSize: `${11 + index * 2}px` }}>A</button>
              ))}
            </div>
          </footer>
        </aside>}
      </div>
    </div>
  )
}
