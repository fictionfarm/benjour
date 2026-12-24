import { Link, useNavigate } from 'react-router-dom'
import { useCallback, useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { WordReview } from '@/learn/wordReviews.mjs'
import { listened, viewed } from '@/learn/mainline.mjs'
import { levelOf } from '@/learn/unitSteps.mjs'
import { learnedVerbs } from '@/learn/unitExercises.mjs'
import { materialWithdrawn } from '@/learn/pruning.mjs'
import type { CahiersArticleReading } from '../reading/types'
import { libraryApi, listeningApi } from '@/v3/api'
import { catalogApi } from '../learn/catalog'
import { DailyExample } from '@/v3/examples/DailyExample'
import { ITEMS_BY_ID, POINTS_BY_KEY } from '@/v3/learn/bank'
import { compoundOf, evidenceOf, type CompoundItem } from '@/v3/learn/compound'
import { textbookListeningUrl, type BlindListening } from '@/v3/learn/listening'
import { exerciseSummary } from '@/v3/learn/mainline'
import { importedReadingApi, LITERATURE, paragraphsRead, readingTitle, type ImportedMagazineDaily, type ImportedReadingText } from '@/v3/learn/reading'
import { DAY_TONES, daySummary, type DayNames } from '@/v3/learn/daySummary'
import { SPEAKING_DOCUMENTS } from '@/v3/learn/speaking'
import { pieceTitle } from '@/v3/learn/writing'
import { RecordsContext } from '@/v3/learn/recordsContext'
import type { LearnRecords } from '@/v3/learn/types'
import { useTodayPagePlan } from '@/v3/learn/useTodayPagePlan'
import { dayName, settlementLine } from '@/v3/learn/wordReviews'
import { taskProgressLabel, taskReviewUrl } from '@/v3/pages/todayPresentation'
import { ToolbarLead } from '@/v3/shell/toolbarSlots'
import { studyStreak } from '@/v3/shell/progress'
import { MOOD_LABEL, SKILLS, pigOf, pigStage, skillDays, usePigTime, type Pig } from '@/v3/learn/pig'
import pigUrl from '@/v3/learn/pig.png'
import { useContextMenuRegion, type ContextMenuItem } from '@/v3/ui/contextMenuRegistry'
import { Cover } from '@/v3/ui/Cover'
import { Empty } from '@/v3/ui/Empty'
import { PushDeck } from '@/v3/ui/PushDeck'
import { SpeakButton } from '@/v3/ui/SpeakButton'
import { WordPopover } from '@/v3/ui/WordPopover'
import { QuickConjugation } from './TodayQuick'
import './today8.css'
import { SettingsLink } from '../shell/settingsLink'
import { textbookTitle, unitTitle } from '../../learn/textbookTitle.mjs'

/* 今天 (Neon, 2026-12-06). One screen, two columns. Left: the unit's own steps in one line (0.9.5: each a
   way to the line that takes it further), the day's session as four steps across, the chosen step's room
   pushed in from the side, and under it what else is open today (the book, the day's article, the radio). Right: 本本猪 with the streak and the last two weeks, then 今日复利:
   what earlier study pays back today, counted from the records, with the daily sentence at its foot.
   A finished session turns the left card into its settlement; three days away turns it into a way
   back in. The page has no visible title: the sidebar already says 今天.
   Task logic is the v6 page's, unchanged: completion, the primary task, actions. */

/** The last two weeks, oldest first: nothing, something, or three of the four skills on each local day. */
function recentDays(records: LearnRecords, today: string, count = 14) {
  const days = skillDays(records)
  const cursor = new Date(`${today}T12:00:00`)
  cursor.setDate(cursor.getDate() - (count - 1))
  return Array.from({ length: count }, () => {
    const day = [cursor.getFullYear(), String(cursor.getMonth() + 1).padStart(2, '0'), String(cursor.getDate()).padStart(2, '0')].join('-')
    cursor.setDate(cursor.getDate() + 1)
    const skills = days.get(day)?.size ?? 0
    return { day, level: skills >= 3 ? 'strong' : days.has(day) ? 'studied' : undefined }
  })
}

const STATE_LABEL = { done: '已完成', na: '不适用', locked: '锁住', current: '正在做', todo: '未做' } as const
const PAGES_LABEL: Record<string, string> = { input: '课本页', focus: '语法与词汇页', output: '输出页' }
const STEP_LABEL = { complete: '已完成', 'not-applicable': '不适用', active: '进行中', pending: '待开始', locked: '未开放', unavailable: '未接入' } as const

const dateLabel = (today: string) => {
  const date = new Date(`${today}T12:00:00`)
  return Number.isFinite(date.getTime()) ? `${date.getMonth() + 1} 月 ${date.getDate()} 日 · 周${'日一二三四五六'[date.getDay()]}` : ''
}

/* ---------- The page ---------- */

type Plan = ReturnType<typeof useTodayPagePlan>
type Unit = NonNullable<NonNullable<Plan['model']>['current']>

/* `?session=done` / `?session=open` show the finished or unfinished page for preview; `?away=1` the way back in;
   `?mainline=done` the day after the last B2 unit. */
export function TodayPage() {
  const plan = useTodayPagePlan()
  const { ready, model, error, retry, today, tasks, position } = plan
  // The plan holds the records back until the main line can be read. The rest of the page (节奏, 今日复利,
  // 今天还能做) needs only the records, so a main line that cannot be read does not take them down with it.
  const saved = useContext(RecordsContext)?.records
  const records = plan.records ?? saved
  const stalled = !ready && Boolean(records)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const title = model?.extra ? '加练' : model?.core && model.core.day !== today ? '继续上一局' : '今天'
  const query = new URLSearchParams(window.location.search), forced = query.get('session')
  const allDone = tasks.length > 0 && tasks.every((task) => task.done || ['input-complete', 'focus-complete'].includes(task.kind))
  const settled = forced === 'done' || forced !== 'open' && (allDone || Boolean(model?.extra && model.core?.complete && model.core.day === today))
  const pig = records ? pigOf(records, today) : undefined
  // 早 / 午 / 晚 sets the pig's tempo and tilt for every pig on the page (v8.css [data-time]).
  const pigTime = usePigTime()
  const away = query.get('away') === '1' || Boolean(pig && pig.away >= 3)
  // Nothing studied on any day yet: the first day has a card of its own (`?first=1` shows it for preview).
  const firstDay = query.get('first') === '1' || Boolean(records && skillDays(records).size === 0)
  // The settlement and the way back in each stand in front of the four lines until the learner asks for the lines.
  const [lines, setLines] = useState(false)
  const after = query.get('mainline') === 'done' || position.complete && !model?.current
  const current = after ? undefined : model?.current
  const book = current && plan.books?.find((entry) => entry.id === current.bookId)
  const units = current ? position.units.filter((unit) => unit.bookId === current.bookId) : []
  const unitAt = current ? units.findIndex((unit) => unit.unit === current.unit) : -1

  // The day's article from an imported magazine: offered only while 书库 holds an organised one.
  const [magazine, setMagazine] = useState<{ date: string; reading?: ImportedMagazineDaily }>()
  useEffect(() => {
    if (!ready) return
    let live = true
    Promise.resolve().then(() => importedReadingApi.magazineDaily(today, true))
      .then((reading) => { if (live) setMagazine({ date: today, reading }) })
      .catch(() => { if (live) setMagazine({ date: today }) })
    return () => { live = false }
  }, [ready, today])
  const daily = magazine?.date === today && magazine.reading && !materialWithdrawn(records?.pruning, 'magazine', magazine.reading.issue.id)
    && !materialWithdrawn(records?.pruning, 'magazine', magazine.reading.article.id) ? magazine.reading : undefined
  const cahiers = useCahiers(records, today)
  const radio = useRadio()

  return <div className="page3 page5-fixed v8-page v8-today" data-settled={settled || undefined} data-time={pigTime}>
    <h1 className="sr-only" ref={heading} tabIndex={-1}>{title}</h1>
    <ToolbarLead>
      <span className="v8-tag v8-today-date" data-tone="slate">{dateLabel(today)}</span>
      {current && <span className="v8-meta v8-today-where">{textbookTitle(book) || current.level}{unitAt >= 0 && ` · 单元 ${unitAt + 1} / ${units.length}`}</span>}
    </ToolbarLead>
    {error && !stalled && <p className="error3" role="alert">{error} <button className="btn3" type="button" onClick={retry}>重试</button></p>}
    {!records && <p className="v8-loading" role="status">正在读取学习记录…</p>}
    {records && <div className="v8-today-grid">
      <div className="v8-today-main">
        {/* The main line could not be read (or is still being read): its card says so, the rest of the page stands. */}
        {stalled ? <section className="v8-today-card v8-today-stalled" aria-label="核心一局">
            {error ? <p className="error3" role="alert">{error} <button className="btn3" type="button" onClick={retry}>重试</button></p>
              : <p className="v8-loading" role="status">正在读取学习记录…</p>}
          </section>
        /* After the last B2 unit the main line hands over to reading and listening, the ladders and the exams. */
        : !current ? after ? <After plan={plan} pig={pig} daily={daily} cahiers={cahiers} radio={radio} />
          : <section className="v8-today-card" aria-label="核心一局">
            <Empty title={`${position.missingBook ? `L’atelier ${levelOf(position.missingBook)}` : '主线教材'} 尚未完整导入。`} action={<Link className="btn3" to="/library/textbooks">打开课本</Link>} />
          </section>
          : settled && !lines && records && pig ? <Settled plan={plan} unit={current} pig={pig} records={records} showLines={() => setLines(true)} />
          : away && !lines && !settled && pig ? <Away plan={plan} unit={current} showLines={() => setLines(true)} />
          : firstDay && !lines && !settled && title === '今天' ? <FirstDay plan={plan} unit={current} skipped={position.units.filter((unit) => unit.skipped).length} showLines={() => setLines(true)} />
          : <Session plan={plan} mode={title === '今天' ? undefined : title} firstDay={firstDay} skipped={position.units.filter((unit) => unit.skipped).length} settled={settled ? () => setLines(false) : undefined} />}
        {/* After the main line the card itself holds the day's reading and listening. */}
        {!after && <Continue records={records} imported={plan.importedLiterature} daily={daily} cahiers={cahiers} radio={radio} />}
        {/* The room left under them: one conjugation at a time, answered in place. */}
        {!after && current && <QuickConjugation records={records} today={today} level={levelOf(current.bookId)} verbs={learnedVerbs(current.bookId, current.unit)} />}
      </div>
      <aside className="v8-today-rail" aria-label="节奏与复利">
        {pig && records && <Rhythm pig={pig} records={records} today={today} />}
        <DailySentence />
        {records && <Compound plan={plan} records={records} />}
      </aside>
    </div>}
  </div>
}

/* ---------- The right rail ---------- */

function SkillDots({ pig }: { pig: Pig }) {
  return <ul className="v8-skills" aria-label="今天学过">{SKILLS.map((skill) =>
    <li key={skill} data-done={pig.today[skill] || undefined} aria-label={`${skill}${pig.today[skill] ? '，学过' : '，没学'}`}><span aria-hidden="true">{skill}</span><i aria-hidden="true" /></li>)}</ul>
}

/** 本本猪: its pose shows the mood; beside it the streak and which of the four skills were studied today; under it the last two weeks. */
function Rhythm({ pig, records, today }: { pig: Pig; records: LearnRecords; today: string }) {
  const streak = studyStreak(records, new Date(`${today}T12:00:00`))
  return <section className="v8-zone v8-rhythm" data-mood={pig.mood} data-stage={pigStage(pig)} aria-label={`本本猪，${MOOD_LABEL[pig.mood]}`}>
    <div className="v8-rhythm-head">
      <img className="v8-pig" src={pigUrl} alt="" />
      <div className="v8-rhythm-streak">
        <p className="v8-rhythm-count"><span>连续</span> <strong className="v8-num">{streak}</strong> <span>天</span></p>
        <SkillDots pig={pig} />
      </div>
    </div>
    <div>
      {/* Five weeks, seven days across; a short window keeps the last two weeks in one line (today8.css). */}
      <p className="v8-zone-title"><span><span className="v8-days-wide">近 5 周</span><span className="v8-days-short">近 14 天</span></span><Link to="/me">月历 ›</Link></p>
      <ol className="v8-days14" aria-hidden="true">{recentDays(records, today, 35).map((day) =>
        <li key={day.day} data-level={day.level} data-today={day.day === today || undefined} />)}</ol>
    </div>
  </section>
}

/** A word from the review queue: dotted under, and a click opens what is kept about it. Nothing is asked of any model. */
function WordToken({ review, today }: { review: WordReview; today: string }) {
  const [anchor, setAnchor] = useState<DOMRect>()
  const close = useCallback(() => setAnchor(undefined), [])
  const quote = review.sentence ? `${review.sentence.before}${review.sentence.form}${review.sentence.after}` : undefined
  return <>
    <button type="button" className="v8-token" lang="fr" aria-haspopup="dialog" aria-expanded={Boolean(anchor)}
      onClick={(event) => setAnchor(event.currentTarget.getBoundingClientRect())}>{review.lemma}</button>
    {anchor && <WordPopover anchor={anchor} close={close} note={{ word: review.lemma, partOfSpeech: review.partOfSpeech || undefined, meaningZh: review.meaningZh || undefined, quote,
      status: `查过 ${review.lookups} 次 · ${review.availableOn <= today ? '已进复习' : `${dayName(review.availableOn, today)}进复习`}` }} />}
  </>
}

/** A grammar round started from 今天 with nothing chosen: due reviews first (Session.tsx, planSession). */
const TODAY_REVIEW = '/session?mode=today'
/** The chunks that are due, in a round of their own. */
/** The warm-up after a long break: one round of the conjugation drill, kept under 今天. */
const WARM_UP = '/fluency?mode=conjugation&from=today'
const DUE_CHUNKS = '/fluency?mode=chunks&due=1&from=today'

function useWindowHeight() {
  const [height, setHeight] = useState(() => window.innerHeight)
  useEffect(() => {
    const read = () => setHeight(window.innerHeight)
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  }, [])
  return height
}

/** 今日复利, counted from the records; under it, what today's records say was done (the same lines as 我的 › 进步's day). */
function Compound({ plan, records }: { plan: Plan; records: LearnRecords }) {
  const { today, tasks, dueReviews } = plan
  const focus = tasks.find((task) => task.line === 'focus')
  // A taller window shows more of the list and opens the day's lines: the rail runs to the foot of the page.
  const height = useWindowHeight()
  const { shown, rest, total } = compoundOf(records, today, dueReviews, height >= 880 ? 6 : height >= 790 ? 5 : 3)
  // With nothing done yet today, the last day of study stands there instead, under its date.
  const names: DayNames = {
    reading: (docId) => { const title = readingTitle(docId, plan.importedLiterature, plan.libraryBooks); return title === docId ? '一篇文学阅读' : title },
    writing: pieceTitle, speaking: (id) => SPEAKING_DOCUMENTS.find((doc) => doc.id === id)?.titleFr ?? '口语陈述',
  }
  const lastDay = [...skillDays(records).keys()].filter((day) => day <= today).sort().at(-1) ?? today
  const todays = daySummary(records, today, names)
  const done = todays.length > 0 ? todays : daySummary(records, lastDay, names)
  const doneTitle = todays.length > 0 ? '今天做过' : `上次学习 · ${Number(lastDay.slice(5, 7))} 月 ${Number(lastDay.slice(8))} 日`
  // Today's 语言聚焦 takes the due reviews and corrections first; once it is done, or after the last
  // textbook, a grammar round (reviews first, corrections from writing among them) does.
  const reviewUrl = focus && focus.saved && focus.available && !focus.done ? focus.to : TODAY_REVIEW
  const row = (item: CompoundItem) => {
    if (item.kind === 'word') return <><span className="v8-compound-text"><WordToken review={item.review} today={today} /><span className="v8-compound-note"> · {item.note}</span></span><SpeakButton text={item.review.lemma} /></>
    if (item.kind === 'correction') return <><span className="v8-compound-text"><span className="v8-compound-fr" lang="fr">{item.original} → {item.corrected}</span><span className="v8-compound-note"> · 习作改错到期</span></span>
      <Link className="btn3 quiet small" to={reviewUrl}>去改</Link></>
    if (item.kind === 'fixed') {
      // The grammar points come from the bank shipped with the app; an item it does not hold
      // (a unit exercise, a line from the learner's own writing) is counted and not named.
      const points = [...new Set(item.itemIds.map((id) => POINTS_BY_KEY.get(ITEMS_BY_ID.get(id)?.point ?? '')?.label).filter((label): label is string => Boolean(label)))]
      return <><span className="v8-compound-text">{item.count} 道旧错题今天一次改对{points.length > 0 && <span className="v8-compound-note"> · {points.slice(0, 2).join('、')}{points.length > 2 && ` 等 ${points.length} 个语法点`}</span>}</span><span className="v8-tag" data-tone="sage">已改对</span></>
    }
    return <><span className="v8-compound-text">到期复习{item.grammar > 0 && ` · 语法 ${item.grammar} 题`}{item.chunks > 0 && ` · 语块 ${item.chunks} 个`}</span>
      {item.grammar > 0 && <Link className="btn3 quiet small" to={reviewUrl}>{item.chunks > 0 ? '复习语法' : '去复习'}</Link>}
      {item.chunks > 0 && <Link className="btn3 quiet small" to={DUE_CHUNKS}>{item.grammar > 0 ? '复习语块' : '去复习'}</Link>}</>
  }
  return <section className="v8-zone v8-compound" aria-label="今日复利">
    <p className="v8-zone-title"><span>今日复利</span>{total > 0 && <span>{total} 项</span>}</p>
    {total > 0 ? <ul className="v8-compound-list">
      {shown.map((item) => <li key={item.id} className="v8-compound-row" data-kind={item.kind}>{row(item)}</li>)}
      {rest > 0 && <li className="v8-compound-rest">其余 {rest} 项在语言聚焦里</li>}
    </ul> : <div className="v8-compound-empty">
      <p>查过两次的词、接受的批改会进这里</p>
    </div>}
    {done.length > 0 && <details className="v8-today-done" aria-label={doneTitle} open={height >= 790 || undefined} key={height >= 790 ? 'open' : 'closed'}>
      <summary className="v8-zone-title"><span>{doneTitle}</span><span>{done.length} 项</span></summary>
      <ul>{done.map((line, index) => <li key={index}><span className="v8-tag" data-tone={DAY_TONES[line.kind]}>{line.kind}</span>
        {line.to ? <Link to={line.to} lang={line.lang}>{line.text}</Link> : <span lang={line.lang}>{line.text}</span>}</li>)}</ul>
    </details>}
  </section>
}

/** The daily sentence; it goes when there is no sentence. Its menu belongs to the sentence only. */
export function DailySentence() {
  const root = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  useContextMenuRegion(root, ({ target }) => {
    const card = target.closest('.v8-today-sentence'), text = card?.querySelector('.example3-fr')?.textContent
    if (!card || !text) return []
    // Words selected in the sentence get the page's French menu (翻译、朗读、加入词汇库: App.tsx's SelectionTranslate).
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && selection.anchorNode && card.contains(selection.anchorNode)) return []
    // The card's own three buttons, by name: the menu presses them, so there is one path for each.
    const press = (id: string, selector: string, label: (button: HTMLButtonElement) => string): ContextMenuItem[] => {
      const button = card.querySelector<HTMLButtonElement>(selector)
      return button ? [{ id, label: label(button), disabled: button.disabled, run: () => button.click() }] : []
    }
    return [
      ...press('translation', '.example3-daily-actions > button[aria-controls]', (button) => button.getAttribute('aria-label') ?? '看中文'),
      ...press('speak', '.speak5-button', (button) => button.getAttribute('aria-pressed') === 'true' ? '停止朗读' : '朗读'),
      ...press('favorite', '.example3-daily-actions button:is([aria-label="收藏"], [aria-label="取消收藏"])', (button) => button.getAttribute('aria-label') ?? '收藏'),
      { id: 'copy', label: '拷贝例句', separator: true, run: () => { void navigator.clipboard?.writeText(text) } },
      { id: 'examples', label: '去例句', run: () => { void navigate('/examples') } },
    ]
  })
  return <div ref={root} className="v8-zone v8-today-sentence"><DailyExample /></div>
}

/* ---------- 核心一局 ---------- */

type Way = { label: string; to: string }
type Row = { task: Plan['tasks'][number]; complete: boolean; active: boolean; state: keyof typeof STATE_LABEL; progress?: string; lockNote?: string
  /** The day's share of this line is done and the unit's step is not: how to go on with the unit from here. */
  more?: Way
  /** 输出 is one piece written and one spoken: the one that is not today's task, while the unit still lacks it. */
  also?: Way }

function rowsOf(plan: Plan, unit: Unit): Row[] {
  const { tasks, model, records } = plan
  // The locked output line shows the unit's input progress, not this session's share, and says where it opens.
  const unitInput = `单元输入 ${unit.pagesSeen + unit.audioHeard} / ${unit.inputTotal}`
  const focusNotApplicable = unit.steps.some((step) => step.id === 'focus' && step.status === 'not-applicable')
  /* Going on with a step of the unit without a task of the day's round: the same doors 书架 › 课本 gives each
     step (textbook/unitStepLinks.ts). Before 0.9.5 only that page had them, so a line whose share of the day
     was done could not take the unit further from here. */
  const unitQuery = new URLSearchParams({ book: unit.bookId, unit: unit.unit }).toString()
  const open = (id: string) => unit.steps.some((step) => step.id === id && ['pending', 'active'].includes(step.status))
  const write: Way = { label: '写一篇', to: `/writing?mode=today&${unitQuery}` }, speak: Way = { label: '说一段', to: `/speaking?mode=today&${unitQuery}` }
  const nextInput = nextInputUrl(plan, unit)
  const moreOf = (task: Row['task']): Way | undefined => {
    if (task.stepId === 'input') return open('input') && nextInput ? { label: '继续输入', to: nextInput } : undefined
    if (task.stepId === 'focus') return open('focus') ? { label: '再做一组', to: `/session?source=today&${unitQuery}` } : undefined
    if (task.stepId === 'output') return !open('output') ? undefined : !unit.wrote ? write : !unit.spoke ? speak : undefined
    if (task.stepId === 'fluency') return open('fluency') ? { label: '再练一轮', to: `/fluency?mode=conjugation&${unitQuery}&from=today` } : undefined
    return undefined
  }
  return tasks.map((task) => {
    const notApplicable = task.kind === 'focus-complete' && focusNotApplicable
    const complete = task.done || ['input-complete', 'focus-complete'].includes(task.kind)
    const active = !complete && model?.primary === task.id
    const state: keyof typeof STATE_LABEL = notApplicable ? 'na' : complete ? 'done' : task.locked ? 'locked' : active ? 'current' : 'todo'
    const session = taskProgressLabel(task, records)
    const other = task.kind === 'writing' ? speak : task.kind === 'speaking' ? write : undefined
    return { task, complete, active, state,
      progress: notApplicable ? '不适用' : task.locked && !complete ? unitInput : session,
      lockNote: task.locked && !complete ? `到 ${unit.inputUnlockAt} 开放` : undefined,
      more: complete && !plan.model?.extra ? moreOf(task) : undefined,
      also: !complete && !task.locked && other && open('output') && !(other === write ? unit.wrote : unit.spoke) ? other : undefined }
  })
}
/** The next page of the unit's input still to read, or the page of a track still to hear; none when the input is done. */
function nextInputUrl(plan: Plan, unit: Unit) {
  const { records } = plan
  const next = unit.inputPages.find((page) => records && !viewed(records, unit.bookId, page.page))
    ?? unit.inputPages.find((page) => records && unit.audio.some((medium) => !listened(records, unit.bookId, medium.id) && (medium.page === page.page || medium.locations?.some((location) => location.page === page.page))))
  return next ? `/library/textbooks/${unit.bookId}/${next.key}?from=today` : undefined
}
function inputUrlOf(plan: Plan, unit: Unit) {
  return nextInputUrl(plan, unit) ?? plan.tasks.find((task) => task.line === 'input')?.to
}
/** Which line opens first: the day's first move when it takes the unit further; else a line that can still take the unit
    further though its share of the day is done; else the day's first open task (a habit kept up), else the first line. */
function leadRow(rows: Row[]) {
  return rows.find((row) => row.active && row.task.advances) ?? rows.find((row) => row.more) ?? rows.find((row) => row.active) ?? rows.find((row) => !row.complete) ?? rows[0]
}
/** Starting a line: a saved task opens where it is kept; an extra one is written first. */
function useStart(plan: Plan) {
  const navigate = useNavigate(), { startExtra } = plan
  return (task: Row['task']) => {
    if (task.saved) void navigate(task.to)
    else void startExtra(task.line).then((to) => { if (to) void navigate(to) })
  }
}
/** « Unité 1 · Écoute »: the unit's number, then its own title when it has one. */
const unitName = (unit: { unit: string; title: string }) => { const title = unitTitle(unit); return `Unité ${unit.unit}${title ? ` · ${title}` : ''}` }
const CardTop = ({ tag, tone = 'oat', unit, children }: { tag?: string; tone?: string; unit: Unit; children?: ReactNode }) => <header className="v8-today-top">
  <p className="v8-today-unit">{tag && <span className="v8-tag" data-tone={tone}>{tag}</span>}<span className="v8-today-unit-name" lang="fr">{unitName(unit)}</span></p>
  {children}
</header>

const UNIT_SETTLED = ['complete', 'not-applicable']
/** The unit's own steps in one line over the four lines of the day: a tick for done, how far for a step under way, and
    what opens a step that is not open yet. Each step opens the line that takes it further; the next one to do is marked. */
function UnitTrack({ unit, rows, pick }: { unit: Unit; rows: Row[]; pick: (at: number) => void }) {
  const merged = unit.level === 'A1' || unit.level === 'A2'
  const count: Partial<Record<Unit['steps'][number]['id'], string>> = {
    input: `${unit.pagesSeen + unit.audioHeard} / ${unit.inputTotal}`,
    focus: `${Math.min(unit.exercisesDone, unit.focusTarget)} / ${unit.focusTarget}`,
    output: `${Number(unit.wrote) + Number(unit.spoke)} / 2`,
  }
  const settled = unit.steps.filter((step) => UNIT_SETTLED.includes(step.status)).length
  return <div className="v8-unit-line"><span className="v8-unit-line-title">本单元</span>
    <ol className="v8-unit-steps" aria-label="本单元各步">{unit.steps.map((step) => {
      // 词汇 is read with the input in A1 and A2, and on the pages listed under 语言聚焦 from B1; the quiz stands in the focus line.
      const line = step.id === 'vocabulary' ? merged ? 'input' : 'focus' : step.id === 'quiz' ? 'focus' : step.id
      const at = rows.findIndex((row) => row.task.line === line)
      const said = step.status === 'complete' ? undefined : step.status === 'not-applicable' ? '不适用'
        : step.status === 'locked' ? step.id === 'quiz' ? '未开放' : `输入到 ${unit.inputUnlockAt} 开放` : step.status === 'unavailable' ? '未接入' : count[step.id] ?? (step.status === 'active' ? '进行中' : undefined)
      const title = step.status === 'locked' ? step.id === 'quiz' ? unit.quiz.finished ? '复习错题后，第二天可重测' : '前五步完成后开放' : `输入做过一半后开放：单元输入 ${unit.pagesSeen + unit.audioHeard} / ${unit.inputTotal}` : step.reason
      const body = <>{step.status === 'complete' && <span className="v8-unit-tick" aria-hidden="true">✓</span>}<strong>{step.name}</strong>
        {step.status === 'complete' ? <span className="sr-only">{STEP_LABEL.complete}</span> : said ? <span>{said}</span> : <span className="sr-only">{STEP_LABEL[step.status]}</span>}</>
      return <li key={step.id} data-status={step.status} aria-current={unit.nextStep?.id === step.id ? 'step' : undefined}>
        {at >= 0 && step.status !== 'not-applicable' ? <button type="button" className="v8-unit-step" title={title} onClick={() => pick(at)}>{body}</button> : <span className="v8-unit-step" title={title}>{body}</span>}
      </li>
    })}</ol>
    <span className="v8-unit-count" aria-label={`本单元完成 ${settled} 步，共 ${unit.steps.length} 步`}>{settled} / {unit.steps.length}</span></div>
}

/** The four lines as steps across; the chosen step's room is pushed in from the side.
    Mode names 加练 / 继续上一局 when it isn't today's game; `settled` leads back to the settlement. */
function Session({ plan, mode, firstDay, skipped = 0, settled }: { plan: Plan; mode?: string; firstDay: boolean; skipped?: number; settled?: () => void }) {
  const { model, busy, records, today } = plan
  const id = useId()
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  const [picked, setPicked] = useState<string>()
  const start = useStart(plan)
  const current = model!.current!
  const [blindTracks, setBlindTracks] = useState<{ key: string; ids: Set<string> }>()
  const catalogueKey = `${current.bookId}:${current.level}`
  useEffect(() => {
    if (!current.bookId) return
    const controller = new AbortController()
    listeningApi.catalogue(controller.signal).then((books) => {
      if (!controller.signal.aborted) setBlindTracks({ key: catalogueKey, ids: new Set(books.flatMap((book) => book.units.flatMap((unit) =>
        unit.tracks.filter((track) => !track.listenOnly).map((track) => `${book.id}:${track.media}`)))) })
    }).catch(() => { /* Normal textbook playback remains available if the optional catalogue fails. */ })
    return () => controller.abort()
  }, [current.bookId, catalogueKey])

  const rows = rowsOf(plan, current), inputUrl = inputUrlOf(plan, current)
  const fallback = leadRow(rows)
  if (!fallback) return null
  const selected = rows.find((row) => row.task.id === picked) ?? fallback
  const index = rows.indexOf(selected)
  const pick = (to: number) => setPicked(rows[to].task.id)
  const choose = (event: KeyboardEvent, from: number) => {
    const last = rows.length - 1
    const to = ['ArrowDown', 'ArrowRight'].includes(event.key) ? (from === last ? 0 : from + 1) : ['ArrowUp', 'ArrowLeft'].includes(event.key) ? (from === 0 ? last : from - 1)
      : event.key === 'Home' ? 0 : event.key === 'End' ? last : -1
    if (to < 0) return
    event.preventDefault()
    pick(to)
    tabs.current[to]?.focus()
  }
  const done = rows.filter((row) => row.complete).length

  return <section className="v8-today-card" aria-label={model?.extra ? '加练四条线' : '核心一局四条线'}>
    <CardTop unit={current} tag={mode ?? (firstDay ? `${current.level} 起点 · 第 1 天` : undefined)} tone={firstDay && !mode ? 'slate' : 'oat'}>
      {settled ? <button type="button" className="btn3 quiet small" onClick={settled}>看今天的结算</button>
        : firstDay && !mode ? <SettingsLink className="btn3 quiet small">调整起点</SettingsLink>
        : null}
    </CardTop>
    {firstDay && !mode && skipped > 0 && <p className="v8-meta v8-today-skipped">起点前 {skipped} 个单元已跳过，课本目录里可翻看</p>}
    <UnitTrack unit={current} rows={rows} pick={(at) => { pick(at); tabs.current[at]?.focus() }} />
    {/* The four lines are the day's round: their counts are today's share, which the caption says. */}
    <p className="v8-rail-caption"><span>{model?.extra ? '加练一组' : '今天这一局'}</span><span>{done} / {rows.length}</span></p>
    <div className="v8-step-rail" role="tablist" aria-label="四条线" aria-orientation="horizontal">
      {rows.map((row, at) => {
        const on = row === selected
        // Wrapped so the shared selection thumb (buttonMotion: direct children of a tablist) leaves this rail alone.
        return <div key={row.task.line} role="presentation" className="v8-stop-slot"><button ref={(element) => { tabs.current[at] = element }} type="button" role="tab" className="v8-stop"
          id={`${id}-tab-${at}`} aria-selected={on} aria-controls={`${id}-panel`} tabIndex={on ? 0 : -1} data-state={row.state}
          onClick={() => pick(at)} onKeyDown={(event) => choose(event, at)}>
          <span className="v8-stop-top"><span className="v8-dot" aria-hidden="true">{row.complete && row.state !== 'na' ? '✓' : at + 1}</span>
            <span className="v8-stop-name">{row.task.name}<span className="sr-only">，{STATE_LABEL[row.state]}</span></span></span>
          <span className="v8-stop-progress">{row.progress ?? ' '}{row.lockNote && `\n${row.lockNote}`}</span>
        </button></div>
      })}
    </div>
    <PushDeck index={index} onIndex={pick} paneProps={(at) => ({ role: 'tabpanel', id: `${id}-panel`, 'aria-labelledby': `${id}-tab-${at}` })}>
      {rows.map((row) => <Focus key={row.task.id} row={row} current={current} model={model} records={records} today={today} busy={busy} inputUrl={inputUrl} lead={row === fallback}
        blindTracks={blindTracks?.key === catalogueKey ? blindTracks.ids : undefined} onStart={() => start(row.task)} />)}
    </PushDeck>
  </section>
}

function Focus({ row, current, model, records, today, busy, inputUrl, blindTracks, lead, onStart }: {
  row: Row; current: Unit; model: Plan['model']; records: Plan['records']; today: string
  /** `lead`: this is the line the card opens on, so its way on with the unit is the card's one default button. */
  busy: boolean; inputUrl?: string; blindTracks?: Set<string>; lead: boolean; onStart: () => void
}) {
  const { task, complete, active } = row
  // The card's top already names the unit, so the heading here is what this step asks: the piece's own title
  // ("Bienvenue ! · 写作") with the amount under it ("写 40 词"), or else the task in one line.
  const contentTitle = task.title
  const description = contentTitle && task.description?.endsWith(` · ${contentTitle}`) ? task.description.slice(0, -` · ${contentTitle}`.length) : task.description
  const notApplicable = row.state === 'na'
  const review = taskReviewUrl(task, records)
  // The unit already has this step, and today's task is one more of the same: kept up daily, it moves nothing in the unit.
  const kept = !complete && !notApplicable && !task.locked && task.available && !task.advances
  // A text from the library or a broadcast, given once the unit's own pages and tracks are done: new input, outside the unit.
  const outside = task.kind === 'reading' || task.kind === 'listening'
  const tracks = task.line === 'input' && task.kind !== 'textbook-listening' && task.saved && task.media.length > 0
  const single = tracks && task.media.length === 1 ? task.media[0] : undefined
  const actionLabel = task.line === 'focus' && model && model.due > 0 ? '开始复习' : '开始'
  // Words whose review day has come: the session will ask them back.
  const words = task.line === 'focus' && !notApplicable ? (records?.wordReviews ?? []).filter((entry) => entry.availableOn <= today).slice(0, 3) : []
  // The unit's own pages for this line, each a way straight into the book. A line without pages of its own (流利度) shows none.
  const pages = (task.line === 'input' ? current.inputPages : task.line === 'focus' ? [...current.focusPages, ...current.vocabularyPages] : task.line === 'output' ? current.outputPages : [])
    .filter((page, at, all) => page.page !== null && all.findIndex((other) => other.key === page.key) === at).slice(0, 14)
  return <div className="v8-focus" data-state={row.state}>
    <div className="v8-focus-head">
      <div className="v8-focus-head-text">
        <h2 className="v8-focus-title">{contentTitle ? <span lang="fr">{contentTitle}</span> : description ?? task.name}</h2>
        {contentTitle && description && <p className="v8-focus-text">{description}</p>}
      </div>
      {/* One track: its state and the blind listen sit beside the task, not in a row that repeats it. */}
      {single && <>{records && listened(records, task.sourceRef.id, single.id) && <span className="v8-tag" data-tone="sage">已听</span>}
        {blindTracks?.has(`${task.sourceRef.id}:${single.id}`) && <Link className="btn3 small" to={textbookListeningUrl(task.sourceRef.id, single.id, { mode: 'today', activity: task.activityId, book: task.sourceRef.id, unit: task.sourceRef.unit ?? '' })}>先盲听</Link>}</>}
    </div>
    <ul className="v8-focus-rows">
      {kept && (outside ? <li><span className="v8-tag" data-tone="sage">课外输入</span>
        <span className="v8-focus-row-text">本单元的输入已完成，这一项是课本以外的材料，不计入单元进度</span></li>
        : <li><span className="v8-tag" data-tone="sage">保持练习</span>
          <span className="v8-focus-row-text">{current.steps.some((step) => step.id === task.stepId && step.status === 'not-applicable') ? '本单元没有这一步的内容' : '本单元这一步已完成'}，做这一项不改变单元进度</span></li>)}
      {task.stepId === 'focus' && !notApplicable && <li><span className="v8-tag" data-tone="slate">单元语法</span>
        <span className="v8-focus-row-text">{exerciseSummary(current.exercises)}{current.exercises.length > 60 && ' · 做满 60 题算完成'}{model && model.due > 0 && ` · 到期复习 ${model.due} 题`}</span>
        {current.focusTarget > 0 && <span className="v8-meta">做过 {Math.min(current.exercisesDone, current.focusTarget)} / {current.focusTarget}</span>}</li>}
      {/* 输出 is finished by one piece written and one spoken; the day's round holds one of them, the other is offered beside it. */}
      {task.stepId === 'output' && !task.locked && <li><span className="v8-tag" data-tone="slate">单元输出</span>
        <span className="v8-focus-row-text">写作{current.wrote ? ' ✓' : ' 未做'} · 口语{current.spoke ? ' ✓' : ' 未做'}<span className="v8-focus-row-note"> · 各做一次算完成</span></span>
        {row.also && <Link className="btn3 small" to={row.also.to}>{row.also.label}</Link>}</li>}
      {words.length > 0 && <li><span className="v8-tag" data-tone="oat">查词复访</span>
        <span className="v8-focus-row-text v8-focus-words">{words.map((entry) => <WordToken key={entry.itemId} review={entry} today={today} />)}</span></li>}
      {tracks && !single && task.media.map((medium) => <li key={medium.id}>
        <span className="v8-focus-row-text">{medium.piste ? `音轨 ${medium.piste}` : medium.title ?? medium.id}{records && listened(records, task.sourceRef.id, medium.id) ? ' · 已听' : ''}</span>
        {blindTracks?.has(`${task.sourceRef.id}:${medium.id}`) && <Link className="btn3 small" to={textbookListeningUrl(task.sourceRef.id, medium.id, { mode: 'today', activity: task.activityId, book: task.sourceRef.id, unit: task.sourceRef.unit ?? '' })}>先盲听</Link>}
      </li>)}
      {task.dueChunks > 0 && <li><span className="v8-tag" data-tone="mauve">语块</span><span className="v8-focus-row-text">到期 {task.dueChunks} 个</span>
        <Link className="btn3 small" to={DUE_CHUNKS} aria-label={`到期语块 ${task.dueChunks} 个`}>复习</Link></li>}
      {pages.length > 0 && <li className="v8-focus-pages"><span className="v8-tag">{PAGES_LABEL[task.line] ?? '课本页'}</span>
        <span className="v8-focus-row-text">{pages.map((page) => {
          const seen = Boolean(records && viewed(records, current.bookId, page.page))
          return <Link key={page.key} className="v8-pill" data-status={seen ? 'complete' : undefined} to={`/library/textbooks/${current.bookId}/${page.key}?from=today`}
            aria-label={`第 ${page.page} 页${seen ? '，看过' : ''}`}>{seen && <span aria-hidden="true">✓ </span>}p.{page.page}</Link>
        })}</span>
        {task.line === 'input' && <span className="v8-meta">看过 {current.pagesSeen} / {current.inputPages.length}{current.audio.length > 0 && ` · 听过 ${current.audioHeard} / ${current.audio.length}`}</span>}</li>}
    </ul>
    <div className="v8-focus-foot"><div className="v8-actions v8-step-actions">
      {complete ? <>{row.more && <Link className={`btn3${lead ? ' primary' : ''}`} to={row.more.to}>{row.more.label}</Link>}{review && <Link className="btn3" to={review}>查看回顾</Link>}</>
        : task.locked ? <>{inputUrl && <Link className="btn3" to={inputUrl}>继续输入</Link>}<span className="v8-meta">输入做过一半后开放</span></>
        : <button type="button" className={`btn3${active ? ' primary' : ''}`} disabled={busy || !task.available || !model?.extra && !task.saved} onClick={onStart}>{actionLabel}</button>}
      {task.line === 'input' && !task.locked && inputUrl && <Link className="btn3 quiet" to={inputUrl}>翻看课本</Link>}
    </div></div>
  </div>
}

/** The finished session, in the card's place: which skills were lit, what the day leaves behind, and where to go next. */
function Settled({ plan, unit, pig, records, showLines }: { plan: Plan; unit: Unit; pig: Pig; records: LearnRecords; showLines: () => void }) {
  const { today, model } = plan
  const evidence = evidenceOf(records, today, settlementLine(records.wordReviews, today))
  const left = unit.steps.filter((step) => !UNIT_SETTLED.includes(step.status))
  return <section className="v8-today-card v8-today-state" aria-label="今天的结算">
    <div className="v8-settle-banner" data-mood="happy" data-stage="done">
      <img className="v8-pig" src={pigUrl} alt="" />
      <div className="v8-settle-words">
        <h2>今天这一局落印了 · <span lang="fr">Unité {unit.unit}</span></h2>
      </div>
      <SkillDots pig={pig} />
    </div>
    {evidence.length > 0 ? <ul className="v8-settle-evidence">{evidence.map((entry) => <li key={entry.id}><strong>{entry.title}</strong><p>{entry.text}</p></li>)}</ul>
      : <p className="v8-meta v8-settle-none">{settlementLine(records.wordReviews, today)}</p>}
    {/* The day's round is done; the unit may not be. What it still lacks is said here, and the lines behind the button take it on. */}
    {left.length > 0 && <p className="v8-meta v8-settle-unit">本单元 {unit.steps.length - left.length} / {unit.steps.length} 步 · 还差{left.map((step) => step.name).join('、')}</p>}
    {/* While the unit lacks steps the way on comes first and says what it is for (0.9.6): « 加练一组 » read as optional
        drilling, and a learner who wanted to go on with the unit did not take it for the door. */}
    <div className="v8-actions v8-step-actions">
      {left.length > 0 && model?.extra ? <><button type="button" className="btn3" onClick={showLines}>接着学本单元</button><Link className="btn3 quiet" to="/me">本月进步</Link></>
        : <><Link className="btn3" to="/me">本月进步</Link><button type="button" className="btn3 quiet" onClick={showLines}>{model?.extra ? '加练一组' : '看四条线'}</button></>}
    </div>
  </section>
}

/** What the first day's card calls a line, and how much of it today's round holds. Counts come from the round itself. */
function firstStep(task: Row['task']) {
  const track = task.media[0] && (task.media[0].piste ? `音轨 ${task.media[0].piste}` : task.media[0].title)
  if (task.line === 'input') return { name: task.media.length > 0 ? '先听一段' : '先读几页',
    amount: task.kind === 'textbook' ? [task.pages.length > 0 && `课本 ${task.pages.length} 页`, task.media.length > 0 && `音轨 ${task.media.length} 条`].filter(Boolean).join(' · ') : track }
  if (task.kind === 'grammar') return { name: '练几道', amount: `本单元 ${task.itemIds.length} 题` }
  if (task.kind === 'writing') return { name: '写两句', amount: task.words ? `${task.words} 词` : undefined }
  if (task.kind === 'speaking') return { name: '说两句', amount: task.speakingSeconds ? `${task.speakingSeconds} 秒` : undefined }
  return { name: task.name, amount: undefined }
}

/** The first day, nothing studied yet: where the main line starts and the three steps of its first round.
    One way in; the four lines themselves are a click away. */
function FirstDay({ plan, unit, skipped, showLines }: { plan: Plan; unit: Unit; skipped: number; showLines: () => void }) {
  const rows = rowsOf(plan, unit), start = useStart(plan)
  const next = rows.find((row) => row.active)
  const steps = rows.filter((row) => ['input', 'focus', 'output'].includes(row.task.line) && row.state !== 'na')
  return <section className="v8-today-card v8-today-state v8-first" aria-label="第一天">
    <div className="v8-settle-banner" data-mood="waiting" data-stage="idle" data-tone="slate">
      <img className="v8-pig" src={pigUrl} alt="" />
      <div className="v8-settle-words">
        <h2>从 {unit.level} 第一单元开始</h2>
        <p lang="fr">{unitName(unit)}</p>
      </div>
      <span className="v8-tag" data-tone="slate">第 1 天</span>
    </div>
    <ol className="v8-first-steps" aria-label="第一局的步骤">{steps.map((row, at) => {
      const step = firstStep(row.task)
      return <li key={row.task.line}><span className="v8-dot" aria-hidden="true">{at + 1}</span><strong>{step.name}</strong>{step.amount && <small>{step.amount}</small>}</li>
    })}</ol>
    {skipped > 0 && <p className="v8-meta v8-first-skipped">起点前 {skipped} 个单元已跳过，课本目录里可翻看</p>}
    <div className="v8-actions v8-step-actions">
      {next ? <button type="button" className="btn3 primary" disabled={plan.busy || !next.task.available || !plan.model?.extra && !next.task.saved} onClick={() => start(next.task)}>开始</button>
        : <button type="button" className="btn3 primary" onClick={showLines}>开始</button>}
      <button type="button" className="btn3" onClick={showLines}>看四条线</button>
      <SettingsLink className="btn3 quiet">调整起点</SettingsLink>
    </div>
  </section>
}

/** Three days away or more: no backlog, two ways back in. The warm-up is one round of the existing conjugation drill. */
function Away({ plan, unit, showLines }: { plan: Plan; unit: Unit; showLines: () => void }) {
  const rows = rowsOf(plan, unit), start = useStart(plan)
  const next = rows.find((row) => row.active)
  return <section className="v8-today-card v8-today-state" aria-label="回到上次进度">
    <div className="v8-settle-banner" data-mood="tired" data-stage="tired" data-tone="oat">
      <img className="v8-pig" src={pigUrl} alt="" />
      <div className="v8-settle-words">
        <h2>几天没来 · 从上次停下的地方接上</h2>
      </div>
      <span className="v8-tag" data-tone="oat"><span lang="fr">Unité {unit.unit}</span>{next && ` · ${next.task.name}`}{next?.progress && ` ${next.progress}`}</span>
    </div>
    <div className="v8-actions v8-step-actions">
      {next ? <button type="button" className="btn3 primary" disabled={plan.busy || !next.task.available || !plan.model?.extra && !next.task.saved} onClick={() => start(next.task)}>继续上一局</button>
        : <button type="button" className="btn3 primary" onClick={showLines}>继续上一局</button>}
      <Link className="btn3" to={WARM_UP} aria-label="先热身">先热身 · 变位速答</Link>
      <button type="button" className="btn3 quiet" onClick={showLines}>看四条线</button>
    </div>
  </section>
}

/** The main line is finished (the last B2 unit passed): the day is reading and listening, kept up, with
    the ladders, the exams and the shelf one step away. Which of the two was done today comes from the records. */
function After({ plan, pig, daily, cahiers, radio }: { plan: Plan; pig?: Pig; daily?: ImportedMagazineDaily; cahiers?: CahiersArticleReading; radio?: BlindListening }) {
  const article = daily ? { to: daily.link, title: daily.article.title, from: daily.issue.title, meta: `${daily.article.readMinutes} 分钟 · ${daily.article.level}` }
    : cahiers ? { to: `/library/cahiers/${encodeURIComponent(cahiers.article.id)}`, title: cahiers.article.title, from: '电影手册', meta: `${cahiers.article.readMinutes} 分钟 · ${cahiers.article.level}` } : undefined
  const done = pig ? [pig.today['读'], pig.today['听']].filter(Boolean).length : 0
  return <section className="v8-today-card v8-after" aria-label="主线已学完">
    <header className="v8-today-top">
      <p className="v8-today-unit"><span className="v8-tag" data-tone="sage">主线已学完</span><span className="v8-after-name">每天读一篇、听一期</span></p>
      <span className="v8-meta v8-after-count">今天 {done} / 2</span>
    </header>
    <ul className="v8-focus-rows">
      <li><span className="v8-tag" data-tone="oat">精读一篇</span>
        <span className="v8-focus-row-text">{article ? <><strong lang="fr">{article.title}</strong><small><span lang="fr">{article.from}</span> · {article.meta}</small></> : <strong>电影手册</strong>}</span>
        {pig?.today['读'] && <span className="v8-tag" data-tone="sage">今天读过</span>}
        <Link className={`btn3 small${pig?.today['读'] ? '' : ' primary'}`} to={article?.to ?? '/library/cahiers'}>开始读</Link></li>
      <li><span className="v8-tag" data-tone="mauve">电台盲听</span>
        <span className="v8-focus-row-text">{radio ? <><strong lang="fr">{radio.episode.title}</strong><small>{[radio.source.name, radio.episode.duration].filter(Boolean).join(' · ')}</small></> : <strong>每日盲听</strong>}</span>
        {pig?.today['听'] && <span className="v8-tag" data-tone="sage">今天听过</span>}
        <Link className="btn3 small" to="/listening?mode=practice">去盲听</Link></li>
      <AfterBook records={plan.records} imported={plan.importedLiterature} />
    </ul>
    <div className="v8-actions v8-step-actions">
      <Link className="btn3" to="/tasks">阶梯任务</Link>
      <Link className="btn3" to="/exams">考试样题</Link>
      <Link className="btn3 quiet" to="/library">书架</Link>
    </div>
  </section>
}
function AfterBook({ records, imported }: { records: Plan['records']; imported?: ImportedReadingText[] }) {
  const { doc, started, paragraph, to } = bookBeingRead(records, imported)
  if (!doc) return null
  return <li><span className="v8-tag">{started && paragraph > 0 ? '继续读' : '读书'}</span>
    <span className="v8-focus-row-text"><strong lang="fr">{doc.title}</strong><small>{doc.author} · {started && paragraph > 0 ? `第 ${paragraph} / ${started.count} 段` : '还没开始读'}</small></span>
    <Link className="btn3 small" to={to}>{started && paragraph > 0 ? '接着读' : '打开'}</Link></li>
}

/* ---------- 今天还能做 ---------- */

function useCahiers(records: Plan['records'], today: string) {
  const [cahiers, setCahiers] = useState<CahiersArticleReading>()
  useEffect(() => {
    let live = true
    libraryApi.cahiersDaily(today, true).then((value) => { if (live) setCahiers(value) }).catch(() => undefined)
    return () => { live = false }
  }, [today])
  return cahiers && !materialWithdrawn(records?.pruning, 'magazine', cahiers.article.id) ? cahiers : undefined
}
/* Today's episode, looked at without choosing it: the preview writes nothing (server/listeningNext.mjs).
   Opening it is what picks it. A failure leaves the item with its plain name. */
function useRadio() {
  const [radio, setRadio] = useState<BlindListening>()
  useEffect(() => {
    const controller = new AbortController()
    listeningApi.preview(controller.signal).then(setRadio).catch(() => undefined)
    return () => controller.abort()
  }, [])
  return radio
}

/** What else is open today, three at most: the book being read, the day's article (an imported
    magazine's when 书库 has one, otherwise the Cahiers'), and the radio. Each leads to the thing's own home. */
function Continue({ records, imported, daily, cahiers, radio }: { records: Plan['records']; imported?: ImportedReadingText[]; daily?: ImportedMagazineDaily; cahiers?: CahiersArticleReading; radio?: BlindListening }) {
  return <nav className="v8-continue" aria-label="今天还能做">
    <BooksItem records={records} imported={imported} />
    {daily ? <MagazineItem reading={daily} /> : <CahiersItem cahiers={cahiers} />}
    <Item to="/listening?mode=practice" kind="电台盲听" thumb={<Tile tone="mauve">RFI</Tile>}
      title={radio ? <span lang="fr">{radio.episode.title}</span> : '今天的一期'}
      meta={radio && [radio.source.name, radio.episode.duration].filter(Boolean).join(' · ')} />
  </nav>
}

function Item({ to, kind, thumb, title, by, meta }: { to: string; kind: ReactNode; thumb: ReactNode; title?: ReactNode; by?: ReactNode; meta?: ReactNode }) {
  return <Link className="v8-continue-item" to={to}>
    <span className="v8-today-thumb">{thumb}</span>
    <span className="v8-continue-text">
      <span className="v8-today-kind">{kind}</span>
      {title && <span className="v8-today-title">{title}</span>}
      {(by || meta) && <span className="v8-continue-meta">{by}{by && meta ? ' · ' : ''}{meta}</span>}
    </span>
  </Link>
}
const Tile = ({ children, tone }: { children: ReactNode; tone: string }) => <span className="v8-today-tile" data-tone={tone} aria-hidden="true">{children}</span>

/** The book being read: the latest one read among the bundled texts and organised 书库 imports (the same
    texts as the reading rotation), else the first bundled text, else the first import. */
function bookBeingRead(records: Plan['records'], imported: ImportedReadingText[] = []) {
  const texts = [
    ...LITERATURE.map((doc) => ({ id: doc.id, title: doc.title, author: doc.author, count: doc.paragraphs.length })),
    ...imported.filter((doc) => !LITERATURE.some((bundled) => bundled.id === doc.id)).map((doc) => ({ id: doc.id, title: doc.title, author: doc.author || '自己导入', count: doc.paragraphCount })),
  ].filter((doc) => !materialWithdrawn(records?.pruning, 'literature', doc.id))
  const reading = records?.reading.filter((entry) => entry.to > 0 && texts.some((doc) => doc.id === entry.docId))
    .sort((a, b) => b.at.localeCompare(a.at))[0]
  const started = texts.find((entry) => entry.id === reading?.docId)
  const doc = started ?? texts[0]
  const paragraph = started && records ? paragraphsRead(started.id, started.count, records.reading) : 0
  const to = started && paragraph > 0 ? `/library/literature/${encodeURIComponent(started.id)}?paragraph=${paragraph - 1}&from=today` : '/library/literature'
  return { doc, started, paragraph, to }
}
function BooksItem({ records, imported }: { records: Plan['records']; imported?: ImportedReadingText[] }) {
  const { doc, started, paragraph, to } = bookBeingRead(records, imported)
  return <Item to={to} kind="文学" thumb={doc && <Cover id={doc.id} title={doc.title} line={doc.author} kind="book" />}
    title={doc && <span lang="fr">{doc.title}</span>} by={doc?.author}
    meta={started && paragraph > 0 ? `第 ${paragraph} / ${started.count} 段` : '还没开始读'} />
}

/** The day's article from an imported magazine (书库), under that magazine's own title. */
function MagazineItem({ reading }: { reading: ImportedMagazineDaily }) {
  const { issue, article } = reading
  return <Item to={reading.link} kind={<span lang="fr">{issue.title}</span>} thumb={<Cover id={issue.id} title={article.title} line={issue.title} kind="magazine" />}
    title={<span lang="fr">{article.title}</span>} by={article.section && <span lang="fr">{article.section}</span>}
    meta={`${article.readMinutes} 分钟 · ${article.level}`} />
}

function CahiersItem({ cahiers }: { cahiers?: CahiersArticleReading }) {
  const article = cahiers?.article
  return <Item to={article ? `/library/cahiers/${encodeURIComponent(article.id)}` : '/library/cahiers'} kind="电影手册"
    thumb={article && cahiers ? <Cover id={cahiers.issue.id} title={article.title} line={`N° ${cahiers.issue.number}`} kind="magazine" image={catalogApi.coverUrl(cahiers.issue.id)} /> : <Tile tone="sage">N°</Tile>}
    title={article ? <span lang="fr">{article.title}</span> : '今天的一篇'} by={article?.author}
    meta={article && `${article.readMinutes} 分钟 · ${article.level}`} />
}
