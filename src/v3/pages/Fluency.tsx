import { PageHead } from '../ui/PageHead'
import { Workspace } from '../ui/Workspace'
import { Panel } from '../ui/Panel'
import { ScrollArea } from '../ui/ScrollArea'
import { usePlayer } from '../shell/playerContext'
import { createSpeechAudio, type SpeechAudio } from '../shell/speechAudio'
import { useLearningStep } from '../shell/stepContext'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { conjugate, isKnownVerb, PERSONS, TENSES, type Tense } from '@/learn/conjugation.mjs'
import { normalizeLemma } from '@/learn/words.mjs'
import { ApiError, audioAnalysisApi, frenchSpeech, learnApi } from '../api'
import { grade, type Grade } from '../learn/answers'
import { BANK } from '../learn/bank'
import {
  FLUENCY_VERBS, availableTenses, cellItem, cellKey, chooseReading, chooseText, conjugationStats, missedConjugations, pickCell, previousConjugation, previousRereads,
  readingLabel, seededRandom, subjectOf, TENSE_LABELS, wordCount, wordsPerMinute, type FluencyText, type ReadingKind,
} from '../learn/fluency'
import { clockLabel } from '../learn/speaking'
import { useRecords } from '../learn/recordsContext'
import { recordId } from '../learn/outbox'
import type { AudioAnalysis, AudioAnalysisMode, ConjugationRecord, FluencyInput, FluencyRecord, LearnRecords, RereadRecord } from '../learn/types'
import { AudioPlayback } from '../speaking/AudioPlayback'
import { RecordingPlayButton } from '../speaking/RecordingPlayButton'
import { AudioAnalysisResult } from '../speaking/AudioAnalysisPanel'
import { SettingsLink } from '../shell/settingsLink'
import { useAudioAnalysisStatus, type AudioAnalysisStatusState } from '../speaking/useAudioAnalysisStatus'
import { useTimedRecording, type TimedTake } from '../speaking/useTimedRecording'
import { createNextSpeech } from '../learn/nextSpeech'
import { useActivity } from '../learn/activity'
import { unitFluencyVerbs, unitSyllabus } from '@/learn/unitExercises.mjs'
import type { MainlineLevel } from '@/learn/mainline.mjs'
import { ACCENTS } from '../learn/accents'
import { useTodayPlan } from '../learn/useTodayPlan'
import { chunkCountLabel, chunkRoundCounts } from '../learn/chunks'
import { localDate } from '../learn/schedule'
import { ChunkRecall } from './ChunkRecall'
import { QuickLookup } from '../reference/QuickLookup'
import './drills7.css'
import './drill8.css'

type Mode = 'today' | 'conjugation' | ReadingKind
type Stage = 'conjugation' | 'conjugation-summary' | ReadingKind | 'summary' | 'chunks'
const secondsLabel = (seconds: number) => seconds.toFixed(1)
const elapsed = (since: number) => Math.max(0.001, (performance.now() - since) / 1000)
const message = (error: unknown) => error instanceof Error ? error.message : '记录没有保存上。'

/** 再来一轮: the same address with a new `n`, which the page's key reads as a new round (as 再练一组 does in Session.tsx). */
function anotherRound(params: URLSearchParams, drop: string[] = []) {
  const next = new URLSearchParams(params)
  for (const name of drop) next.delete(name)
  next.set('n', Date.now().toString(36))
  return `/fluency?${next}`
}

export function FluencyPage() {
  const activity = useActivity(), { ready: activityReady } = activity
  const plan = useTodayPlan()
  const { records, error } = useRecords()
  const [params] = useSearchParams(), navigate = useNavigate()
  const value = params.get('mode')
  const verb = params.has('verb') ? normalizeLemma(params.get('verb') ?? '') : undefined
  const tense = params.get('tense') as Tense | null
  const mode: Mode = value === 'today' || value === 'shadow' || value === 'reread' ? value : 'conjugation'
  if (error) return <div className="page3"><p className="error3">{error}</p></div>
  if (!records || !activityReady) return <div className="page3"><p className="note3">正在准备练习…</p></div>
  // A mainline conjugation task continues into its own chunk round under mode=chunks, so a reload stays there.
  const chunkTask = activity.task?.kind === 'conjugation' && activity.task.chunkIds?.length ? activity.task : undefined
  if (value === 'chunks') return <ChunkRecall key={params.toString()} records={records} chunks={plan.chunks} task={chunkTask} dueOnly={params.get('due') === '1'} fromToday={params.get('from') === 'today'} context={activity.context}
    onAgain={() => void navigate(anotherRound(params))}
    scope={{ bookId: activity.bookId, unit: activity.unit, level: activity.level, studiedUnits: plan.position.units.filter((unit) => unit.complete) }} />
  if (mode === 'conjugation' && ((verb !== undefined && !isKnownVerb(verb)) || (tense !== null && !TENSES.includes(tense))
    || (verb && tense && !PERSONS.some((person) => conjugate(verb, tense, person).length)))) {
    return <div className="page3 rd-drill"><h1>暂时不能练这一组变位</h1><p>动词或时态无效，或者这一组没有可用的形式。</p><Link className="btn3" to="/verbs">打开动词表</Link></div>
  }
  return <FluencyRunner verb={mode === 'conjugation' ? verb : undefined} tense={mode === 'conjugation' ? tense ?? undefined : undefined} key={params.toString()} records={records} mode={mode} focusMissed={params.get('focus') === 'missed'} />
}

function FluencyRunner({ records, mode, focusMissed, verb, tense }: { records: LearnRecords; mode: Mode; focusMissed: boolean; verb?: string; tense?: Tense }) {
  const { recordFluency, attachFluencyAudioAnalysis, attachShadowAudioAnalysis } = useRecords()
  const activity = useActivity()
  const plan = useTodayPlan()
  const [initial] = useState(records)
  const [sessionId] = useState(() => activity.task?.activityId ?? `f-${mode}-${crypto.randomUUID()}`)
  const [reading] = useState(() => mode === 'shadow' || mode === 'reread' ? mode : chooseReading(initial.fluency))
  const [text] = useState(() => chooseText(reading, initial.fluency))
  const hasChunks = Boolean(activity.task?.kind === 'conjugation' && activity.task.chunkIds?.length)
  const [params, setParams] = useSearchParams(), navigate = useNavigate()
  const toToday = mode === 'today' || Boolean(activity.context.sourceRef) || params.get('from') === 'today'
  const [stage, setStage] = useState<Stage>(() => hasChunks && initial.fluency.some((r) => r.kind === 'round-complete' && r.activityId === activity.task?.activityId) ? 'chunks' : mode === 'today' ? 'conjugation' : mode)
  const [roundCompleted, setRoundCompleted] = useState(false)
  const [outcomes, setOutcomes] = useState<FluencyRecord[]>([])
  const [rereadTakes, setRereadTakes] = useState<Partial<Record<number, TimedTake>>>({})
  const [rereadAnalyses, setRereadAnalyses] = useState<Partial<Record<number, AudioAnalysis>>>({})
  const [shadowTakes, setShadowTakes] = useState<Partial<Record<number, TimedTake>>>({})
  const [shadowAnalyses, setShadowAnalyses] = useState<Partial<Record<number, AudioAnalysis>>>({})
  const [pending, setPending] = useState(0)
  const [failures, setFailures] = useState<{ record: FluencyInput; error: string }[]>([])
  const [attachFailures, setAttachFailures] = useState<{ rep: number; shadow?: boolean; analysis: AudioAnalysis; error: string }[]>([])
  const retrying = useRef(false)
  const action = useRef<HTMLButtonElement>(null)
  const back = useRef<HTMLAnchorElement>(null)
  const summary = stage === 'summary' || stage === 'conjugation-summary'
  const totalFailures = failures.length + attachFailures.length
  const blocked = pending > 0 || totalFailures > 0
  const hasRereadTakes = Object.values(rereadTakes).some((take) => Boolean(take?.audio))
  const hasShadowTakes = Object.values(shadowTakes).some((take) => Boolean(take?.audio))
  const summaryAudioStatus = useAudioAnalysisStatus(stage === 'summary' && (reading === 'reread' ? hasRereadTakes : hasShadowTakes))

  const write = useCallback(async (input: FluencyInput) => {
    // Its own clientId, kept with a failure: 重试保存 after the queue already saved it is answered with the stored row.
    const record: FluencyInput = input.clientId ? input : { ...input, clientId: recordId() }
    setPending((count) => count + 1)
    try {
      // Handed to the record queue at once, round-complete included: the queue sends in order, so it goes
      // after the tenth answer even when that answer's save fails and is retried (outbox.ts).
      await recordFluency({ ...record, ...activity.context })
    }
    catch (error) { setFailures((current) => [...current, { record, error: message(error) }]) }
    finally { setPending((count) => count - 1) }
  }, [recordFluency, activity.context])
  const persist = useCallback((record: FluencyInput) => {
    setOutcomes((current) => [...current, { ...record, at: new Date().toISOString() }])
    void write(record)
  }, [write])
  const saveRereadAnalysis = useCallback(async (rep: number, analysis: AudioAnalysis) => {
    setRereadAnalyses((current) => ({ ...current, [rep]: analysis }))
    setOutcomes((current) => current.map((row) => row.kind === 'reread' && row.sessionId === sessionId && row.rep === rep ? { ...row, audioAnalysis: analysis } : row))
    setAttachFailures((current) => current.filter((item) => item.shadow || item.rep !== rep))
    setPending((count) => count + 1)
    try {
      if (attachFluencyAudioAnalysis) await attachFluencyAudioAnalysis(sessionId, rep, analysis)
      else await learnApi.attachFluencyAudioAnalysis(sessionId, rep, analysis)
    } catch (error) {
      setAttachFailures((current) => [...current.filter((item) => item.shadow || item.rep !== rep), { rep, analysis, error: message(error) }])
    } finally {
      setPending((count) => count - 1)
    }
  }, [attachFluencyAudioAnalysis, sessionId])
  // A sentence analysed on the summary page is attached to this round's saved shadow record.
  const saveShadowAnalysis = useCallback(async (index: number, analysis: AudioAnalysis) => {
    setShadowAnalyses((current) => ({ ...current, [index]: analysis }))
    setOutcomes((current) => current.map((row) => row.kind === 'shadow' && row.sessionId === sessionId
      ? { ...row, audioAnalyses: [...(row.audioAnalyses ?? []).filter((entry) => entry.sentenceIndex !== index), { sentenceIndex: index, analysis }].sort((a, b) => a.sentenceIndex - b.sentenceIndex) }
      : row))
    setAttachFailures((current) => current.filter((item) => !item.shadow || item.rep !== index))
    setPending((count) => count + 1)
    try {
      if (attachShadowAudioAnalysis) await attachShadowAudioAnalysis(sessionId, index, analysis)
      else await learnApi.attachShadowAudioAnalysis(sessionId, index, analysis)
    } catch (error) {
      setAttachFailures((current) => [...current.filter((item) => !item.shadow || item.rep !== index), { rep: index, shadow: true, analysis, error: message(error) }])
    } finally {
      setPending((count) => count - 1)
    }
  }, [attachShadowAudioAnalysis, sessionId])

  useEffect(() => {
    if (summary && !blocked) (action.current ?? back.current)?.focus()
  }, [stage, summary, blocked])
  useEffect(() => { document.getElementById('main-content')?.scrollTo({ top: 0 }) }, [stage])
  // The address follows the mode on screen: entering the chunk round switches it to mode=chunks.
  useEffect(() => {
    if (stage === 'chunks') setParams((current) => { const next = new URLSearchParams(current); next.set('mode', 'chunks'); return next }, { replace: true })
  }, [stage, setParams])

  const retry = async () => {
    if (retrying.current) return
    retrying.current = true
    const failed = failures
    const failedAttachments = attachFailures
    setFailures([])
    setAttachFailures([])
    for (const { record } of failed.sort((a, b) => Number(a.record.kind === 'round-complete') - Number(b.record.kind === 'round-complete'))) await write(record)
    for (const { rep, shadow, analysis } of failedAttachments) await (shadow ? saveShadowAnalysis(rep, analysis) : saveRereadAnalysis(rep, analysis))
    retrying.current = false
  }
  const doneConjugation = useCallback((completed: boolean) => {
    setRoundCompleted(completed)
    if (completed) void write({ kind: 'round-complete', count: 10, sessionId })
    setStage('conjugation-summary')
  }, [write, sessionId])
  const doneReading = useCallback(() => setStage('summary'), [])
  const stats = conjugationStats(outcomes)
  const previous = previousConjugation(initial.fluency, sessionId)
  const targeted = focusMissed ? missedConjugations(initial.fluency) : []
  const latest = new Map(outcomes.filter((record) => record.kind === 'conjugation').map((record) => [cellKey(record), record.correct]))
  const cleared = !blocked && targeted.length > 0 && targeted.every((cell) => latest.get(cellKey(cell)) === true)

  if (stage === 'chunks') return <ChunkRecall records={records} chunks={plan.chunks} task={activity.task} context={activity.context}
    scope={{ bookId: activity.bookId, unit: activity.unit, level: activity.level, studiedUnits: plan.position.units.filter((unit) => unit.complete) }} />

  return (
    // The toolbar names the conjugation drill and counts its questions; the head does not repeat them.
    <div className={`page3 session3 fluency3 page5-fixed rd-drill v8-page v8-drill${stage === 'conjugation' ? ' session5' : ''}`} data-step-title={stage === 'conjugation' ? '' : undefined}
      data-wide={stage === 'summary' && (reading === 'reread' ? hasRereadTakes : hasShadowTakes) ? '' : undefined}>
      {totalFailures > 0 && <div className="error3" role="alert">
        <p>有 {totalFailures} 条记录没有保存上：{failures[0]?.error ?? attachFailures[0]?.error}</p>
        <button type="button" className="btn3" disabled={pending > 0} onClick={() => void retry()}>重试保存</button>
      </div>}
      {stage === 'conjugation' && <Conjugation
        history={initial} sessionId={sessionId} level={activity.level}
        unitTenses={activity.task?.tenses ?? (activity.context.sourceRef ? unitSyllabus(activity.bookId, activity.unit).tenses : undefined)} unitVerbs={activity.task?.verbs ?? (activity.context.sourceRef ? unitFluencyVerbs(activity.bookId, activity.unit) : undefined)}
        persist={persist} onDone={doneConjugation} focusMissed={focusMissed} verb={verb} tense={tense}
      />}
      {stage === 'shadow' && <Shadow text={text} sessionId={sessionId} takes={shadowTakes}
        onTake={(index, take) => setShadowTakes((current) => ({ ...current, [index]: take }))} persist={persist} onDone={doneReading} />}
      {stage === 'reread' && <Reread text={text} sessionId={sessionId} history={initial.fluency} takes={rereadTakes}
        onTake={(rep, take) => setRereadTakes((current) => ({ ...current, [rep]: take }))}
        persist={persist} onDone={doneReading} />}
      {summary && (() => {
        const score = (stage === 'conjugation-summary' || mode === 'today') && <>
          <p className="fluency3-score">答对 {stats.right} / {stats.total} · 平均每题 {secondsLabel(stats.seconds)} 秒{previous && `（上次 ${secondsLabel(previous.seconds)} 秒）`}</p>
          {stats.missed.length > 0 && <>
            <h2>答错的</h2>
            <ul className="missed3">{stats.missed.map((record, index) => <li key={index}>
              <p className="zh">{subjectOf(record)} · {record.verb} · {TENSE_LABELS[record.tense]}</p>
              <p className="fr" lang="fr">{cellItem(record).answer}</p>
            </li>)}</ul>
          </>}
          {cleared && <p className="note3">{`刚才答错的 ${targeted.length} 题都练对了，已从「我的」里移出。`}</p>}
        </>
        const saving = pending > 0 && <p className="note3" role="status">正在保存记录…</p>
        const actions = stage === 'conjugation-summary' && hasChunks && roundCompleted
          ? <button ref={action} type="button" className="btn3 primary" disabled={blocked} onClick={() => setStage('chunks')}>继续语块回想（{chunkCountLabel(chunkRoundCounts(plan.chunks.filter((chunk) => activity.task?.chunkIds?.includes(chunk.id)), records.fluency, localDate(new Date()), activity.task?.activityId))}）</button>
          : stage === 'conjugation-summary' && mode === 'today' && !activity.task
          ? <button ref={action} type="button" className="btn3 primary" disabled={blocked} onClick={() => setStage(reading)}>继续{readingLabel(reading)}</button>
          : blocked
            ? <button type="button" className="btn3 primary" disabled>保存后{mode === 'today' ? '回到今天' : '回到练习'}</button>
            : toToday ? <Link ref={back} className="btn3 primary" to="/">回到今天</Link>
            // Free practice goes on by default; leaving is the second choice. Missed cells that are all cleared are not asked for again.
            : <><Link className="btn3" to="/practice/fluency">回到练习</Link>
              <button ref={action} type="button" className="btn3 primary" onClick={() => void navigate(anotherRound(params, cleared ? ['focus'] : []))}>再来一轮</button></>
        // The way back in the toolbar already says 流利度: the summary's title is for screen readers, and the text's own name heads the page.
        if (stage === 'summary') return <>
          <PageHead title="流利度小结" hideTitle />
          {reading === 'shadow'
            ? <ReadingSummary mode="shadow" status={summaryAudioStatus} analyses={shadowAnalyses} onAnalysis={(index, value) => { void saveShadowAnalysis(index, value) }} footer={actions}
              items={text.sentences.map((sentence, index) => ({ key: index, title: sentence, label: `第 ${index + 1} 句`, playback: `回放第 ${index + 1} 句跟读`, referenceText: sentence, blob: shadowTakes[index]?.audio?.playback }))}>
              {score}
              <h2>{readingLabel(reading)} · {text.titleZh}</h2>
              <p className="note3">跟读 1 篇 · {text.sentences.length} 句</p>
              {saving}
            </ReadingSummary>
            : <ReadingSummary mode="reread" status={summaryAudioStatus} analyses={rereadAnalyses} onAnalysis={(rep, value) => { void saveRereadAnalysis(rep, value) }} footer={actions} listTitle="本次朗读录音"
              items={[1, 2, 3].flatMap((rep) => {
                const blob = rereadTakes[rep]?.audio?.playback
                return blob ? [{ key: rep, label: `第 ${rep} 遍`, playback: `回放第 ${rep} 遍朗读`, referenceText: text.sentences.join(' '), blob }] : []
              })}>
              {score}
              <h2>{readingLabel(reading)} · {text.titleZh}</h2>
              <ReadingTimes records={outcomes.filter((r): r is RereadRecord => r.kind === 'reread')} previous={previousRereads(initial.fluency, text.id, sessionId)} />
              {saving}
            </ReadingSummary>}
        </>
        return <>
          <PageHead title="变位速答小结" />
          <section className="summary3 page5-stack"><div className="page5-scroll" tabIndex={0} aria-label="流利度小结内容">
            {score}
            {saving}
          </div><p className="row3 next3 page5-footer">{actions}</p></section>
        </>
      })()}
    </div>
  )
}

function Conjugation({ history, sessionId, level, persist, onDone, focusMissed, verb, tense, unitTenses, unitVerbs }: {
  history: LearnRecords; sessionId: string; level: MainlineLevel; persist: (record: FluencyInput) => void; onDone: (completed: boolean) => void; focusMissed: boolean; verb?: string; tense?: Tense; unitTenses?: Tense[]; unitVerbs?: string[]
}) {
  const [random] = useState(() => seededRandom(crypto.getRandomValues(new Uint32Array(1))[0]))
  const [tenses] = useState(() => unitTenses?.length ? unitTenses : tense ? [tense] : availableTenses(history.attempts, BANK, level))
  const [verbs] = useState(() => unitVerbs?.length ? unitVerbs : verb ? [verb] : FLUENCY_VERBS)
  const past = useRef([...history.fluency])
  const [missed] = useState(() => focusMissed ? missedConjugations(history.fluency).filter((cell) => (!verb || cell.verb === verb) && (!tense || cell.tense === tense)) : [])
  const missedIndex = useRef(1)
  const [cell, setCell] = useState(() => missed[0] ?? pickCell(tenses, history.fluency, random, undefined, verbs))
  const [response, setResponse] = useState('')
  const [result, setResult] = useState<Grade>()
  const [answered, setAnswered] = useState(() => history.fluency.filter((r) => r.kind === 'conjugation' && r.sessionId === sessionId).length)
  // This round so far, for the rail: one mark an answer, with the time it took.
  const [marks, setMarks] = useState<ConjugationRecord[]>(() => history.fluency.filter((r): r is ConjugationRecord => r.kind === 'conjugation' && r.sessionId === sessionId))
  const [before] = useState(() => previousConjugation(history.fluency, sessionId))
  const input = useRef<HTMLInputElement>(null)
  const nextButton = useRef<HTMLButtonElement>(null)
  const shownAt = useRef(0)
  const submitted = useRef(false)
  const item = cellItem(cell)
  useLearningStep({ title: '变位速答', progress: `${answered} / 10 题`, ratio: Math.min(1, answered / 10), skill: '变位', combat: true })
  useEffect(() => { shownAt.current = performance.now(); input.current?.focus() }, [cell])
  useEffect(() => { if (result && !result.correct) nextButton.current?.focus() }, [result])

  const next = useCallback(() => {
    if (answered >= 10) { onDone(true); return }
    setCell(missed[missedIndex.current++] ?? pickCell(tenses, past.current, random, cell.verb, verbs))
    setResponse('')
    setResult(undefined)
    submitted.current = false
  }, [cell.verb, onDone, random, tenses, missed, verbs, answered])
  useEffect(() => {
    if (!result?.correct) return
    const timer = window.setTimeout(next, 300)
    return () => window.clearTimeout(timer)
  }, [result, next])

  const submit = () => {
    if (submitted.current || !response.trim()) return
    submitted.current = true
    const graded = grade(item, response)
    const record: ConjugationRecord = {
      ...cell, kind: 'conjugation', at: new Date().toISOString(), answer: response.trim(), correct: graded.correct,
      ms: Math.round(performance.now() - shownAt.current), sessionId,
    }
    past.current.push(record)
    setAnswered((n) => n + 1)
    setMarks((current) => [...current, record])
    setResult(graded)
    persist(record)
  }
  const insert = (character: string) => {
    const field = input.current
    if (!field) return
    const start = field.selectionStart ?? response.length
    const end = field.selectionEnd ?? response.length
    setResponse(`${response.slice(0, start)}${character}${response.slice(end)}`)
    field.focus()
    requestAnimationFrame(() => { field.setSelectionRange(start + character.length, start + character.length) })
  }

  const last = marks.at(-1), round = conjugationStats(marks)
  return <>
    <PageHead title="变位速答" hideTitle />
    <QuickLookup wide />
    <div className="v8-drill-split">
    <Panel tone="oat" className="card3 session5-card" aria-label="变位速答">
      <ScrollArea className="session5-scroll" label="变位速答内容">
      <p className="v8-kicker"><span className="v8-tag" data-tone="slate">变位速答</span>{before && <span>上次平均每题 {secondsLabel(before.seconds)} 秒</span>}</p>
      <form id="fluency-form" className="form3" onSubmit={(event) => { event.preventDefault(); submit() }}>
        <p className="what fluency3-question"><span lang="fr">{subjectOf(cell)} · {cell.verb}</span> · {TENSE_LABELS[cell.tense]}</p>
        <label className="ask" htmlFor="fluency-answer">{cell.tense === 'impératif présent' ? '写出命令式（不写主语）' : '写出主语＋变位'}</label>
        <input id="fluency-answer" ref={input} lang="fr" value={response} disabled={Boolean(result)} maxLength={300}
          autoComplete="off" spellCheck={false} onChange={(event) => setResponse(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && (event.repeat || event.nativeEvent.isComposing)) event.preventDefault() }} />
        {!result && <div className="accents3" role="group" aria-label="插入法语字母">
          {ACCENTS.map((character) => <button key={character} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => insert(character)}>{character}</button>)}
        </div>}
      </form>
      <div aria-live="polite" aria-atomic="true">
        {result ? <div className={`feedback3 ${result.correct ? 'is-right' : 'is-wrong'}`}><p className="verdict">{result.correct ? '对了' : result.nearMiss === 'accents' ? '字母对了，重音符号或撇号不对' : '不对'}</p>{!result.correct && <p className="key" lang="fr">{item.answer}</p>}</div> : null}
      </div>
      </ScrollArea>
      <footer className="session5-footer">
        <button type="button" className="btn3 quiet" onClick={() => onDone(answered >= 10)}>结束</button>
        {!result && <button type="submit" form="fluency-form" className="btn3 primary" disabled={!response.trim()}>检查</button>}
        {result && !result.correct && <button ref={nextButton} type="button" className="btn3 primary" onClick={next} onKeyDown={(event) => { if (event.key === 'Enter' && event.repeat) event.preventDefault() }}>{answered >= 10 ? '看小结' : '继续'}</button>}
      </footer>
    </Panel>
    <aside className="v8-rail" aria-label="本轮">
      <section className="v8-zone">
        <p className="v8-zone-title">反应计时<span>{answered} / 10 题</span></p>
        <p className="v8-clock">{last ? secondsLabel(last.ms / 1000) : '0.0'}<small> 秒</small></p>
        <ol className="v8-dots" aria-label={`已答 ${answered} 题，共 10 题`}>
          {Array.from({ length: 10 }, (_, at) => <li key={at} data-state={marks[at] ? marks[at].correct ? 'right' : 'wrong' : at === marks.length && !result ? 'now' : 'todo'} />)}
        </ol>
        {marks.length > 0 && <p className="v8-rail-note">本轮平均每题 {secondsLabel(round.seconds)} 秒 · 答对 {round.right} / {round.total}</p>}
      </section>
      {marks.length > 0 && <section className="v8-zone" data-fill>
        <p className="v8-zone-title">本轮动词</p>
        <ul className="v8-tags">{[...new Map(marks.map((mark) => [mark.verb, mark])).values()].map((mark) => <li key={mark.verb}><span className="v8-tag" lang="fr" data-tone={marks.some((other) => other.verb === mark.verb && !other.correct) ? 'rose' : undefined}>{mark.verb}</span></li>)}</ul>
      </section>}
    </aside>
    </div>
  </>
}

/** Each player owns its request, audio and object URL, including when changing sentence. */
function SpeechButton({ text, speed = 1, label, afterPlay, autoPlay = false, speak = frenchSpeech, onPlaying }: {
  text: string; speed?: number; label: string; afterPlay?: () => void; autoPlay?: boolean
  speak?: typeof frenchSpeech; onPlaying?: () => void
}) {
  const { player: sharedPlayer } = usePlayer()
  const [busy, setBusy] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState<string>()
  const audio = useRef<SpeechAudio | null>(null)
  const request = useRef<AbortController | null>(null)
  const url = useRef<string | null>(null)
  const autoStarted = useRef(false)
  const stop = useCallback(() => {
    request.current?.abort()
    if (audio.current) {
      audio.current.onended = null
      audio.current.onerror = null
      audio.current.pause()
    }
    if (url.current) URL.revokeObjectURL(url.current)
    url.current = null
    audio.current = null
  }, [])
  useEffect(() => stop, [stop])
  const play = useCallback(async () => {
    autoStarted.current = true
    stop()
    const controller = new AbortController()
    request.current = controller
    setError(undefined)
    setBusy(true)
    afterPlay?.()
    try {
      const blob = await speak(text, speed, controller.signal)
      if (controller.signal.aborted) return
      url.current = URL.createObjectURL(blob)
      const player = createSpeechAudio(sharedPlayer, url.current, '跟读朗读')
      audio.current = player
      player.onended = () => { setPlaying(false); stop() }
      player.onerror = () => { setError('音频无法播放，请重试。'); setPlaying(false); setBusy(false); stop() }
      await player.play()
      if (!controller.signal.aborted) { setPlaying(true); onPlaying?.() }
    } catch (reason) {
      if (!controller.signal.aborted) { setError(message(reason)); setBusy(false); stop() }
    } finally { if (request.current === controller && !controller.signal.aborted) setBusy(false) }
  }, [afterPlay, speed, stop, text, speak, onPlaying, sharedPlayer])
  useEffect(() => {
    if (!autoPlay || autoStarted.current) return
    // Deferring one turn prevents React StrictMode's setup/cleanup probe from
    // issuing a second request. A new sentence remounts this player.
    const timer = window.setTimeout(() => { if (!autoStarted.current) void play() }, 0)
    return () => window.clearTimeout(timer)
  }, [autoPlay, play])
  return <>
    <button type="button" className="btn3" disabled={busy} onClick={() => {
      if (playing) { stop(); setPlaying(false) } else void play()
    }}>{busy ? '正在准备朗读…' : playing ? '停止播放' : label}</button>
    {error && <p className="error3" role="alert">朗读失败：{error} 可以继续练习。</p>}
  </>
}

/** Recording while shadowing: record, stop, record again and play back. The analysis comes on the summary page. */
function ShadowRecorder({ index, take, onTake }: { index: number; take?: TimedTake; onTake: (take: TimedTake) => void }) {
  const timer = useTimedRecording(60, onTake, 30_000)
  return <div className="fluency3-recording">
    <div className="row3">
      {timer.running ? <button type="button" className="btn3" onClick={() => void timer.stop()}>停止录音</button>
        : <button type="button" className="btn3" disabled={timer.busy} onClick={() => void timer.start(true)}>{timer.busy ? '正在打开麦克风…' : take ? '重录本句' : '录音跟读'}</button>}
      {timer.running && <span className="note3" role="status">录音中 · {clockLabel(Math.floor(timer.seconds))}</span>}
      {!timer.running && !take && <span className="note3">录音可选，只在本次练习中保留。</span>}
    </div>
    {timer.error && <p className="error3" role="alert">{timer.error}</p>}
    {take?.audio && !timer.running && <AudioPlayback blob={take.audio.playback} label={`回放第 ${index + 1} 句跟读`} />}
  </div>
}

function Shadow({ text, sessionId, takes, onTake, persist, onDone }: {
  text: FluencyText; sessionId: string; takes: Partial<Record<number, TimedTake>>; onTake: (index: number, take: TimedTake) => void
  persist: (record: FluencyInput) => void; onDone: () => void
}) {
  const [index, setIndex] = useState(0)
  const [hidden, setHidden] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [speech] = useState(createNextSpeech)
  useEffect(() => speech.clear, [speech])
  const prepareNext = useCallback(() => speech.prefetch(text.sentences[index + 1], speed), [speech, text, index, speed])
  const started = useRef(0)
  const finished = useRef(false)
  const nextButton = useRef<HTMLButtonElement>(null)
  const focusNext = useCallback(() => nextButton.current?.focus(), [])
  useEffect(() => { started.current = performance.now(); nextButton.current?.focus() }, [])
  useLearningStep({ title: '跟读', progress: `${index + 1} / ${text.sentences.length} 句`, ratio: index / text.sentences.length, skill: '跟读' })
  const next = () => {
    if (finished.current) return
    if (index + 1 < text.sentences.length) { setIndex(index + 1); return }
    finished.current = true
    persist({ kind: 'shadow', textId: text.id, sentences: text.sentences.length, seconds: elapsed(started.current), sessionId })
    onDone()
  }
  return <>
    <PageHead title="跟读" hideTitle />
    <Workspace fitAside label="跟读原句" asideLabel="跟读提示" aside={null} footer={<>
    <div className="row3">
      <SpeechButton key={index} text={text.sentences[index]} speed={speed} label="重听" autoPlay afterPlay={focusNext} speak={speech.load} onPlaying={prepareNext} />
      <label className="row3">速度
        <select aria-label="朗读速度" value={speed} onChange={(event) => { speech.clear(); setSpeed(Number(event.target.value)) }}>
          <option value={0.85}>0.85 倍</option><option value={1}>1 倍</option>
        </select>
      </label>
      <button type="button" className="btn3" aria-pressed={hidden} onClick={() => { setHidden(!hidden); nextButton.current?.focus() }}>{hidden ? '显示文字' : '盖住文字'}</button>
    </div>
    <p className="row3 next3">
      <button ref={nextButton} type="button" className="btn3 primary" onClick={next}
        onKeyDown={(event) => { if (event.key === 'Enter' && event.repeat) event.preventDefault() }}>{index + 1 < text.sentences.length ? '下一句' : '完成跟读'}</button>
    </p>
    </>}>    <p className="v8-kicker"><span className="v8-tag" data-tone="mauve">跟读</span><span>{text.level} · {text.titleZh} · {index + 1} / {text.sentences.length}</span></p>
    <div className="fluency3-sentence">
      <p className="prompt3" lang="fr" style={{ visibility: hidden ? 'hidden' : undefined }} aria-hidden={hidden}>{text.sentences[index]}</p>
      {hidden && <p className="note3 fluency3-covered">文字已盖住</p>}
    </div>
    <ShadowRecorder key={index} index={index} take={takes[index]} onTake={(take) => onTake(index, take)} />
</Workspace>
  </>
}

function ReadingTimes({ records, previous }: { records: RereadRecord[]; previous: RereadRecord[] }) {
  return <ul className="days3 fluency3-times">
    {records.map((record, index) => {
      const last = previous.find((r) => r.rep === record.rep)
      const difference = (seconds: number) => `${Math.abs(record.seconds - seconds).toFixed(1)} 秒${record.seconds < seconds ? '更快' : record.seconds > seconds ? '更慢' : '，用时相同'}`
      return <li key={record.rep}>
        <span>第 {record.rep} 遍：{secondsLabel(record.seconds)} 秒 · 每分钟 {Math.round(wordsPerMinute(record.words, record.seconds))} 词</span>
        {index > 0 && <small className="note3">与第 1 遍相比：{difference(records[0].seconds)}{index > 1 && `；与上一遍相比：${difference(records[index - 1].seconds)}`}</small>}
        {last && <small className="note3">上次读这篇第 {record.rep} 遍 {secondsLabel(last.seconds)} 秒；这次 {difference(last.seconds)}</small>}
      </li>
    })}
  </ul>
}

function Reread({ text, sessionId, history, takes, onTake, persist, onDone }: {
  text: FluencyText; sessionId: string; history: FluencyRecord[]
  takes: Partial<Record<number, TimedTake>>; onTake: (rep: number, take: TimedTake) => void
  persist: (record: FluencyInput) => void; onDone: () => void
}) {
  const [running, setRunning] = useState(false)
  const [record, setRecord] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [reads, setReads] = useState<RereadRecord[]>([])
  const start = useRef<number | null>(null)
  const readsCount = useRef(0)
  const action = useRef<HTMLButtonElement>(null)
  const finish = useRef<HTMLButtonElement>(null)
  const fullText = text.sentences.join(' ')
  const words = wordCount(fullText)
  const handleRecorded = useCallback((take: TimedTake) => {
    if (readsCount.current >= 3) return
    const rep = readsCount.current + 1
    readsCount.current = rep
    const entry: RereadRecord = { kind: 'reread', at: new Date().toISOString(), textId: text.id, rep, seconds: Math.max(0.001, take.seconds), words, sessionId }
    setReads((current) => [...current, entry])
    onTake(rep, take)
    persist(entry)
  }, [onTake, persist, sessionId, text.id, words])
  const recorder = useTimedRecording(300, handleRecorded, 30_000)
  const isRunning = running || recorder.running
  const hasTakes = Object.values(takes).some((take) => Boolean(take?.audio))
  useEffect(() => { action.current?.focus() }, [])
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setSeconds(elapsed(start.current!)), 100)
    return () => window.clearInterval(timer)
  }, [running])
  useEffect(() => { if (reads.length === 3) finish.current?.focus() }, [reads.length])
  useLearningStep({ title: '重复朗读', progress: `第 ${Math.min(3, reads.length + 1)} / 3 遍`, ratio: reads.length / 3, skill: '朗读' })
  const toggle = () => {
    if (record) {
      if (recorder.running) void recorder.stop()
      else if (readsCount.current < 3) void recorder.start(true)
      return
    }
    if (start.current === null) {
      if (readsCount.current >= 3) return
      start.current = performance.now()
      setSeconds(0)
      setRunning(true)
    } else {
      const rep = readsCount.current + 1
      readsCount.current = rep
      const entry: RereadRecord = { kind: 'reread', at: new Date().toISOString(), textId: text.id, rep, seconds: elapsed(start.current), words, sessionId }
      start.current = null
      setRunning(false)
      setReads((current) => [...current, entry])
      persist(entry)
    }
  }
  return <>
    <PageHead title="重复朗读" hideTitle />
    <Workspace fitAside label="朗读原文" asideLabel="朗读记录" aside={<><h2>本轮三遍<span className="v8-tag">{reads.length} / 3</span></h2><div aria-live="polite"><ReadingTimes records={reads} previous={previousRereads(history, text.id, sessionId)} /></div></>} footer={<>
    <div className="row3">
      {!isRunning && <SpeechButton text={fullText} label="听示范" />}
      {reads.length < 3 && <label className="row3"><input type="checkbox" checked={record} disabled={isRunning || recorder.busy} onChange={(event) => setRecord(event.target.checked)} /> 录音，方便回放和分析</label>}
      {reads.length < 3 && <button ref={action} type="button" className="btn3 primary" disabled={recorder.busy} onClick={toggle}
        onKeyDown={(event) => { if (event.key === 'Enter' && event.repeat) event.preventDefault() }}>{isRunning ? '读完了' : recorder.busy ? '正在打开麦克风…' : '开始计时'}</button>}
      {isRunning && <span className="fluency3-timer" role="timer" aria-label="本遍用时">{secondsLabel(recorder.running ? recorder.seconds : seconds)} 秒</span>}
    </div>
    {reads.length > 0 && !isRunning && <p className="next3"><button ref={finish} type="button" className={`btn3${reads.length === 3 ? ' primary' : ''}`} onClick={onDone}>完成朗读，看小结</button></p>}
    </>}>    <p className="v8-kicker"><span className="v8-tag" data-tone="mauve">重复朗读</span><span>{text.level} · {text.titleZh} · {words} 词</span></p>
    <article className="fluency3-text" lang="fr">
      <h2>{text.titleFr}</h2>
      <p>{fullText}</p>
    </article>
    {recorder.error && <p className="error3" role="alert">{recorder.error}</p>}
    {hasTakes && !isRunning && <div className="fluency3-recording">
      <h3>本次朗读录音</h3>
      {[1, 2, 3].map((rep) => {
        const take = takes[rep]
        if (!take?.audio) return null
        return <div key={rep}>
          <p className="note3">第 {rep} 遍</p>
          <AudioPlayback blob={take.audio.playback} label={`回放第 ${rep} 遍朗读`} />
        </div>
      })}
    </div>}
</Workspace>
  </>
}

interface ReviewItem { key: number; label: string; playback: string; referenceText: string; blob?: Blob; title?: string }
type ReviewState = { pending: true } | { error: string; code?: string }

/** What a finished analysis comes to, in a few words at the end of its row. */
function analysisBrief(analysis: AudioAnalysis): { text: string; fine?: true } {
  const diffs = analysis.referenceDiffs?.length ?? 0
  if (analysis.pronunciation.length) return { text: `${analysis.pronunciation.length} 处发音问题${diffs ? ` · ${diffs} 处与原文不同` : ''}` }
  if (diffs) return { text: `${diffs} 处与原文不同` }
  return { text: '没有明显问题', fine: true }
}

/** The reading summary (跟读, 重复朗读): the recordings in a list on the left, each a small play button, its
    text and what its analysis came to; the chosen one's analysis in the panel beside it. 分析全部录音 sends
    them to Google Gemini in turn, only when clicked. A failed one keeps its reason and can be tried again
    alone; the others go on. */
function ReadingSummary({ mode, items, analyses, onAnalysis, status, children, footer, listTitle }: {
  mode: AudioAnalysisMode; items: ReviewItem[]; analyses: Partial<Record<number, AudioAnalysis>>
  onAnalysis: (key: number, analysis: AudioAnalysis) => void; status: AudioAnalysisStatusState
  children: ReactNode; footer: ReactNode; listTitle?: string
}) {
  const [states, setStates] = useState<Partial<Record<number, ReviewState>>>({})
  const [progress, setProgress] = useState<{ at: number; of: number }>()
  const [picked, setPicked] = useState<number>()
  const chosen = useRef(false)
  const requests = useRef(new Set<AbortController>())
  useEffect(() => { const open = requests.current; return () => { for (const controller of open) controller.abort(); open.clear() } }, [])
  const recorded = items.filter((item): item is ReviewItem & { blob: Blob } => Boolean(item.blob))
  const unconfigured = status.state === 'ready' && !status.data.configured
  const checking = status.state === 'loading'
  const left = recorded.filter((item) => !analyses[item.key])

  const analyze = async (item: ReviewItem & { blob: Blob }) => {
    const controller = new AbortController()
    requests.current.add(controller)
    setStates((current) => ({ ...current, [item.key]: { pending: true } }))
    try {
      const value = await audioAnalysisApi.analyze({ blob: item.blob, mode, referenceText: item.referenceText }, controller.signal)
      if (controller.signal.aborted) return
      onAnalysis(item.key, value)
      setStates((current) => { const next = { ...current }; delete next[item.key]; return next })
    } catch (reason) {
      if (controller.signal.aborted) return
      setStates((current) => ({ ...current, [item.key]: { error: reason instanceof Error ? reason.message : '录音分析失败，请重试。', code: reason instanceof ApiError ? reason.code : undefined } }))
      // A failure is shown where its reason and its retry are, unless the learner is already looking at another one.
      if (!chosen.current) setPicked(item.key)
    } finally { requests.current.delete(controller) }
  }
  const analyzeAll = async () => {
    if (progress || unconfigured) return
    const queue = left.filter((item) => !(states[item.key] && 'pending' in states[item.key]!))
    for (const [at, item] of queue.entries()) {
      setProgress({ at: at + 1, of: queue.length })
      await analyze(item)
    }
    setProgress(undefined)
  }

  const current = recorded.find((item) => item.key === picked) ?? recorded[0]
  const state = current ? states[current.key] : undefined, analysis = current ? analyses[current.key] : undefined
  // Before anything has been sent there is nothing to show for a recording: the panel is the button and its one line.
  const started = recorded.some((item) => analyses[item.key] || states[item.key])
  const detail = recorded.length > 0 && current ? <div className="fluency8-detail">
    <h2>录音分析<span className="v8-tag">{recorded.length - left.length} / {recorded.length}</span></h2>
    {unconfigured ? <div className="fluency8-run">
      <SettingsLink className="btn3">到设置填写 Gemini 密钥</SettingsLink>
      <p className="note3">填了 Gemini 密钥才能分析；点「分析全部录音」后，录音会发给 Google。</p>
    </div> : progress ? <div className="fluency8-run" role="status">
      <p className="fluency8-progress">正在分析 {progress.at} / {progress.of}</p>
      <div className="v8-limit" aria-hidden="true"><span style={{ width: `${Math.round((progress.at - 1) / progress.of * 100)}%` }} /></div>
    </div> : left.length > 0 && <div className="fluency8-run">
      <button type="button" className="btn3 primary" disabled={checking} onClick={() => void analyzeAll()}>分析全部录音</button>
      <p className="note3">{checking ? '正在检查 Gemini 密钥状态…' : '点后录音会发给 Google。'}</p>
    </div>}
    {started && <section className="fluency8-picked" aria-label={`${current.label}的分析`}>
      <p className="fluency8-picked-label">{current.label}</p>
      {current.title && <p className="fr" lang="fr">{current.title}</p>}
      {state && 'pending' in state && <p className="note3" role="status">正在发给 Google Gemini 分析…</p>}
      {state && 'error' in state && <div className="error3" role="alert">
        <p>{state.error}</p>
        <p className="row3">
          <button type="button" className="btn3" disabled={unconfigured} aria-label={`重试分析（${current.label}）`} onClick={() => void analyze(current)}>重试分析</button>
          {(state.code === 'missing_key' || state.code === 'invalid_key') && <SettingsLink className="btn3">到设置检查 Gemini 密钥</SettingsLink>}
        </p>
      </div>}
      {analysis && !state && <AudioAnalysisResult analysis={analysis} />}
      {!analysis && !state && <p className="note3">这一段还没有分析。</p>}
    </section>}
  </div> : null

  return <Workspace fitAside label="流利度小结" asideLabel="录音分析" aside={detail} footer={footer}>
    {children}
    {items.length > 0 && <>
      {listTitle && <h3>{listTitle}</h3>}
      <ol className="fluency3-review">
        {items.map((item) => {
          const row = states[item.key], done = analyses[item.key], brief = done && !row ? analysisBrief(done) : undefined
          // Three passes of one text are compared by their pace, so a pass's row carries it.
          const pace = brief && mode === 'reread' && typeof done?.wordsPerMinute === 'number' ? `${Math.round(done.wordsPerMinute)} 词/分钟 · ` : ''
          return <li key={item.key} data-selected={started && item.blob && item.key === current?.key || undefined} data-recorded={item.blob ? '' : undefined}>
            {item.blob ? <RecordingPlayButton blob={item.blob} label={item.playback} /> : <span className="rec8-none" aria-hidden="true" />}
            {item.blob
              ? <button type="button" className="fluency8-pick" aria-pressed={started && item.key === current?.key} aria-label={item.title ? undefined : `看${item.label}的分析`} onClick={() => { chosen.current = true; setPicked(item.key) }}>
                {item.title ? <span className="fr" lang="fr">{item.title}</span> : <span>{item.label}</span>}
              </button>
              : <p className="fluency8-pick">{item.title ? <span className="fr" lang="fr">{item.title}</span> : <span>{item.label}</span>}</p>}
            <span className="fluency8-state" data-tone={row && 'error' in row ? 'rose' : brief?.fine ? 'sage' : undefined}>
              {!item.blob ? '未录音' : row && 'pending' in row ? '分析中…' : row && 'error' in row ? '分析失败' : brief && `${pace}${brief.text}`}
            </span>
          </li>
        })}
      </ol>
    </>}
  </Workspace>
}
