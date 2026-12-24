import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { examsApi } from '../api'
import { PageHead } from '../ui/PageHead'
import { Panel } from '../ui/Panel'
import { ScrollArea } from '../ui/ScrollArea'
import { FilterTabs } from '../ui/FilterTabs'
import { usePlayer } from '../shell/playerContext'
import { useLearningStep } from '../shell/stepContext'
import { PageViewer } from './PageViewer'
import { WritingField } from './WritingField'
import { ProductionReview, RubricSource } from './ProductionReview'
import { AnswerField } from './ExamPractice'
import { ItemFeedback } from './ItemFeedback'
import { MockRecording, type MockRecordingHandle } from './MockRecording'
import { LiveExaminer } from './LiveExaminer'
import { useOralExaminerService } from './oralExaminer'
import { useMockAudio } from './useMockAudio'
import { OralDraw } from './OralDraw'
import { ExamLeft, ExamRight } from './ExamStage'
import { useStageTab, type StageTab } from './stageTab'
import { locatePage } from './oralDrawApi'
import { sectionNames, type Exam, type MockState, type SectionCode, type CriterionConfirmation } from './types'
import { mockGapLine } from './presentation'
import './exams7.css'
import './exams8.css'

const codes: SectionCode[] = ['co', 'ce', 'pe', 'po']
/** The parts a running or finished mock holds: all four, or the ones the paper has (server/exams/mock-rules.mjs). */
const heldBy = (state: MockState) => state.sectionCodes?.length ? state.sectionCodes : codes
const message = (e: unknown) => e instanceof Error ? e.message : '操作未保存，请重试。'
const clock = (n: number) => `${Math.floor(Math.max(0, n) / 60)}:${String(Math.floor(Math.max(0, n) % 60)).padStart(2, '0')}`
type Perform = (action: string, activity?: string, answers?: Record<string, string>) => Promise<MockState>

export function MockExamPage() {
  const { id = '' } = useParams()
  return <MockExam key={id} id={id} />
}
function MockExam({ id }: { id: string }) {
  const [params, setParams] = useSearchParams(), mockId = params.get('mock')
  const [exam, setExam] = useState<Exam>(), [state, setState] = useState<MockState>()
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [retry, setRetry] = useState(0)
  const [requestId] = useState(() => `mock-${crypto.randomUUID()}`)
  const queue = useRef<Promise<unknown>>(Promise.resolve()), pending = useRef(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const { player } = usePlayer()
  useEffect(() => {
    const controller = new AbortController()
    void Promise.all([examsApi.exam(id, controller.signal), mockId ? examsApi.mock(mockId, controller.signal) : Promise.resolve(undefined)]).then(([value, saved]) => {
      if (saved && saved.sourceRef.id !== id) throw new Error('模拟考记录与样题不一致。')
      setExam(value); setState(saved); setError('')
    }).catch((reason: unknown) => { if (!controller.signal.aborted) setError(message(reason)) })
    return () => controller.abort()
  }, [id, mockId, retry])
  const perform = useCallback<Perform>((action, activity, answers) => {
    pending.current++
    const work = queue.current.catch(() => {}).then(async () => {
      if (!mockId) throw new Error('模拟考尚未开始。')
      const value = await examsApi.mockAction(mockId, action, activity, answers)
      setState(value); setError(''); return value
    })
    queue.current = work
    void work.catch((e: unknown) => setError(message(e))).finally(() => { pending.current-- })
    return work
  }, [mockId])
  const activeId = state?.current?.activityId
  useEffect(() => {
    if (!mockId || !activeId) return
    const tick = () => { if (!pending.current) void perform('sync').catch(() => {}) }
    tick()
    const interval = window.setInterval(tick, 1000)
    return () => window.clearInterval(interval)
  }, [mockId, activeId, perform])
  useMockAudio(exam, state?.current ?? null)
  useEffect(() => () => { player.pause() }, [player])
  useEffect(() => { heading.current?.focus() }, [state?.current?.activityId, state?.allSubmitted, state?.current?.phase])
  const action = async (fn: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    try { await fn(); setError('') } catch (e) { setError(message(e)) } finally { setBusy(false) }
  }
  const start = () => action(async () => {
    if (!exam) return
    const value = await examsApi.mockStart(requestId, exam.sourceRef)
    setState(value); setParams({ mock: value.mockId })
  })
  // The toolbar carries the section and its clock through the four sections; its pill is the one way back to the list.
  const running = exam ? state?.current : undefined, parts = state ? heldBy(state).length : 4
  useLearningStep(running ? { title: `模拟考 · ${sectionNames[running.section]}`, progress: running.paused ? '已暂停' : `剩余 ${clock(running.remainingSeconds)}`, ratio: (state?.submittedSections.length ?? 0) / parts, skill: '考试' }
    : exam && state && !state.allSubmitted ? { title: '模拟考', progress: `${state.submittedSections.length} / ${parts} 已交`, ratio: state.submittedSections.length / parts, skill: '考试' } : undefined)
  if (!exam) return <div className="page3 rd-exam">{error ? <p role="alert">{error} <button className="btn3" onClick={() => setRetry((n) => n + 1)}>重试</button></p> : <p role="status">正在打开模拟考…</p>}</div>
  const feedback = error && <p className="error3 exam5-error" role="alert">{error} <button className="btn3 quiet" onClick={() => setRetry((n) => n + 1)}>重新读取</button></p>
  if (mockId && !state) return <div className="page3 rd-exam">{feedback || <p role="status">正在读取考试记录…</p>}</div>
  // Before it starts: the parts this paper's mock will hold. A paper without its oral pages or its recording is sat without that part.
  const offered = exam.mock?.eligible ? exam.mock.sections ?? codes : codes, partial = offered.length < codes.length
  if (!state) return <div className="page3 page5-fixed exam6-practice mock6-page rd-exam">
    <PageHead title="模拟考说明" subtitle={exam.title} headingRef={heading} actions={exam.mock?.eligible && <button className="btn3 primary" disabled={busy} onClick={start}>开始模拟考</button>} />
    {feedback}<Panel tone="rose" className="exam6-card mock6-intro" aria-label="模拟考说明" data-primary>
      {/* Text only: when it overflows, ScrollArea makes the region keyboard-scrollable (axe scrollable-region-focusable). */}
      <ScrollArea className="mock6-intro-scroll" label="模拟考说明">
      {exam.mock?.durations && <ol className="mock6-durations">{offered.map((code) => <li key={code}><span>{sectionNames[code]}</span><span>{code === 'po' ? `准备 ${exam.mock!.durations!.po.preparation} + 考试 ${exam.mock!.durations!.po.exam} 分钟` : `${exam.mock!.durations![code]} 分钟`}</span></li>)}</ol>}
      <ul className="mock6-rules">
        <li>每项到时间自动交卷。</li>
        <li>暂停会盖住题目并停表；直接离开页面，表照走。</li>
        <li>听力按顺序播放：整段一次，分段每段最多两遍，不能拖动或调速。</li>
        {partial ? <li>{mockGapLine(exam)}各项交完后看答案和评分，满分 {offered.length * 25}。</li>
          : <li>四项交完后看答案和评分；总分 50/100 且每项不低于 5/25 为通过。</li>}
      </ul>
      {!exam.mock?.eligible && <p role="status">{exam.mock?.reasons.join(' ') ?? '这套还不能做完整模拟考。'}</p>}
      </ScrollArea>
    </Panel>
  </div>
  if (state.current) return <ActiveSection key={state.current.activityId} exam={exam} state={state} perform={perform} feedback={feedback} />
  if (state.allSubmitted) return <MockResult exam={exam} state={state} feedback={feedback} refresh={() => perform('sync')} />
  return <div className="page3 page5-fixed mock6-page rd-exam"><PageHead title="分项已交卷" subtitle={exam.title} headingRef={heading}
    actions={<button className="btn3 primary" disabled={busy} onClick={() => void action(() => perform('next'))}>开始{sectionNames[state.nextSection!]}</button>} />
    {feedback}<Panel tone="rose" className="mock6-next" aria-label="模拟考进度" data-primary><ol className="mock6-durations">{heldBy(state).map((s) => <li key={s} data-done={state.submittedSections.includes(s) || undefined} aria-current={s === state.nextSection ? 'step' : undefined}><span>{sectionNames[s]}</span><span>{state.submittedSections.includes(s) ? '已交' : s === state.nextSection ? '下一项，开始后计时' : ''}</span></li>)}</ol></Panel></div>
}
function ActiveSection({ exam, state, perform, feedback }: { exam: Exam; state: MockState; perform: Perform; feedback: React.ReactNode }) {
  const current = state.current!, code = current.section, section = exam.sections[code]
  const [answers, setAnswers] = useState(current.answers), latest = useRef(current.answers), saved = useRef(current.answers)
  const [draftStatus, setDraftStatus] = useState('草稿已保存'), [busy, setBusy] = useState(false)
  const stage = useStageTab(code === 'po' ? 'own' : 'candidate')
  const [localError, setLocalError] = useState('')
  const saveTimer = useRef<number | undefined>(undefined), recording = useRef<MockRecordingHandle>(null), heading = useRef<HTMLHeadingElement>(null)
  const { player } = usePlayer(), examiner = useOralExaminerService()
  const flush = useCallback(async () => {
    window.clearTimeout(saveTimer.current)
    if (latest.current === saved.current) return
    const value = latest.current
    await perform('draft', current.activityId, value)
    saved.current = value; setDraftStatus('草稿已保存')
  }, [perform, current.activityId])
  const flushRef = useRef(flush)
  useEffect(() => { flushRef.current = flush })
  useEffect(() => {
    heading.current?.focus()
    const leave = () => { void flushRef.current().catch(() => {}) }
    window.addEventListener('pagehide', leave)
    return () => { window.removeEventListener('pagehide', leave); window.clearTimeout(saveTimer.current); leave() }
  }, [])
  const change = (id: string, text: string) => { setAnswers((value) => ({ ...value, [id]: text })); setDraftStatus('正在保存…') }
  useEffect(() => {
    latest.current = answers
    if (answers === saved.current) return
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => { void flush().catch(() => setDraftStatus('草稿保存失败，请重试')) }, 300)
    return () => window.clearTimeout(saveTimer.current)
  }, [answers, flush])
  const act = async (name: string) => {
    if (busy) return
    setBusy(true); setLocalError('')
    try {
      if (name !== 'resume') await flush()
      if (name === 'pause' || name === 'submit') { player.pause(); await recording.current?.stop() }
      await perform(name, current.activityId, name === 'submit' ? latest.current : undefined)
    } catch (e) { setLocalError(message(e)) } finally { setBusy(false) }
  }
  // A pending recorder is stopped/saved when polling moves this section to its result.
  const draw = (phase: 'preparation' | 'exam') => <OralDraw activityId={current.activityId} phase={phase} disabled={busy || current.paused} rubricPages={section.rubricPages.length}
    onShowRubric={() => stage.show('rubric')} onShowPage={(target) => { const at = locatePage(section, exam.id, target); if (at) stage.show(at.tab, at.index) }} />
  const title = `${sectionNames[code]}${code === 'po' ? current.phase === 'preparation' ? '准备' : '考试' : '模拟考'}`
  const shown = code === 'po' && stage.tab === 'rubric' ? 'rubric' : 'candidate'
  const paper = (tab: 'candidate' | 'rubric') => <>
    {tab === 'rubric' && !section.rubricPages.length && <p className="note3 exam9-source">这套没有评分表，按官方满分自评。</p>}
    <PageViewer key={`${tab}:${stage.page}`} exam={exam.id} pages={tab === 'rubric' ? section.rubricPages : section.pages} label={tab === 'rubric' ? '评分表' : '考生册'} initialIndex={stage.page} />
  </>
  const speaking = code === 'po' && current.phase === 'exam' && !current.paused
  const left = (own?: { label: string; node: React.ReactNode }) => <ExamLeft id="mock" label="题目与对话" subject={draw('exam')} own={own} tab={stage.tab} onTab={(tab) => stage.show(tab)} paper={paper} />
  return <div className="page3 page5-fixed exam6-practice mock6-page rd-exam" data-mock-section={code}>
    <PageHead title={title} headingRef={heading} info={<>{/* The clock is read in the toolbar (MockExam's useLearningStep); here it stays for assistive technology only. */}<span className="sr-only" role="timer" aria-label="本项剩余时间">剩余 {clock(current.remainingSeconds)}</span>
        {code !== 'po' && !current.paused && <span role="status" data-failed={draftStatus.includes('失败') || undefined}>{draftStatus}{draftStatus.includes('失败') && <button className="btn3 quiet" onClick={() => void flush().catch(() => {})}>重试保存</button>}</span>}<span>{state.submittedSections.length} / {heldBy(state).length} 已交</span></>}
      actions={<div className="row3"><button className="btn3" disabled={busy} onClick={() => void act(current.paused ? 'resume' : 'pause')}>{current.paused ? '继续模拟考' : '暂停'}</button>
        {!current.paused && <button className="btn3 primary" disabled={busy} onClick={() => void act(code === 'po' && current.phase === 'preparation' ? 'oral-exam' : 'submit')}>{code === 'po' && current.phase === 'preparation' ? '开始口语考试' : '交本项'}</button>}</div>} />
    {feedback}{localError && <p className="error3 exam5-error" role="alert">{localError}</p>}
    {current.paused ? <Panel tone="rose" className="mock6-paused" title="已暂停" data-primary><p>第 {state.pause.count} 次暂停 · 累计 {clock(state.pause.seconds)}</p></Panel>
      : speaking ? (examiner === 'google'
        ? <LiveExaminer ref={recording} mockId={state.mockId} activityId={current.activityId} maximum={state.durations.po.exam * 60} disabled={busy || current.paused} recordings={current.recordings} onSaved={() => { void perform('sync').catch(() => {}) }}
            left={(conversation) => left({ label: '对话', node: conversation })} />
        : <div className="live9 exam9">{left()}<ExamRight label="录音">
            <MockRecording ref={recording} mockId={state.mockId} maximum={state.durations.po.exam * 60} disabled={busy || current.paused} recordings={current.recordings} onSaved={() => { void perform('sync').catch(() => {}) }} />
          </ExamRight></div>)
      : <div className="exam6-columns">
        <Panel tone="paper" className="exam6-reader" aria-label="原卷">
          {code === 'po' && <FilterTabs label="口语材料" value={shown} onChange={(value) => stage.show(value as StageTab)} items={[{ value: 'candidate', label: '考生册', id: 'mock-candidate', panelId: 'mock-pages' }, { value: 'rubric', label: '评分表', id: 'mock-rubric', panelId: 'mock-pages' }]} />}
          <div className="page5-stack" id="mock-pages" {...(code === 'po' ? { role: 'tabpanel', 'aria-labelledby': `mock-${shown}` } : {})}>{paper(shown)}</div>
        </Panel>
        <Panel tone="rose" className="exam6-card" aria-label="模拟考答题卡" inert={busy} data-primary>
          {code === 'pe' && section.items.length === 1 && section.items[0].exercise === '整项' && <p className="note3">这套没有逐练习分值：按原卷题号分段写，整项 25 分。</p>}
          {code === 'pe' ? section.items.map((item) => <WritingField key={item.itemId} item={item} value={answers[item.itemId] ?? ''} onChange={(text) => change(item.itemId, text)} />)
            : code === 'po' ? draw('preparation')
              : [...new Set(section.items.map((i) => i.exercise))].map((group) => <section key={group} aria-label={`练习 ${group}`}><h3><button className="btn3 quiet" onClick={() => { const target = section.exercises.find((e) => e.number === group)?.page; const index = section.pages.findIndex((p) => p.file === target?.file && p.number === target.number); if (index >= 0) stage.show('candidate', index) }}>练习 {group}</button></h3>{section.items.filter((i) => i.exercise === group).map((item) => <div className="exam6-answer" key={item.itemId}><AnswerField item={item} value={answers[item.itemId] ?? ''} onChange={(text) => change(item.itemId, text)} /></div>)}</section>)}
        </Panel>
      </div>}
  </div>
}
function MockResult({ exam, state, refresh, feedback }: { exam: Exam; state: MockState; refresh: () => Promise<MockState>; feedback: React.ReactNode }) {
  const held = heldBy(state), outOf = state.outOf ?? 100
  const [code, setCode] = useState<SectionCode>(held[0]), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const { player } = usePlayer()
  const result = state.sections[code], section = exam.sections[code], production = code === 'pe' || code === 'po'
  const grade = async (itemId: string, points: number) => {
    if (!result || busy) return
    setBusy(true); setError('')
    try { await examsApi.selfGrade(result.started.activityId, itemId, points); await refresh(); window.dispatchEvent(new Event('parcours:learning-changed')) }
    catch (e) { setError(message(e)) } finally { setBusy(false) }
  }
  // A mock of fewer than four parts is never judged: once marked it is done, with its total out of what it held.
  const status = state.passed !== null ? state.passed ? '通过' : '未通过' : state.complete ? '已完成' : '待自评'
  const back = <Link className="btn3 primary" to={`/exams?exam=${encodeURIComponent(exam.id)}`}>回到考试与参考</Link>
  const recordings = result?.submitted && result.recordings?.length ? <p className="row3">{result.recordings.map((recording, i) => <button key={recording} className="btn3 quiet" onClick={() => void player.play({ key: `mock-recording:${recording}`, src: `/api/learn/exams/recordings/${recording}`, title: `口语录音 ${i + 1}` })}>回放口语录音 {i + 1}</button>)}</p> : undefined
  return <div className="page3 page5-fixed exam6-practice mock6-page rd-exam">
    <PageHead title={`模拟考结果 · ${status}`} headingRef={heading} info={<><span className="number5" role="status">总分 {state.total}/{outOf}{!state.complete && '（暂计）'}</span><span>用时 {clock(state.elapsedSeconds)}{state.pause.count > 0 && ` · 暂停 ${state.pause.count} 次 ${clock(state.pause.seconds)}`}</span></>}
      actions={back} />
    {feedback}{error && <p className="error3 exam5-error" role="alert">{error}</p>}
    {held.length < codes.length && <p className="mock6-summary">这次只考了{held.map((s) => sectionNames[s]).join('、')}，不满四项不判通过。</p>}
    {state.passed === false && <p className="mock6-summary">距 50 分差 {state.deficit} 分{state.belowMinimum.length > 0 && ` · 低于 5 分：${state.belowMinimum.map((s) => `${sectionNames[s]}（差 ${5 - (state.scores[s] ?? 0)}）`).join('、')}`}</p>}
    <FilterTabs label="自评分项" value={code} onChange={(v) => setCode(v as SectionCode)} items={held.map((s) => ({ value: s, label: `${sectionNames[s]} ${state.scores[s] ?? 0}/25`, id: `mock-result-${s}`, panelId: 'mock-result-panel' }))} />
    {production ? <div id="mock-result-panel" role="tabpanel" aria-labelledby={`mock-result-${code}`} className="exam9-wrap">
      {result?.submitted && <ProductionReview key={result.started.activityId} result={result} section={section} extra={recordings}
        head={result.reason === 'time-up' ? <p className="live9-meta">到时交卷</p> : undefined}
        paper={(tab) => <>{tab === 'rubric' && <RubricSource section={section} />}{tab === 'rubric' && !section.rubricPages.length && <p className="note3 exam9-source">这套没有评分表，按官方满分自评。</p>}
          <PageViewer key={`${code}:${tab}`} exam={exam.id} pages={tab === 'rubric' ? section.rubricPages : section.pages} label={tab === 'rubric' ? '评分表' : '考生册'} /></>}
        onReviewSaved={async () => { await refresh() }} onGrade={async (itemId: string, points: number, confirmation?: CriterionConfirmation) => { await examsApi.selfGrade(result.started.activityId, itemId, points, confirmation); await refresh(); window.dispatchEvent(new Event('parcours:learning-changed')) }} />}
    </div> : <div id="mock-result-panel" role="tabpanel" aria-labelledby={`mock-result-${code}`} className="exam6-columns">
      <Panel tone="paper" className="exam6-reader" aria-label="官方答案页">
        <PageViewer key={code} exam={exam.id} pages={result?.submitted ? result.answerPages : []} label="官方答案页" />
      </Panel>
      <Panel tone="rose" className="exam6-card" aria-label="自评答题卡" data-primary>
        {result?.submitted && <><h2 className="exam6-score">{sectionNames[code]} {result.score}/25{!result.complete && ' · 待自评'}</h2><p className="note3">{result.reason === 'time-up' ? '到时交卷 · ' : ''}自动 {result.automatic} + 自评 {result.manual}</p>
          {result.items.map((item) => <div className="exam6-answer" key={item.itemId}><h3>练习 {item.exercise} · 第 {item.number} 题{item.points !== null && item.points > 0 && ` · ${item.points} 分`}</h3>
            <ItemFeedback item={item} />
            {!item.auto && !item.referenceOnly && item.points !== null && <label>自评分<select disabled={busy} aria-label={`${sectionNames[code]} 练习 ${item.exercise} 第 ${item.number} 题自评分`} value={item.awarded ?? ''} onChange={(e) => { if (e.target.value !== '') void grade(item.itemId, Number(e.target.value)) }}><option value="">待自评</option>{Array.from({ length: item.points * 2 + 1 }, (_, i) => i / 2).map((n) => <option key={n} value={n}>{n} / {item.points}</option>)}</select></label>}
          </div>)}</>}
      </Panel>
    </div>}
  </div>
}
