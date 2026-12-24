import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { examsApi } from '@/v3/api'
import { useTodayPlan } from '@/v3/learn/useTodayPlan'
import { Segmented } from '@/v3/ui/Segmented'
import { levelLine } from './LevelProgress'
import { audienceNames, examEntries, examNumber, examTitle, mockBlockLine, mockGapLine, mockParts, paperReach } from './presentation'
import { sectionNames, type ExamCatalogue, type SectionCode } from './types'
import { QuickLookup } from '../reference/QuickLookup'
import { ReferenceTabs } from '../reference/ReferenceTabs'
import '../pages/tools7.css'
import '../pages/tools8.css'
import './exams8.css'

/* 考试样题 (UI v7), on the tool frame (src/v3/pages/tools7.css).
   Top row: level, kind, audience, and the one action (模拟考). Left: the papers of that level,
   scrolling instead of paging. Right: the selected paper, its four sections as one table: what
   each can do, your last and best score, and the link to practise or page through it.
   Before, each paper's four section links were in the list and its four sections again in the
   panel; now each section appears once. Filters, links and scores are the v6 page's own. */

const LEVELS = ['A1.1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']
const SECTIONS: SectionCode[] = ['co', 'ce', 'pe', 'po']

const KINDS: Record<string, string> = { choice: '选择', multi: '多选', matching: '配对', boolean: '判断', judgement: '判断', open: '开放' }
/** The paper's parts as the catalogue lists them: the exercises of each, with the kinds of question, the count and the points. */
function paper(exam: ExamCatalogue['exams'][number]) {
  if (exam.category !== 'paper') return []
  return SECTIONS.map((code) => {
    // A catalogue from an older server (or a test's short one) may list a part without its items.
    const section = exam.sections[code], all = section?.items ?? []
    const groups = [...new Set(all.map((item) => item.exercise))].map((name) => {
      const items = all.filter((item) => item.exercise === name)
      const total = section.exercises?.find((exercise) => exercise.number === name)?.total
      const sum = items.every((item) => item.points !== null) ? items.reduce((points, item) => points + (item.points ?? 0), 0) : null
      return { name, count: items.length, kinds: [...new Set(items.map((item) => KINDS[item.type]).filter(Boolean))].join('、'), points: total ?? sum }
    })
    return { code, minutes: section?.durationMinutes ?? null, groups }
  }).filter((part) => part.groups.length > 0)
}

export function ExamsPage() {
  const [data, setData] = useState<ExamCatalogue>()
  const [error, setError] = useState<string>()
  const [retry, setRetry] = useState(0)
  const [params, setParams] = useSearchParams()
  const { position } = useTodayPlan()
  // Coming back from a paper (the toolbar's back pill names it with ?exam=), the list opens on that paper's level and group.
  const named = data?.exams.find((exam) => exam.id === params.get('exam'))
  const level = params.get('level') ?? named?.level ?? position.current?.level ?? 'A1'
  const audience = params.get('audience') ?? 'all', requestedGroup = params.get('group') ?? (named?.category === 'prep-book' ? 'prep-book' : 'paper')
  const group = requestedGroup === 'prep-book' && level !== 'B2' ? 'paper' : requestedGroup
  // The way back from a paper names it (?exam=), so the list opens on the paper just done.
  const [selected, setSelected] = useState<string | undefined>(() => params.get('exam') ?? undefined)
  const entries = examEntries(data?.exams ?? [], level, audience, group)
  // A paper with an unfinished mock exam or section shows it in the list, and opens first.
  const unfinished = (id: string) => Boolean(data?.mocks?.[id]?.active) || SECTIONS.some((code) => data?.results[id]?.[code]?.active)
  const detail = entries.find((exam) => exam.id === selected) ?? entries.find((exam) => unfinished(exam.id)) ?? entries[0]
  const filter = (key: string, value: string) => { const next = new URLSearchParams(params); next.set(key, value); setParams(next) }
  useEffect(() => {
    const controller = new AbortController()
    void examsApi.catalogue(controller.signal).then((value) => { setData(value); setError(undefined) }).catch((reason: unknown) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '读取样题失败。') })
    return () => controller.abort()
  }, [retry])

  const groups = [['paper', '样题'], ...(level === 'B2' ? [['prep-book', '备考书']] : []), ['materials', '评分表与口试']] as [string, string][]
  // 口语只能翻看的样题，口语那一行指向同一级里口语可练（可抽题、可和考官对话）的样题。
  const oralPapers = entries.filter((exam) => exam.category === 'paper' && exam.sections.po?.practice)
  const mock = detail && data?.mocks?.[detail.id]
  const progress = data?.levels?.[level]
  const shown = (exam: NonNullable<typeof detail>) => SECTIONS.filter((code) => exam.category === 'prep-book' ? exam.sections[code].practice
    : exam.category !== 'materials' || ['pe', 'po'].includes(code) && (exam.sections[code].pages.length > 0 || exam.sections[code].rubricPages.length > 0))

  return <div className="page3 page5-fixed rd-tool rd-exams v8-md v8-ref-page">
    <h1 className="sr-only">考试样题</h1>
    <QuickLookup wide />
    <div className="rd-bar">
      <ReferenceTabs at="/exams" />
      <span className="rd-bar-space" />
      <select aria-label="对象" value={audience} onChange={(event) => filter('audience', event.target.value)}>
        <option value="all">全部对象</option>
        {[...new Set(['tp', 'junior', 'prim', 'pro', ...(data?.exams.map((exam) => exam.audience) ?? [])])].map((value) => <option key={value} value={value}>{audienceNames[value] ?? value}</option>)}
      </select>
    </div>
    {error && <p className="error3" role="alert">{error} <button className="btn3" onClick={() => setRetry((count) => count + 1)}>重试</button></p>}
    <div className="rd-split">
      <div className="v8-md-list">
      <div className="v8-md-filters v8-exam-filters">
        <Segmented label="等级" items={LEVELS.map((value) => [value, value] as const)} value={level} onChange={(value) => filter('level', value)} />
        <Segmented label="分类" items={groups} value={group} onChange={(value) => filter('group', value)} />
      </div>
      <nav className="rd-index" aria-label="样题列表">
        <ul>{entries.map((exam) => <li key={exam.id}><button type="button" className="rd-row" aria-pressed={detail?.id === exam.id} onClick={() => setSelected(exam.id)}>
          {/* Each paper says how far it goes (0.9.5): sit it as a mock exam, practise single parts, or only page through. */}
          <span>{examTitle(exam)}</span>{(unfinished(exam.id) || exam.activityRange || exam.category === 'paper') && <small>{unfinished(exam.id) ? '进行中' : exam.activityRange ?? paperReach(exam)}</small>}
        </button></li>)}</ul>
        {!data && !error && <p className="rd-empty" role="status">正在读取…</p>}
        {data && !entries.length && <p className="rd-empty">这一级没有</p>}
      </nav>
      </div>
      <section className="rd-detail surface" aria-label="样题详情">{detail && <>
        {/* The note says what a reader needs (a prep book's activities, that it does not count); never the paper's internal id. */}
        <header className="rd-detail-head v8-exam-head"><div><h2>{examTitle(detail)}</h2>
          {(detail.activityRange || detail.category === 'prep-book') && <span className="rd-bar-note">{[detail.activityRange, detail.category === 'prep-book' && '不计入成绩'].filter(Boolean).join(' · ')}</span>}
          {/* A mock of fewer than four parts says which and why; a paper with no mock at all says what is missing, instead of only lacking the button. */}
          {detail.category === 'paper' && (mockGapLine(detail) || !detail.mock?.eligible) && <span className="rd-bar-note v8-exam-reach">{mockGapLine(detail) || mockBlockLine(detail) || '不能模拟考：这套还没有导入完整。'}</span>}</div>
          {detail.mock?.eligible && <Link className="btn3 primary small" to={`/exams/${detail.id}/mock${mock?.active ? `?mock=${encodeURIComponent(mock.active.mockId)}` : ''}`}
            aria-label={`${detail.id} ${mock?.active ? '继续模拟考' : '模拟考'}`}>{mock?.active ? '继续模拟考' : mockParts(detail).length < SECTIONS.length ? `开始模拟考 · ${mockParts(detail).length} 项` : '开始模拟考'}</Link>}</header>
        <table className="rd-sections"><tbody>{shown(detail).map((code) => {
          const section = detail.sections[code], history = data?.results[detail.id]?.[code]
          const at = (activity: string) => `/exams/${detail.id}/${code}?activity=${encodeURIComponent(activity)}`
          return <tr key={code}>
            <th scope="row">{sectionNames[code]}</th>
            <td>{code === 'po' && detail.category === 'paper' && !section.practice ? <span className="v8-exam-oral">不可练{oralPapers.length > 0 && <> · 可练：{oralPapers.map((exam, i) => <span key={exam.id}>{i > 0 && '、'}<button type="button" className="v8-exam-oral-link" onClick={() => setSelected(exam.id)}>{Number.isFinite(examNumber(exam)) ? `${examNumber(exam)}${exam.audience === detail.audience ? '' : `（${audienceNames[exam.audience] ?? exam.audience}）`}` : examTitle(exam)}</button></span>)}</>}</span>
              : section.missingAudio ? '缺音频' : section.practice && ['pe', 'po'].includes(code) ? '按评分表自评' : section.practice ? `自动判 ${section.autoPoints}/${section.total} 分 · ${section.autoCount} 题` : ''}</td>
            <td className="rd-score">{history?.last && <span><Link to={at(history.last.activityId)} aria-label={`${sectionNames[code]}上次结果 ${history.last.score}/${history.last.total}`}>上次 {history.last.score}/{history.last.total}</Link>{history.last.complete ? '' : ' · 待自评'}</span>}
              {history?.best && <span>最好 {history.best.score}/{history.best.total}</span>}
              {(history?.oldCount ?? 0) > 0 && <span title="样题更新前的记录，没有计入成绩">另 {history!.oldCount} 次旧记录</span>}</td>
            <td className="rd-cell-actions">
              {history?.active && <Link className="btn3 primary small" to={at(history.active)}>继续</Link>}
              <Link className="btn3 small" to={`/exams/${detail.id}/${code}`} aria-label={`${detail.id} ${sectionNames[code]}${section.practice ? '练习' : '翻看'}`}>{section.practice ? '练习' : '翻看'}</Link>
            </td>
          </tr>
        })}</tbody></table>
        {/* What the paper holds, part by part: each exercise with its kind of question, how many, and its points. */}
        {paper(detail).length > 0 && <section className="v8-exam-paper" aria-label="卷面">
          {paper(detail).map(({ code, minutes, groups }) => <div key={code}>
            <h3><span>{sectionNames[code]}</span>{minutes !== null && <small>{minutes} 分钟</small>}</h3>
            <ol>{groups.map((group) => <li key={group.name}><span>{/^\d/.test(group.name) ? `练习 ${group.name}` : group.name}</span><span>{[group.kinds, `${group.count} 题`].filter(Boolean).join(' · ')}</span>{group.points !== null && <span>{group.points} 分</span>}</li>)}</ol>
          </div>)}
        </section>}
        {detail.category !== 'prep-book' && <section className="v8-exam-foot"><h3>{level} 成绩</h3>
          <p className="rd-line">{levelLine(progress)}</p>
          {mock?.last && <p className="rd-line"><Link to={`/exams/${detail.id}/mock?mock=${encodeURIComponent(mock.last.mockId)}`}>上次模拟考 {mock.last.total}/{mock.last.outOf ?? 100} · {mock.last.passed !== null ? mock.last.passed ? '通过' : '未通过' : mock.last.complete ? '不满四项，不判通过' : '待自评'}</Link></p>}
          {progress && Object.keys(progress.bestSections).length > 0 && <p className="rd-line">{Object.entries(progress.bestSections).map(([code, best]) =>
            `${sectionNames[code as SectionCode]} ${best.score}/25`).join(' · ')}</p>}
          {progress && !progress.passedAt && progress.deficit !== null && <p className="rd-line">距 50 分差 {progress.deficit} 分{progress.belowMinimum.length > 0 && ` · 低于 5 分：${progress.belowMinimum.map((code) => sectionNames[code]).join('、')}`}</p>}
        </section>}
      </>}</section>
    </div>
  </div>
}
