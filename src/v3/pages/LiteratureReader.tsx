import { ReadingTools } from '../reading/ReadingTools'
import { materialWithdrawn } from '@/learn/pruning.mjs'
import { MaterialPractice } from '../materials/MaterialPractice'
import { locateMaterialEvidence } from '../materials/locate'
import { QUANTITIES } from '../learn/quantities'
import { ToolbarLead } from '../shell/toolbarSlots'
import { ReaderAside, ReaderNotes, ReaderSize, type AsideTab } from '../reading/ReaderAside'
import { useHeadingAway, useNoteCount, useReaderSize } from '../reading/readerAsideState'
import { SupplementalNotes } from '../notes/SupplementalNotes'
import { useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ReadingChrome } from '../reading/ReadingChrome'
import '@/features/seance/reader.css'
import { useRecords } from '../learn/recordsContext'
import { LITERATURE, readingProgress, nextReadingSection, type LiteratureText } from '../learn/reading'
import { UPLOADED_BOOK_ID, uploadedAuthor, uploadedBooksApi, uploadedLiterature, type ImportedChapter } from '../learn/uploadedBooks'
import { ApiError } from '../api'
import { Pager } from '../ui/Pager'
import { ReadingLookupsContext } from '../learn/readingLookups'
import type { LearnRecords, ReadingInput } from '../learn/types'
import { ParagraphExplanations, ReadingParagraph } from '../reading/Paragraph'
import { useFreeReading } from '../reading/useFreeReading'
import { useActivity } from '../learn/activity'
import { wordCount } from '../learn/fluency'
import './cahiers8.css'

/* The literature reader (2026-12-14) on the page first drawn for 电影手册's articles (Reader.tsx,
   cahiers8.css): the reading column with the heading on the text's own left edge, and the side panel
   (reading/ReaderAside.tsx) holding what used to be toolbar controls and margin cards: 章节, 查过的词,
   出题练习, and at its foot 从头读 and the type size. The toolbar keeps the way back, 专注 and 速查. */

type Panel = 'chapters' | 'notes' | 'practice'

/** The literature reader inside the reading chrome (looked-up words, focus mode). */
export function LiteratureReaderPage() {
  const { id } = useParams()
  return <ReadingChrome key={id}><LiteratureLoader /></ReadingChrome>
}

function LiteratureLoader() {
  const { ready: activityReady } = useActivity()
  const { id } = useParams()
  const [params] = useSearchParams()
  const { records, error } = useRecords()
  const bundled = LITERATURE.find((entry) => entry.id === id)
  const imported = useImportedBook(bundled ? undefined : id)
  const doc = bundled ?? imported.doc
  // A book only 书库 lists (not organised yet, or one that cannot be opened) goes back there.
  const back = !bundled && ((imported.doc && !imported.processed) || (id && UPLOADED_BOOK_ID.test(id) && imported.error))
    ? <Link className="btn3" to="/library/books">回到书库</Link> : <Link className="btn3" to="/library/literature">回到文学</Link>
  if (!doc && imported.loading) return <div className="page3"><p className="note3">正在打开这本书…</p></div>
  if (!doc && imported.error) return <div className="page3"><p className="error3" role="alert">{imported.error}</p>{back}</div>
  if (!doc) return <div className="page3"><h1>没有找到这篇文本</h1>{back}</div>
  if (error) return <div className="page3"><p className="error3">{error}</p></div>
  if (!records || !activityReady) return <div className="page3"><p className="note3">正在打开阅读记录…</p></div>
  return <LiteratureReader key={`${id}:${params}`} doc={doc} records={records} today={params.get('source') === 'today'}
    imported={bundled ? undefined : { processed: imported.processed, chapters: imported.chapters }} />
}

/** A book the learner imported into 书库: organised, its kept paragraphs and chapters (the numbers
    questions are checked against); not organised yet, the imported text as it is. */
function useImportedBook(id: string | undefined) {
  const wanted = id && UPLOADED_BOOK_ID.test(id) ? id : undefined
  const [state, setState] = useState<{ id: string; doc?: LiteratureText; processed?: boolean; chapters?: ImportedChapter[]; error?: string }>()
  useEffect(() => {
    if (!wanted) return
    const controller = new AbortController()
    uploadedBooksApi.literature(wanted, controller.signal)
      .then((book) => ({ id: wanted, doc: uploadedLiterature(book), processed: true, chapters: book.chapters }))
      .catch((reason: unknown) => {
        if (!(reason instanceof ApiError && reason.status === 404)) throw reason
        return uploadedBooksApi.get(wanted, controller.signal).then((book) => ({ id: wanted, doc: uploadedLiterature(book), processed: false, chapters: [] }))
      })
      .then((value) => { if (!controller.signal.aborted) setState(value) })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setState({ id: wanted, error: reason instanceof Error ? reason.message : '这本书没有打开。' }) })
    return () => controller.abort()
  }, [wanted])
  const current = state?.id === wanted ? state : undefined
  return { doc: current?.doc, processed: current?.processed ?? false, chapters: current?.chapters ?? [], error: current?.error, loading: Boolean(wanted) && !current }
}

/* A long imported book is read in pages of paragraphs, so opening it does not lay out thousands at once. */
const PAGE_PARAGRAPHS = 200
const PAGED_ABOVE = 300
const pageOf = (number: number) => Math.max(0, Math.floor((number - 1) / PAGE_PARAGRAPHS))

function LiteratureReader({ doc, records, today, imported }: { doc: LiteratureText; records: LearnRecords; today: boolean; imported?: { processed: boolean; chapters: ImportedChapter[] } }) {
  // Questions need the service's own copy: a bundled text, or an imported book organised in 书库.
  const practiceOpen = !doc.uploaded || imported?.processed === true
  const activity = useActivity()
  const [params] = useSearchParams()
  const { recordReading } = useRecords()
  const tracker = useContext(ReadingLookupsContext)
  const navigate = useNavigate()
  // A saved record must not change the section while this reader is still mounted.
  const [section] = useState(() => {
    const task = activity.task
    if (task?.kind === 'reading' && task.itemId === doc.id && task.from && task.to) {
      return { doc, from: task.from, to: task.to, words: wordCount(doc.paragraphs.slice(task.from - 1, task.to).join(' ')) }
    }
    const next = today ? nextReadingSection(records.reading, activity.level, LITERATURE.filter((text) => !materialWithdrawn(records.pruning, 'literature', text.id))) : undefined
    return next?.doc.id === doc.id ? next : undefined
  })
  const [resumeParagraph] = useState(() => !today && !section && !params.has('paragraph') ? readingProgress(doc, records.reading) : 0)
  const [positionMessage, setPositionMessage] = useState(() => {
    const explicit = params.get('paragraph')
    return explicit !== null && /^\d+$/u.test(explicit) && Number(explicit) < doc.paragraphs.length ? `接着读第 ${Number(explicit) + 1} 段` : resumeParagraph > 0 ? `接着读第 ${resumeParagraph} 段` : ''
  })
  const paged = doc.paragraphs.length > PAGED_ABOVE
  const pages = paged ? Math.ceil(doc.paragraphs.length / PAGE_PARAGRAPHS) : 1
  const [page, setPage] = useState(() => {
    if (!paged) return 0
    const explicit = params.get('paragraph')
    return pageOf(explicit !== null && /^\d+$/u.test(explicit) ? Number(explicit) + 1 : section?.from ?? resumeParagraph)
  })
  const turned = useRef(false)
  const offset = page * PAGE_PARAGRAPHS
  const visible = paged ? doc.paragraphs.slice(offset, offset + PAGE_PARAGRAPHS) : doc.paragraphs
  const cancelInitialAlignment = useRef(false)
  // The chapter chosen in the 章节 menu; turning the page (or 从头读) goes back to the page's own chapter.
  const [chosenChapter, setChosenChapter] = useState<number>()
  const turn = (next: number) => { cancelInitialAlignment.current = true; turned.current = true; setChosenChapter(undefined); setPage(next) }
  const [sessionId] = useState(() => `r-${crypto.randomUUID()}`)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const started = useRef(0)
  const lookups = useRef(0)
  const pending = useRef(false)
  const completed = useRef(false)
  const mounted = useRef(false)
  const savedInput = useRef<ReadingInput | undefined>(undefined)
  const startParagraph = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const article = useRef<HTMLElement>(null)
  const notes = useRef<HTMLDivElement>(null)
  const tabs = useRef(new Map<Panel, HTMLButtonElement>())
  const [size, setSize] = useReaderSize()
  useFreeReading(doc, !today, article, page)
  const [practiceRange, setPracticeRange] = useState<{ from: number; to: number }>()
  /** The questions are on today's section, or on the few paragraphs from the first one on screen. */
  const rangeHere = () => {
    if (section) { setPracticeRange({ from: section.from, to: section.to }); return }
    const viewport = article.current?.closest('.reader-main')?.getBoundingClientRect()
    const visible = [...(article.current?.querySelectorAll<HTMLElement>('[data-reading-number]') ?? [])]
      .find((paragraph) => paragraph.getBoundingClientRect().bottom > (viewport?.top ?? 0) + 20)
    const from = Number(visible?.dataset.readingNumber ?? 1)
    setPracticeRange({ from, to: Math.min(doc.paragraphs.length, from + Math.min(5, QUANTITIES[activity.level].paragraphs) - 1) })
  }
  const words = useMemo(() => doc.paragraphs.reduce((sum, paragraph) => sum + wordCount(paragraph), 0), [doc])
  // After turning a page, start reading at its top.
  const pendingJump = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!turned.current) return
    turned.current = false
    const wanted = pendingJump.current ?? offset + 1
    pendingJump.current = undefined
    const target = article.current?.querySelector<HTMLElement>(`[data-reading-number="${wanted}"]`)
    if (wanted === offset + 1) article.current?.closest('.reader-main')?.scrollTo({ top: 0 })
    else target?.scrollIntoView({ block: 'start' })
    target?.focus({ preventScroll: true })
  }, [offset])

  useEffect(() => {
    mounted.current = true
    started.current = performance.now()
    const target = section ? startParagraph.current : title.current
    const paragraph = params.get('paragraph')
    const located = paragraph !== null && /^\d+$/u.test(paragraph) ? article.current?.querySelector<HTMLElement>(`[data-paragraph="${paragraph}"]`)
      : resumeParagraph > 0 ? article.current?.querySelector<HTMLElement>(`[data-reading-number="${resumeParagraph}"]`) : undefined
    let live = true
    const align = () => {
      if (cancelInitialAlignment.current) return
      if (located) located.scrollIntoView({ block: 'center' })
      else if (section) target?.scrollIntoView({ block: 'start' })
    }
    if (located) { align(); located.focus({ preventScroll: true }) }
    else if (section) align()
    else { title.current?.focus({ preventScroll: true }); document.querySelector('.reader-main')?.scrollTo({ top: 0 }) }
    // The reading serif may finish loading after this first alignment; the paragraphs
    // above then rewrap, so align once more when the fonts are ready.
    if (located || section) void document.fonts?.ready.then(() => { if (live) align() })
    return () => { live = false; mounted.current = false }
  }, [section, params, resumeParagraph])
  useEffect(() => {
    if (!section) return
    return tracker?.subscribe(() => { if (!savedInput.current) lookups.current += 1 })
  }, [section, tracker])

  const finish = async () => {
    if (!section || pending.current || completed.current) return
    pending.current = true
    setSaving(true)
    setError(undefined)
    const input = savedInput.current ??= {
      kind: 'section', source: 'literature', docId: doc.id, from: section.from, to: section.to, words: section.words,
      seconds: Math.min(86_400, Math.max(0.001, (performance.now() - started.current) / 1000)), lookups: lookups.current, sessionId, ...activity.context,
      // SourceRef.paragraph is 0-based, as the reader's data-paragraph and ?paragraph= are.
      sourceRef: { kind: 'literature', id: doc.id, label: doc.title, paragraph: section.from - 1 },
    }
    try { await recordReading(input); completed.current = true; if (mounted.current) void navigate('/') }
    catch (reason) { if (mounted.current) setError(reason instanceof Error ? reason.message : '阅读记录没有保存上。') }
    finally { pending.current = false; if (mounted.current) setSaving(false) }
  }
  /** Go to paragraph `number` (1-based), turning the page first when the book is paged. */
  const jump = (number: number, message: string) => {
    setPositionMessage(message)
    if (paged && pageOf(number) !== page) { pendingJump.current = number; turn(pageOf(number)); return }
    cancelInitialAlignment.current = true
    const target = article.current?.querySelector<HTMLElement>(`[data-reading-number="${number}"]`)
    target?.scrollIntoView({ block: 'start' }); target?.focus({ preventScroll: true })
  }
  const chapters = imported?.chapters ?? []
  // Several chapters can start on one page (a book under 300 paragraphs is all one page), so the list
  // keeps the one chosen instead of snapping back to the chapter the page starts in.
  const chapter = chapters.find((entry) => entry.from === chosenChapter) ?? [...chapters].reverse().find((entry) => entry.from <= offset + 1) ?? chapters[0]
  const free = !today && !section
  const withChapters = chapters.length > 1 && free
  const [panel, setPanel] = useState<Panel>()
  const shown: Panel = panel === 'practice' && practiceOpen ? 'practice' : panel === 'chapters' && withChapters ? 'chapters' : panel === 'notes' ? 'notes' : withChapters ? 'chapters' : 'notes'
  const choose = (next: Panel) => { setPanel(next); if (next === 'practice' && !practiceRange) rangeHere() }
  const noteCount = useNoteCount(notes, true)
  const headingAway = useHeadingAway(title, true)
  const author = doc.uploaded ? uploadedAuthor(doc.author) : doc.author
  const facts = (doc.uploaded && !imported?.processed ? [`${doc.paragraphs.length} 段`, `${words} 词`] : [doc.level, `${words} 词`]).join(' · ')
  const asideTabs: AsideTab<Panel>[] = [...(withChapters ? [{ id: 'chapters' as const, label: '章节' }] : []), { id: 'notes', label: '查过的词', count: noteCount },
    ...(practiceOpen ? [{ id: 'practice' as const, label: '出题练习' }] : [])]
  return <div className="page3 page5-fixed reader5 cahiers8 literature8">
    <ReadingTools root={article} />
    <ToolbarLead><span className="v8-toolbar-title cahiers8-toolbar-title" lang="fr" aria-hidden="true" data-shown={headingAway || undefined}>{doc.title}</span></ToolbarLead>
    <span className="sr-only" role="status">{positionMessage}</span>
    <div className="reader5-body cahiers8-body" data-aside="">
    <div className="reader-main page5-scroll" tabIndex={0} aria-label="文学阅读区">
      <div className="cahiers8-column" style={{ '--cahiers8-size': `${size}px` } as CSSProperties}>
      <header className="cahiers8-head">
        <p className="cahiers8-issue"><span lang={doc.uploaded && !doc.author ? undefined : 'fr'}>{author}</span></p>
        <h1 ref={title} lang="fr" tabIndex={-1}>{doc.title}</h1>
        <p className="reader-meta" lang="zh">{facts}</p>
      </header>
      <SupplementalNotes placement="literature" />
      <article tabIndex={-1} data-reading-source={doc.title} data-source-kind="literature" data-source-id={doc.id} data-source-label={doc.title} ref={article} className="reader-article literature3-reader" lang="fr" style={{ fontSize: `${size}px` }}>

        {section && <p className="reader-note reading3-section-note" lang="zh">今天读第 {section.from}–{section.to} 段 · 约 {section.words} 词</p>}
        <ParagraphExplanations title={doc.title} sourceRef={{ kind: 'literature', id: doc.id, label: doc.title }}>
          <div className="reader-page">
            {visible.map((text, index) => {
              const number = offset + index + 1
              const inSection = section && number >= section.from && number <= section.to
              return <div key={number} className={`reading3-range${inSection ? ' is-today' : ''}`} ref={number === section?.from ? startParagraph : undefined}
                role={number === section?.from ? 'group' : undefined} aria-label={number === section?.from ? `今天从第 ${number} 段开始` : undefined}>
                <ReadingParagraph text={text} number={number} />
                {number === section?.to && <div className="reading3-finish" lang="zh">
                  {error && <p className="error3" role="alert">{error}</p>}
                  <button type="button" className="btn3 primary" disabled={saving} onClick={() => void finish()}>{saving ? '正在保存…' : error ? '重试保存' : '今天读完了'}</button>
                </div>}
              </div>
            })}
          </div>
        </ParagraphExplanations>
      </article>
      {paged && <Pager page={page + 1} pages={pages} label="翻页" onChange={(next) => turn(next - 1)} />}
      </div>
    </div>
    <ReaderAside label="阅读辅助栏" tabs={asideTabs} shown={shown} onChoose={choose}
      tabRef={(id, element) => { if (element) tabs.current.set(id, element); else tabs.current.delete(id) }}
      foot={<>
        {free ? <button type="button" className="btn3 small" onClick={() => { jump(1, '从第 1 段开始读'); setChosenChapter(undefined) }}>从头读</button> : <span />}
        <ReaderSize size={size} onChange={setSize} />
      </>}>
      {withChapters && <nav className="cahiers8-panel cahiers8-contents" aria-label="章节" hidden={shown !== 'chapters'}>
        <div className="cahiers8-list">
          {chapters.map((entry) => <button key={entry.from} type="button" aria-current={entry.from === chapter?.from ? 'true' : undefined}
            onClick={() => { jump(entry.from, `跳到第 ${entry.from} 段`); setChosenChapter(entry.from) }}>
            <span className="t" lang="fr">{entry.title}</span>
            <span className="s">第 {entry.from}–{entry.to} 段</span>
          </button>)}
        </div>
      </nav>}
      <ReaderNotes host={notes} count={noteCount} hidden={shown !== 'notes'} />
      {practiceOpen && practiceRange && <div className="cahiers8-panel cahiers8-practice" hidden={shown !== 'practice'}>
        {free && <p className="cahiers8-range"><button type="button" className="btn3 quiet small" onClick={rangeHere}>换到当前段落</button></p>}
        <MaterialPractice key={`${practiceRange.from}-${practiceRange.to}`} input={{ kind: 'literature', id: doc.id, range: practiceRange }}
          onClose={() => { setPanel(undefined); tabs.current.get('practice')?.focus() }} onLocate={(position, evidence) => locateMaterialEvidence(article.current, position, evidence)} />
      </div>}
    </ReaderAside>
    </div>
  </div>
}
