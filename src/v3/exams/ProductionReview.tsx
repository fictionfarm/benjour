import { useEffect, useRef, useState, type ReactNode } from 'react'
import { examsApi } from '../api'
import { generationServiceName, useGenerationService } from '../learn/generationService'
import { CodexRetired } from '../ai/CodexRetired'
import { OralResult } from '../live/OralResult'
import { LiveTranscript, type LiveTranscriptHandle } from '../live/LiveTranscript'
import type { LiveTurn } from './liveSession'
import { ExamLeft, ExamRight } from './ExamStage'
import { useStageTab } from './stageTab'
import type { CriterionConfirmation, EstimateExercise, ExamResult, ExamSection, OralFeedback, OralScore, OralTranscript, WritingEstimate } from './types'

const message = (e: unknown) => e instanceof Error ? e.message : '操作失败，可以重试，或直接自评。'
type Submitted = Extract<ExamResult, { submitted: true }>
/** The saved transcript of a live oral (« Examinateur : … » / « Candidat : … », one line a turn) as turns. */
function dialogueTurns(text: string): LiveTurn[] {
  return text.split('\n').flatMap((line): LiveTurn[] => {
    const match = /^(Examinateur|Candidat) :\s*(.*)$/u.exec(line)
    return match?.[2] ? [{ role: match[1] === 'Examinateur' ? 'examiner' : 'candidate', text: match[2] }] : []
  })
}
type Grade = (itemId: string, points: number, confirmation?: CriterionConfirmation) => Promise<void>
/** The rubric's paper by its title; an internal id is never shown. */
export function RubricSource({ section }: { section: ExamSection }) {
  if (!section.rubricSource) return null
  return <p className="note3 exam9-source">{section.rubricSourceTitle ? `评分表来自《${section.rubricSourceTitle}》` : '评分表来自另一套样题'}</p>
}
/**
 * A handed-in writing or speaking section, in the two columns of 口语答辩 (ExamStage): on the left what the learner
 * wrote or said, with the paper and its rubric one switch away (`paper`); on the right the marks. Each exercise is
 * marked against the rubric by the learner, starting from the AI's estimate or the live examiner's mark when there is one.
 */
export function ProductionReview({ result, section, onGrade, onReviewSaved, paper, head, extra, actions }: {
  result: Submitted; section: ExamSection; onGrade: Grade; onReviewSaved?: () => Promise<void>
  /** The paper's pages for the left column's 考生册 and 评分表. */
  paper?: (tab: 'candidate' | 'rubric') => ReactNode
  /** Above the marks (a mock exam's line about this section). */
  head?: ReactNode
  /** Under the marks (the recordings). */
  extra?: ReactNode
  /** Fixed under the right column. */
  actions?: ReactNode
}) {
  const oral = result.started.section === 'po'
  const [estimate, setEstimate] = useState<WritingEstimate | null>(result.estimate ?? null)
  const [transcript, setTranscript] = useState<OralTranscript | null>(result.transcription ?? null)
  const [text, setText] = useState(result.transcription?.text ?? '')
  const [feedback, setFeedback] = useState<OralFeedback | null>(result.oralFeedback ?? null)
  // The first request is DeepSeek flash; a redo uses the service chosen in 设置 › AI 服务, which the server reads.
  const service = useGenerationService(), serviceName = generationServiceName(service)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [status, setStatus] = useState('')
  const lock = useRef(false), field = useRef<HTMLTextAreaElement>(null)
  const activity = result.started.activityId
  // An oral held with the live examiner: once it is handed in, one request gives its whole result (the mark against the
  // rubric, the structure, pronunciation and fluency), asked for by itself (the learner agreed when they chose the Google
  // examiner and began the conversation). A failure says why and waits for 重试; nothing else is tried in its place.
  const liveOral = oral && result.transcription?.source === 'live'
  const [score, setScore] = useState<OralScore | null>(result.oralScore ?? null)
  const [reviewing, setReviewing] = useState(false), [scoreError, setScoreError] = useState('')
  const reviewLock = useRef(false), log = useRef<LiveTranscriptHandle>(null)
  const review = async (redo: boolean) => {
    if (reviewLock.current) return
    reviewLock.current = true; setScoreError(''); setReviewing(true)
    try { setScore(await examsApi.oralScore(activity, redo)); await onReviewSaved?.() }
    catch (e) { setScoreError(e instanceof Error ? e.message : '考官评分失败，请重试。') }
    finally { reviewLock.current = false; setReviewing(false) }
  }
  const reviewRef = useRef(review), asked = useRef(false)
  useEffect(() => { reviewRef.current = review })
  useEffect(() => {
    // A mark from before 2026-12-14 has no structure: the server gives the new result in its place.
    if (!liveOral || asked.current || result.oralScore?.structure) return
    asked.current = true
    void reviewRef.current(false)
  }, [liveOral, result.oralScore])
  const turns = liveOral ? dialogueTurns(result.transcription?.text ?? '') : []
  // What was heard: the result's own, or for an older record the separate analysis it was given then.
  const speech = score?.speech ?? result.audioAnalysis?.analysis ?? null
  const missing = [!section.hasPromptText && '题目文字', !section.hasRubricText && '评分表文字'].filter(Boolean).join('和')
  const action = async (fn: () => Promise<void>, working = '正在处理…') => {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(''); setStatus(working)
    try { await fn() } catch (e) { setError(message(e)); setStatus('') } finally { lock.current = false; setBusy(false) }
  }
  const saveTranscript = async () => {
    if (!text.trim()) { field.current?.focus(); throw new Error('请先转写或输入发言内容。') }
    if (text === transcript?.text) return
    const saved = await examsApi.oralTranscript(activity, text); setTranscript(saved)
  }
  const requestAI = (redo: boolean) => action(async () => {
    if (oral) { await saveTranscript(); setFeedback(await examsApi.oralFeedback(activity, redo)) }
    else setEstimate(await examsApi.writingEstimate(activity, redo))
    await onReviewSaved?.()
    setStatus(oral ? '建议不含分数' : '逐项确认后计入成绩')
  }, `${redo ? serviceName : 'DeepSeek'} 正在${oral ? '给建议' : '估分'}…`)
  const grade: Grade = (id, points, confirmation) => action(async () => { await onGrade(id, points, confirmation); setStatus('已保存') })
  const stage = useStageTab('own')
  const awarded = result.items.reduce((sum, item) => sum + (item.awarded ?? 0), 0)
  const done = Boolean(status && !busy && !error)
  const own = liveOral ? { label: '对话', node: <LiveTranscript ref={log} turns={turns} empty="这次对话没有转写出文字。" /> }
    : oral ? { label: '转写稿', node: <div className="exam9-scroll exam9-transcript">
      <label>转写稿<textarea ref={field} lang="fr" rows={10} maxLength={60000} value={text} disabled={busy} placeholder="没有录音也可以直接输入发言内容" onChange={(e) => setText(e.target.value)} /></label>
      <p className="row3">
        {!!result.recordings?.length && <button className="btn3" data-motion-busy={busy} data-motion-done={done} disabled={busy} onClick={() => void action(async () => { const saved = await examsApi.oralTranscribe(activity); setTranscript(saved); setText(saved.text); await onReviewSaved?.(); setStatus('已转写') }, '正在本机转写…')}>{transcript ? '重新转写' : '转写录音'}</button>}
        <button className="btn3" data-motion-busy={busy} data-motion-done={done} disabled={busy || text === (transcript?.text ?? '')} onClick={() => void action(async () => { await saveTranscript(); await onReviewSaved?.(); setStatus('转写稿已保存') })}>保存转写稿</button>
        <span className="live9-meta">{transcript ? `${transcript.model ? `本机转写 · ${transcript.model}${transcript.edited ? ' · 已手动修改' : ''}` : '手动输入'}${transcript.text !== text ? ' · 未保存' : ''}` : result.recordings?.length ? '转写在本机完成' : ''}</span>
      </p>
    </div> }
    : { label: '你的作文', node: <div className="exam9-scroll exam9-essay">{result.items.map((item) => <section key={item.itemId} aria-label={`练习 ${item.exercise} 作答`}>
      {result.items.length > 1 && <h3>练习 {item.exercise}</h3>}
      {item.response ? <p lang="fr">{item.response}</p> : <p className="live9-meta">未作答</p>}
    </section>)}</div> }
  return <div className="live9 exam9 exam6-production-review">
    <ExamLeft id={`review-${activity}`} label={oral ? '发言与材料' : '作文与材料'} own={own} tab={stage.tab} onTab={(tab) => stage.show(tab)} paper={paper} />
    <ExamRight label={oral ? '口语评分' : '写作评分'} actions={(actions || (liveOral && score && !reviewing)) ? <>
      {liveOral && score && !reviewing && !scoreError && <button type="button" className="btn3 quiet" disabled={busy} onClick={() => void review(true)}>请考官重新评分</button>}
      <span className="live9-spacer" />{actions}</> : undefined}>
      {head}
      {!(liveOral && score) && typeof result.total === 'number' && <p className="live9-total exam9-total"><strong>{awarded}</strong><span> / {result.total}</span>{!result.complete && <span className="v8-tag" data-tone="oat">待自评</span>}</p>}
      {extra}
      {liveOral && <section aria-label="考官评分" className="live9-review">
        {reviewing && <div className="live9-waiting" role="status"><p>考官正在听录音并评分…</p><span className="live9-bar" aria-hidden="true"><span /></span></div>}
        {scoreError && !reviewing && <><p className="error3" role="alert">{scoreError}</p><p className="row3"><button type="button" className="btn3" disabled={busy} onClick={() => void review(Boolean(score))}>重试</button></p></>}
        {score && !reviewing && <OralResult total={{ points: score.exercises.reduce((sum, e) => sum + e.criteria.reduce((n, c) => n + c.points, 0), 0), maxPoints: score.exercises.reduce((sum, e) => sum + e.maxPoints, 0) }}
          summary={score.summaryZh ?? (score.exercises.length === 1 ? score.exercises[0].adviceZh : undefined)}
          groups={score.exercises.map((exercise) => ({ title: score.exercises.length > 1 ? `练习 ${exercise.exercise}` : undefined, criteria: exercise.criteria, adviceZh: exercise.adviceZh }))}
          structure={score.structure} speech={speech} onQuote={(quote) => { if (stage.tab === 'own' || !paper) log.current?.show(quote); else { stage.show('own'); window.setTimeout(() => { log.current?.show(quote) }, 0) } }} />}
      </section>}
      {liveOral ? null : missing ? <p className="live9-meta">缺少{missing}，不能{oral ? '给结构建议' : 'AI 估分'}，请对照评分表自评。</p> : <div className="exam9-ask">
        <div className="row3"><button className={`btn3${(oral ? feedback : estimate) ? '' : ' primary'}`} data-motion-busy={busy} data-motion-done={done} disabled={busy} onClick={() => void requestAI(false)}>{oral ? '获取结构建议' : 'AI 估分'}</button>
          {service !== 'codex' && <button className="btn3 quiet" data-motion-busy={busy} data-motion-done={done} disabled={busy} onClick={() => void requestAI(true)}>请 {serviceName} {(oral ? feedback : estimate) ? (oral ? '再给建议' : '再估一次') : (oral ? '给建议' : '估分')}</button>}</div>
        <p className="live9-meta">发送题目、评分表和{oral ? '转写稿' : '你的作文'} · 首次用 DeepSeek</p>
        {service === 'codex' && <CodexRetired then={`可以再${oral ? '给建议' : '估一次'}`} />}
      </div>}
      {status && <p className="live9-meta" role="status">{status}</p>}
      {error && <p className="error3" role="alert">{error}</p>}
      {oral && !liveOral && feedback && <section aria-label="口语结构建议" className="live9-result exam9-advice">
        <section className="live9-section"><h3>AI 结构建议 · 仅供参考</h3><p className="live9-meta">{generationServiceName(feedback.provider)} · {feedback.model}</p>
          {feedback.transcriptText !== text && <p className="live9-meta">转写稿已改，这是修改前的建议。</p>}
          <dl className="live9-structure">
            <div><dt>已说到</dt><dd><ul>{feedback.feedback.coverage.coveredZh.map((s, i) => <li key={i}>{s}</li>)}</ul></dd></div>
            <div><dt>还没说到</dt><dd><ul>{feedback.feedback.coverage.missingZh.map((s, i) => <li key={i}>{s}</li>)}</ul></dd></div>
            <div><dt>结构</dt><dd>{feedback.feedback.structureZh}</dd></div>
          </dl>
          <ol className="exam9-improve">{feedback.feedback.improvements.map((s, i) => <li key={i}>{s.adviceZh}<p lang="fr">{s.exampleFr}</p></li>)}</ol>
        </section>
      </section>}
      {result.items.map((item) => {
        const ai = estimate?.exercises.find((e) => e.itemId === item.itemId)
        const marked = score?.exercises.find((e) => e.itemId === item.itemId)
        const manual = <label className="exam9-manual">{ai || marked ? '或直接给总分' : '自评分'}<select disabled={busy} aria-label={`练习 ${item.exercise} 手动自评分`} value={item.awarded ?? ''} onChange={(e) => { if (e.target.value !== '') void grade(item.itemId, Number(e.target.value)) }}><option value="">待自评</option>{Array.from({ length: (item.points ?? 0) * 2 + 1 }, (_, i) => i / 2).map((n) => <option key={n} value={n}>{n} / {item.points}</option>)}</select></label>
        return <section key={item.itemId} className="exam9-item" aria-label={`练习 ${item.exercise} 自评`}>
          <h3>{item.exercise === '整项' ? (oral ? '口语' : '写作') : `练习 ${item.exercise}`} · {item.points} 分{item.awarded !== null && <>{' · '}<span className="exam9-awarded">{item.gradedBy === 'examiner' ? `考官评分 ${item.awarded} 分` : oral && item.gradedBy === 'self' && score ? `你改为 ${item.awarded} 分` : `已确认 ${item.awarded} 分`}</span></>}</h3>
          {!oral && ai && estimate && <CriterionEditor key={`${estimate.estimateId}:${item.itemId}`} exercise={ai} heading="AI 估分 · 仅供参考" by="AI" source={`${generationServiceName(estimate.provider)} · ${estimate.model}${estimate.cached ? ' · 本机缓存' : ''}`} disabled={busy} onConfirm={(scores) => grade(item.itemId, scores.reduce((a, b) => a + b, 0), { estimateId: estimate.estimateId, criterionPoints: scores })} />}
          {oral && marked && score ? <details className="exam9-regrade"><summary>改分</summary>
            <CriterionEditor key={`${score.scoreId}:${item.itemId}`} exercise={marked} by="考官" source="确认后以你的分数为准，考官的评分仍保留。" disabled={busy} onConfirm={(scores) => grade(item.itemId, scores.reduce((a, b) => a + b, 0), { estimateId: score.scoreId, criterionPoints: scores })} />
            {manual}
          </details> : manual}
          {item.criteria && <p className="live9-meta">已确认：{item.criteria.map((c) => `${c.nameZh} ${c.points}/${c.maxPoints}`).join('；')}</p>}
        </section>
      })}
      {liveOral && score && !reviewing && <p className="live9-note">{score.rubric.kind === 'paper' ? '按这套题的口语评分表评分。' : `这套题的口语评分表没有提取出文字：按 DELF/DALF ${score.rubric.level} 口语的通用评分项评分，各项满分由 App 分配，不是官方评分表。`}题目、评分表、双方转写{score.heard ? '和你这一侧的录音（评分后即从 Google 删除）' : ''}发给了 Google Gemini（{score.model}），结果可能有错。</p>}
    </ExamRight>
  </div>
}
function CriterionEditor({ exercise, heading, by, source, disabled, onConfirm }: { exercise: EstimateExercise; heading?: string; by: string; source: string; disabled: boolean; onConfirm: (points: number[]) => Promise<void> }) {
  const [scores, setScores] = useState(exercise.criteria.map((c) => c.points))
  return <div className="exam9-editor">
    {heading && <h4>{heading}</h4>}<p className="live9-meta">{source}</p>
    <ul>{exercise.criteria.map((c, i) => <li key={i} className="exam6-criterion">
      <p className="exam9-criterion"><span>{c.nameZh}</span><span lang="fr">{c.nameFr}</span></p>
      <select aria-label={`练习 ${exercise.exercise} ${c.nameZh} 确认分数`} disabled={disabled} value={scores[i]} onChange={(e) => setScores((old) => old.map((v, n) => n === i ? Number(e.target.value) : v))}>{Array.from({ length: c.maxPoints * 2 + 1 }, (_, n) => n / 2).map((n) => <option key={n} value={n}>{n} / {c.maxPoints}</option>)}</select>
      <p className="live9-meta">{by} 给分 {c.points}/{c.maxPoints} · {c.reasonZh}</p>
    </li>)}</ul>
    {heading && <p className="exam9-advice-line">{exercise.adviceZh}</p>}
    <p className="row3 exam9-confirm"><span className="live9-meta">待确认合计：{scores.reduce((a, b) => a + b, 0)}/{exercise.maxPoints}</span>
      <button className="btn3" disabled={disabled} onClick={() => void onConfirm(scores)}>确认这一练习</button></p>
  </div>
}
