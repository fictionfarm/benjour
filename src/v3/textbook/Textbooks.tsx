import { ProgressWarning } from './ProgressWarning'
import { useContext, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { FileText, SpeakerHigh, VideoCamera } from '@phosphor-icons/react'
import { useBook } from './context'
import { mediaLabel, pageRange, pagesIn, pageUrl, unpagedMedia } from './model'
import type { Medium, Section, Textbook, Unit } from './types'
import { UnitSteps } from './UnitSteps'
import { unitStepLinks } from './unitStepLinks'
import { RecordsContext, useRecords } from '../learn/recordsContext'
import { listened } from '@/learn/mainline.mjs'
import { useTodayPlan } from '../learn/useTodayPlan'
import '../pages/tools7.css'
import './contents7.css'
import { unitTitle } from '../../learn/textbookTitle.mjs'

export function MediaList({ media, page }: { media: Medium[]; page?: number }) {
  const { play, book } = useBook()
  // A track heard to its 80% is marked, so the list shows what is left on the page (0.9.6).
  const records = useContext(RecordsContext)?.records
  return <ul className="textbook3-media-list">{media.map((medium) => <li key={medium.id}>
    <button type="button" className="btn3 quiet" onClick={(event) => play(medium, event.currentTarget, medium.locations.find((location) => location.page === page)?.page ?? medium.page ?? medium.locations.find((location) => location.page != null)?.page ?? undefined)}>播放 {mediaLabel(medium)}</button>
    {medium.kind === 'audio' && records && listened(records, book.id, medium.id) && <span className="textbook3-heard">已听</span>}
  </li>)}</ul>
}
/* 课本目录 (2026-12-14), on the tool frame (tools7.css). Left: the units, each with how far it has been
   read. Right, on the page's own ground: the chosen unit's title, one line of facts and the one filled
   button; its six steps as status rows; then its texts and its media as one kind of row (icon, title,
   page). The unit read last is the one chosen on arrival, so « 继续读 » is where the eye lands. */

/** One row of what a unit holds: a text opens at its page, a recording or a film plays. */
function Rows({ label, children }: { label: string; children: ReactNode }) {
  return <ul className="c7-rows" aria-label={label}>{children}</ul>
}
function TextRow({ book, section }: { book: Textbook; section: Section }) {
  const first = pagesIn(book.pages, section)[0]
  const inside = <><FileText size={15} aria-hidden="true" /><span className="c7-row-title" lang="fr">{section.title}</span><span className="c7-row-meta">{pageRange(section)}</span></>
  return <li>{first ? <Link className="c7-row" to={pageUrl(book.id, first.key)}>{inside}</Link> : <span className="c7-row">{inside}</span>}</li>
}
function MediaRows({ media }: { media: Medium[] }) {
  const { play } = useBook()
  return <>{media.map((medium) => <li key={medium.id}>
    <button type="button" className="c7-row" aria-label={`播放 ${mediaLabel(medium)}`}
      onClick={(event) => play(medium, event.currentTarget, medium.page ?? medium.locations.find((location) => location.page != null)?.page ?? undefined)}>
      {medium.kind === 'video' ? <VideoCamera size={15} aria-hidden="true" /> : <SpeakerHigh size={15} aria-hidden="true" />}
      <span className="c7-row-title" lang={medium.piste != null ? undefined : 'fr'}>{mediaLabel(medium)}</span>
      <span className="c7-row-meta">{medium.kind === 'video' ? '视频' : '音频'}</span>
    </button>
  </li>)}</>
}
/** Where the unit stands on the main line, when that is worth a word. */
function UnitTag({ book, unit }: { book: Textbook; unit: Unit }) {
  const { records } = useRecords(), plan = useTodayPlan()
  const links = unitStepLinks(book, unit, plan, records)
  if (links?.isCurrent) return <span className="v8-tag" data-tone="slate">当前主线单元</span>
  if (links?.skipped) return <span className="v8-tag" data-tone="oat">已跳过</span>
  return null
}

export function BookContents() {
  const { book, progress } = useBook()
  const [chosen, setChosen] = useState<string>()
  const groups = [...new Set(book.media.map((m) => m.unit ?? ''))].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }))
  const resumeAt = progress && book.pages.find((p) => p.page === progress.lastPage)
  const entries: { key: string; title: string; side?: string; resumes?: boolean; node: ReactNode }[] = book.pageCount === 0
    ? groups.map((unit) => ({ key: `audio:${unit}`, title: unit ? `Unité ${unit}` : '未标单元', node: <Rows label="音频"><MediaRows media={book.media.filter((m) => (m.unit ?? '') === unit)} /></Rows> })) : [
    ...book.units.map((unit) => {
      const pages = pagesIn(book.pages, unit), seen = progress?.units[unit.unit]
      const read = pages.filter((p) => p.page !== null && seen?.pages.includes(p.page)).length
      const resumes = Boolean(resumeAt && pages.includes(resumeAt))
      const start = resumes ? resumeAt! : pages.find((p) => p.page === seen?.lastPage) ?? pages[0]
      const title = unitTitle(unit)
      const media = unpagedMedia(book, unit.unit)
      return { key: `unit:${unit.unit}`, title: `Unité ${unit.unit} · ${title}`, resumes, side: pages.length && read === pages.length ? '✓' : read ? `${read}/${pages.length}` : undefined, node: <>
        <p className="c7-facts">{pageRange(unit)} · 已看 {read}/{pages.length} 页<UnitTag book={book} unit={unit} /></p>
        {start ? <p className="c7-actions"><Link className="btn3 primary" to={pageUrl(book.id, start.key)} aria-label={resumes ? undefined : `打开单元 · Unité ${unit.unit} · ${title}`}>{resumes ? `继续读 p.${start.page}` : '打开单元'}</Link></p> : <p className="c7-facts">还没有页面</p>}
        <UnitSteps book={book} unit={unit} />
        {(unit.sections.length > 0 || media.length > 0) && <Rows label="课文与媒体">
          {unit.sections.map((section, index) => <TextRow key={`${section.startPage}:${index}`} book={book} section={section} />)}
          <MediaRows media={media} />
        </Rows>}
      </> }
    }),
    ...book.sections.map((section, index) => ({ key: `section:${index}`, title: section.title, node: <Rows label="页面"><TextRow book={book} section={section} /></Rows> })),
    ...(unpagedMedia(book).length ? [{ key: 'media', title: '未标页码和单元的媒体', node: <Rows label="媒体"><MediaRows media={unpagedMedia(book)} /></Rows> }] : []),
  ]
  const current = entries.find((entry) => entry.key === chosen) ?? entries.find((entry) => entry.resumes) ?? entries[0]
  // A book whose last page is outside every unit (a front page) still offers the way back to it.
  const loose = resumeAt && !entries.some((entry) => entry.resumes)
  return <div className="page3 textbook3-contents page5-fixed rd-tool c7">
    <div className="rd-bar">
      <h1 lang="fr" className="c7-title">{book.sourceRef.label}</h1>
      <span className="rd-bar-space" />
      {!book.pageCount && <span className="rd-bar-note">练习册音频</span>}
      {loose && <Link className="btn3 primary" to={pageUrl(book.id, progress.lastPage)}>继续读 p.{progress.lastPage}</Link>}
    </div>
    <ProgressWarning />
    <div className="rd-split">
      <section className="rd-index" aria-label="单元目录"><ul aria-label="单元列表">{entries.map((entry) => <li key={entry.key}><button type="button" className="rd-row" aria-pressed={entry.key === current?.key} aria-label={entry.title} onClick={() => setChosen(entry.key)}><span lang="fr">{entry.title}</span>{entry.side && <small aria-hidden="true">{entry.side}</small>}</button></li>)}</ul></section>
      <section className="rd-detail" aria-label="单元内容">
        {current && <><h2 lang="fr">{current.title}</h2>{current.node}</>}
        {!book.units.length && !book.sections.length && book.pages[0] && <p className="c7-actions"><Link className="btn3 primary" to={pageUrl(book.id, book.pages[0].key)}>打开第一页</Link></p>}
      </section>
    </div>
  </div>
}
