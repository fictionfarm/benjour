import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { PencilSimpleLine, SpeakerHigh } from '@phosphor-icons/react'
import { ReadingTools } from '../reading/ReadingTools'
import { ReadingChrome } from '../reading/ReadingChrome'
import { MaterialPractice } from '../materials/MaterialPractice'
import { locateMaterialEvidence } from '../materials/locate'
import { ToolbarLead } from '../shell/toolbarSlots'
import { ReaderAside, ReaderNotes, ReaderSize } from '../reading/ReaderAside'
import { useHeadingAway, useNoteCount, useReaderSize } from '../reading/readerAsideState'
import { uploadedBooksApi, type ImportedTextbook, type ImportedTextbookPages } from '../learn/uploadedBooks'
import '@/features/seance/reader.css'
import './pages7.css'
import './library7.css'
import './tools7.css'
import '../textbook/contents7.css'
import './cahiers8.css'
import { DottedText, DottedWords } from '../reading/DottedWords'

/* 课本 › a textbook imported in 书库 and organised: its sections (/library/textbooks/imported/:id) and its
   pages, read a spread at a time (…/pages/:page). 书库 itself only lists it (docs/tasks/library-redesign-contract.md §5). */

type Loaded<T> = { key: string; value?: T; error?: string }
function useLoad<T>(key: string | undefined, load: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<Loaded<T>>()
  const loader = useRef(load)
  useEffect(() => { loader.current = load })
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    loader.current(controller.signal).then((value) => { if (!controller.signal.aborted) setState({ key, value }) })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setState({ key, error: reason instanceof Error ? reason.message : '这本书没有打开。' }) })
    return () => controller.abort()
  }, [key])
  const current = state?.key === key ? state : undefined
  return { value: current?.value, error: current?.error, loading: Boolean(key) && !current }
}

const Back = () => <Link className="btn3" to="/library/textbooks">回到课本</Link>
const Failed = ({ text }: { text: string }) => <div className="page3"><p className="error3" role="alert">{text}</p><Back /></div>
const contentsUrl = (id: string) => `/library/textbooks/imported/${encodeURIComponent(id)}`
const pageUrl = (id: string, page: number | string) => `${contentsUrl(id)}/pages/${page}`

/** /library/books/:id/pages/:page, the old address of an imported textbook's pages (examples and words saved before). */
export function LegacyImportedPageRedirect() {
  const { id = '', page = '1' } = useParams()
  return <Navigate replace to={pageUrl(id, page)} />
}

const pageSpan = (from: number, to: number) => from === to ? `p. ${from}` : `p. ${from}–${to}`
const within = (pages: number[], from: number, to: number) => pages.filter((page) => page >= from && page <= to)

/** /library/textbooks/imported/:id: an imported textbook's sections, each opening at its first page. */
export function ImportedTextbookContentsPage() {
  const { id = '' } = useParams()
  return <TextbookContents id={id} />
}

/* The same page as a bundled textbook's contents (textbook/Textbooks.tsx, contents7.css): the sections on
   the left; on the right the chosen one's title, its pages, the one filled button, and its exercise and
   listening pages as rows. */
function TextbookContents({ id }: { id: string }) {
  const textbook = useLoad<ImportedTextbook>(id, (signal) => uploadedBooksApi.textbook(id, signal))
  const [chosen, setChosen] = useState(0)
  if (textbook.loading) return <div className="page3"><p className="note3">正在读取目录…</p></div>
  if (!textbook.value) return <Failed text={textbook.error ?? '目录没有读出来。'} />
  const book = textbook.value
  const section = book.sections[chosen] ?? book.sections[0]
  const rows = section ? [...within(book.exercisePages, section.pages.from, section.pages.to).map((page) => ({ page, kind: '练习' as const })),
    ...within(book.listeningPages, section.pages.from, section.pages.to).map((page) => ({ page, kind: '听力' as const }))].sort((x, y) => x.page - y.page) : []
  return <div className="page3 page5-fixed rd-tool c7">
    <div className="rd-bar">
      <h1 lang="fr" className="c7-title">{book.title}</h1>
      <span className="rd-bar-space" />
      <span className="rd-bar-note">{book.level} · {book.pageCount} 页{book.textSource === 'ocr' ? ' · 扫描版' : ''}</span>
    </div>
    <div className="rd-split">
      <section className="rd-index" aria-label="目录"><ul aria-label="各节">{book.sections.map((entry, index) => <li key={`${entry.pages.from}-${entry.title}`}>
        <button type="button" className="rd-row" aria-pressed={entry === section} aria-label={entry.title} onClick={() => setChosen(index)}><span lang="fr">{entry.title}</span><small aria-hidden="true">{pageSpan(entry.pages.from, entry.pages.to)}</small></button>
      </li>)}</ul></section>
      <section className="rd-detail" aria-label="这一节">
        {section ? <>
          <h2 lang="fr">{section.title}</h2>
          <p className="c7-facts">{pageSpan(section.pages.from, section.pages.to)}</p>
          <p className="c7-actions"><Link className="btn3 primary" to={pageUrl(book.id, section.pages.from)} aria-label={`打开 ${section.title}`}>打开这一节</Link></p>
          {rows.length > 0 && <ul className="c7-rows" aria-label="练习与听力页">{rows.map((row) => <li key={`${row.kind}-${row.page}`}>
            <Link className="c7-row" to={pageUrl(book.id, row.page)}>
              {row.kind === '听力' ? <SpeakerHigh size={15} aria-hidden="true" /> : <PencilSimpleLine size={15} aria-hidden="true" />}
              <span className="c7-row-title">{row.kind}</span><span className="c7-row-meta">p. {row.page}</span>
            </Link>
          </li>)}</ul>}
        </> : <p className="c7-actions"><Link className="btn3 primary" to={pageUrl(book.id, 1)}>打开第一页</Link></p>}
      </section>
    </div>
  </div>
}

/** /library/textbooks/imported/:id/pages/:page: two consecutive PDF pages (one at the end), the practice on what is shown. */
export function ImportedTextbookPage() {
  const { id, page } = useParams()
  return <ReadingChrome key={`${id}:${page}`}><ImportedTextbookReader /></ReadingChrome>
}

type Panel = 'contents' | 'notes' | 'practice'

/* On the page first drawn for 电影手册's articles (Reader.tsx, cahiers8.css): the reading column, and the
   side panel with the book's 目录, 查过的词 and 出题练习; the page turn and the type size at its foot. */
function ImportedTextbookReader() {
  const { id = '', page: pageParam = '' } = useParams()
  const navigate = useNavigate()
  const textbook = useLoad<ImportedTextbook>(id, (signal) => uploadedBooksApi.textbook(id, signal))
  const first = Number(pageParam)
  const total = textbook.value?.pageCount
  const valid = Number.isInteger(first) && first >= 1 && (!total || first <= total)
  const shown = total && valid ? (first + 1 <= total ? [first, first + 1] : [first]) : undefined
  const pages = useLoad<ImportedTextbookPages>(shown ? `${id}:${shown.join(',')}` : undefined, (signal) => uploadedBooksApi.textbookPages(id, shown!, signal))
  const article = useRef<HTMLElement>(null), heading = useRef<HTMLHeadingElement>(null), notes = useRef<HTMLDivElement>(null)
  const tabs = useRef(new Map<Panel, HTMLButtonElement>())
  const [panel, setPanel] = useState<Panel>('contents'), [practiceOpened, setPracticeOpened] = useState(false)
  const [size, setSize] = useReaderSize()
  const reading = pages.value
  const noteCount = useNoteCount(notes, Boolean(reading))
  const headingAway = useHeadingAway(heading, Boolean(reading))
  if (textbook.loading) return <div className="page3"><p className="note3">正在打开教材…</p></div>
  if (!textbook.value) return <Failed text={textbook.error ?? '教材没有打开。'} />
  const book = textbook.value
  if (!valid) return <Failed text={`页码需要在 1–${book.pageCount} 之间。`} />
  const go = (next: number) => { void navigate(pageUrl(id, next)) }
  const ocr = reading?.accuracy === 'ocr'
  const last = shown!.at(-1)!
  const span = shown!.length > 1 ? `PDF 第 ${shown![0]}–${shown![1]} 页` : `PDF 第 ${shown![0]} 页`
  const canPractise = Boolean(reading) && book.organised !== false
  const view: Panel = panel === 'practice' && !canPractise ? 'contents' : panel
  const choose = (next: Panel) => { setPanel(next); if (next === 'practice') setPracticeOpened(true) }
  return <div className="page3 page5-fixed reader5 cahiers8">
    <ReadingTools root={article} />
    <ToolbarLead><span className="v8-toolbar-title cahiers8-toolbar-title" lang="fr" aria-hidden="true" data-shown={headingAway || undefined}>{book.title}</span></ToolbarLead>
    <div className="reader5-body cahiers8-body" data-aside="">
      <div className="reader-main page5-scroll" tabIndex={0} aria-label="教材阅读区">
        <div className="cahiers8-column" style={{ '--cahiers8-size': `${size}px` } as CSSProperties}>
          <header className="cahiers8-head">
            <h1 ref={heading} lang="fr" tabIndex={-1}>{book.title}</h1>
            <p className="reader-meta" lang="zh">{`${span} / ${book.pageCount}${reading?.section ? ` · ${reading.section}` : ''}`}</p>
            {ocr && <p className="reader-scan-note" lang="zh">本机识别的文字，可能串栏或有错字</p>}
          </header>
          {pages.error && <p className="error3" role="alert">{pages.error}</p>}
          {pages.loading && <p className="note3 cahiers8-opening">正在读取这几页…</p>}
          {reading && <DottedWords><article tabIndex={-1} ref={article} className="reader-article" lang="fr" data-reading-source={book.title} data-source-kind="textbook" data-source-id={book.id}
            data-source-label={book.title} data-accuracy={ocr ? 'ocr' : 'original'} style={{ fontSize: `${size}px` }}>
            {reading.pages.map((entry) => <section key={entry.page} className="reader-page rd-imported-page" data-material-page={entry.page} data-page={entry.page} tabIndex={-1} aria-label={`PDF 第 ${entry.page} 页`}>
              <span className="reader-folio" aria-hidden="true">p. {entry.page}</span>
              {entry.text.split('\n').filter((line) => line.trim()).map((line, index) => <p key={index}><DottedText text={line} /></p>)}
            </section>)}
          </article></DottedWords>}
        </div>
      </div>
      <ReaderAside label="教材辅助栏" shown={view} onChoose={choose}
        tabs={[{ id: 'contents', label: '目录' }, { id: 'notes', label: '查过的词', count: noteCount, disabled: !reading }, { id: 'practice', label: '出题练习', disabled: !canPractise }]}
        tabRef={(tab, element) => { if (element) tabs.current.set(tab, element); else tabs.current.delete(tab) }}
        foot={<>
          <span className="cahiers8-turn">
            <button type="button" className="btn3 small" aria-label="上一页" disabled={first <= 1} onClick={() => go(Math.max(1, first - 2))}><span aria-hidden="true">‹</span></button>
            <button type="button" className="btn3 small" aria-label="下一页" disabled={last >= book.pageCount} onClick={() => go(last + 1)}><span aria-hidden="true">›</span></button>
          </span>
          <ReaderSize size={size} onChange={setSize} />
        </>}>
        <nav className="cahiers8-panel cahiers8-contents" aria-label="目录" hidden={view !== 'contents'}>
          <div className="cahiers8-list">
            {book.sections.map((section) => <Link key={`${section.pages.from}-${section.title}`} to={pageUrl(book.id, section.pages.from)}
              aria-current={shown![0] >= section.pages.from && shown![0] <= section.pages.to ? 'page' : undefined}>
              <span className="t" lang="fr">{section.title}</span>
              <span className="s">{pageSpan(section.pages.from, section.pages.to)}</span>
            </Link>)}
          </div>
          {book.organised === false && <p className="note3">整理后才能出题</p>}
        </nav>
        <ReaderNotes host={notes} count={noteCount} hidden={view !== 'notes'} />
        {practiceOpened && reading && canPractise && <div className="cahiers8-panel cahiers8-practice" hidden={view !== 'practice'}>
          <MaterialPractice key={shown!.join(',')} input={{ kind: 'textbook', id: book.id, pages: shown! }}
            onClose={() => { setPanel('contents'); tabs.current.get('practice')?.focus() }} onLocate={(position, evidence) => locateMaterialEvidence(article.current, position, evidence)} />
        </div>}
      </ReaderAside>
    </div>
  </div>
}
