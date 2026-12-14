import { useEffect, useRef, useState } from 'react'
import { examsApi } from '../api'
import { generationServiceName, useGenerationService } from '../learn/generationService'
import { CodexRetired } from '../ai/CodexRetired'
import { OralResult } from '../live/OralResult'
import { LiveTranscript, type LiveTranscriptHandle } from '../live/LiveTranscript'
import type { LiveTurn } from './liveSession'
import type { CriterionConfirmation, EstimateExercise, ExamResult, ExamSection, OralFeedback, OralScore, OralTranscript, WritingEstimate } from './types'

const message = (e: unknown) => e instanceof Error ? e.message : '操作失败，可以重试或手动自评。'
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
  return <p className="note3">{section.rubricSourceTitle ? `评分表来自《${section.rubricSourceTitle}》` : '评分表来自另一套样题'}</p>
}
export function ProductionReview({ result, section, onGrade, onReviewSaved }: { result: Submitted; section: ExamSection; onGrade: Grade; onReviewSaved?: () => Promise<void> }) {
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
    setStatus(oral ? '结构建议已保存。口语仍按评分表自评。' : '估分已保存。逐项确认后才计入成绩。')
  }, `${redo ? serviceName : 'DeepSeek'} 正在${oral ? '给建议' : '估分'}…`)
  const grade: Grade = (id, points, confirmation) => action(async () => { await onGrade(id, points, confirmation); setStatus('这一练习的自评分已保存。') })
  // The paper beside this card already names the rubric's source (RubricSource), so it is not repeated here.
  return <div className="exam6-production-review">
    {oral && !liveOral && <div className="exam6-answer">
      <h3>发言内容</h3>
      {!!result.recordings?.length && <><p className="note3">Whisper 在本机转写，不发送录音到网上。重新转写会替换下方文字。</p><button className="btn3" data-motion-busy={busy} data-motion-done={Boolean(status && !busy && !error)} disabled={busy} onClick={() => void action(async () => { const saved = await examsApi.oralTranscribe(activity); setTranscript(saved); setText(saved.text); await onReviewSaved?.(); setStatus('转写已保存，可以改正识别错误。') })}>转写录音</button></>}
      <label>转写稿（可以修改；没有录音也可直接输入）<textarea ref={field} lang="fr" rows={6} maxLength={60000} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} /></label>
      <button className="btn3" data-motion-busy={busy} data-motion-done={Boolean(status && !busy && !error)} disabled={busy} onClick={() => void action(async () => { await saveTranscript(); await onReviewSaved?.(); setStatus('转写稿已保存。') })}>保存转写稿</button>
      {transcript && <p className="note3">{transcript.model ? `${transcript.source === 'live' ? '考官对话（Google 转写）' : '本机转写'} · ${transcript.model}${transcript.edited ? ' · 已手动修改' : ''}` : '手动输入'}{transcript.text !== text && ' · 有未保存修改'}</p>}
    </div>}
    {liveOral && <section aria-label="考官评分" className="live9-review">
      {reviewing && <div className="live9-waiting" role="status"><p>考官正在听录音并评分…</p><span className="live9-bar" aria-hidden="true"><span /></span></div>}
      {scoreError && !reviewing && <><p className="error3" role="alert">{scoreError}</p><p className="row3"><button type="button" className="btn3" disabled={busy} onClick={() => void review(Boolean(score))}>重试</button></p></>}
      {score && !reviewing && <OralResult total={{ points: score.exercises.reduce((sum, e) => sum + e.criteria.reduce((n, c) => n + c.points, 0), 0), maxPoints: score.exercises.reduce((sum, e) => sum + e.maxPoints, 0) }}
        summary={score.summaryZh ?? (score.exercises.length === 1 ? score.exercises[0].adviceZh : undefined)}
        groups={score.exercises.map((exercise) => ({ title: score.exercises.length > 1 ? `练习 ${exercise.exercise}` : undefined, criteria: exercise.criteria, adviceZh: exercise.adviceZh }))}
        structure={score.structure} speech={speech} onQuote={(quote) => { log.current?.show(quote) }} />}
      {turns.length > 0 && <details open><summary>对话记录</summary><div className="live9 live9-stack"><LiveTranscript ref={log} turns={turns} /></div></details>}
      {score && !reviewing && <p className="live9-note">{score.rubric.kind === 'paper' ? '按这套题的口语评分表评分。' : `这套题的口语评分表没有提取出文字：按 DELF/DALF ${score.rubric.level} 口语的通用评分项评分，各项满分由 App 分配，不是官方评分表。`}题目、评分表、双方转写{score.heard ? '和你这一侧的录音（评分后即从 Google 删除）' : ''}发给了 Google Gemini（{score.model}），结果可能有错。这是初始成绩，下面可以逐项改分。 {!scoreError && <button type="button" className="btn3 quiet" disabled={busy} onClick={() => void review(true)}>请考官重新评分</button>}</p>}
    </section>}
    {liveOral ? null : missing ? <p className="note3">缺少{missing}，暂不能{oral ? '获取结构建议' : 'AI 估分'}，请按评分表手动自评。</p> : <>
      <p className="note3">会发送：题目、评分表、{oral ? '转写稿' : '你的作文'}</p>
      <div className="row3"><button className="btn3 primary" data-motion-busy={busy} data-motion-done={Boolean(status && !busy && !error)} disabled={busy} onClick={() => void requestAI(false)}>{oral ? '获取结构建议' : 'AI 估分'}</button>
        {service !== 'codex' && <button className="btn3 quiet" data-motion-busy={busy} data-motion-done={Boolean(status && !busy && !error)} disabled={busy} onClick={() => void requestAI(true)}>请 {serviceName} {(oral ? feedback : estimate) ? (oral ? '再给建议' : '再估一次') : (oral ? '给建议' : '估分')}</button>}</div>
      <p className="note3">首次用 DeepSeek，再{oral ? '给建议' : '估一次'}用设置里选的服务。</p>
      {service === 'codex' && <CodexRetired then={`可以再${oral ? '给建议' : '估一次'}`} />}
    </>}
    <p className="note3" role="status">{status}</p>
    {error && <p className="error3" role="alert">{error} 可再次点击重试，也可继续手动自评。</p>}
    {oral && !liveOral && feedback && <section aria-label="口语结构建议" className="exam6-answer">
      <h3>AI 结构建议 · 仅供参考</h3><p className="note3">{generationServiceName(feedback.provider)} · {feedback.model}</p>
      {feedback.transcriptText !== text && <p className="note3">转写稿已更改，下方是修改前的建议，可重新获取。</p>}
      <h4>已说到</h4><ul>{feedback.feedback.coverage.coveredZh.map((s, i) => <li key={i}>{s}</li>)}</ul>
      <h4>还没说到</h4><ul>{feedback.feedback.coverage.missingZh.map((s, i) => <li key={i}>{s}</li>)}</ul>
      <h4>结构</h4><p>{feedback.feedback.structureZh}</p>
      <ol>{feedback.feedback.improvements.map((s, i) => <li key={i}>{s.adviceZh}<p lang="fr">{s.exampleFr}</p></li>)}</ol>
      <p className="note3">建议不含分数；请继续按评分表自评。</p>
    </section>}
    {result.items.map((item) => {
      const ai = estimate?.exercises.find((e) => e.itemId === item.itemId)
      const marked = score?.exercises.find((e) => e.itemId === item.itemId)
      return <section key={item.itemId} className="exam6-answer" aria-label={`练习 ${item.exercise} 自评`}>
        <h3>练习 {item.exercise} · {item.points} 分{item.awarded !== null && (item.gradedBy === 'examiner' ? ` · 考官评分 ${item.awarded} 分` : oral && item.gradedBy === 'self' && score ? ` · 你改为 ${item.awarded} 分` : ` · 已确认 ${item.awarded} 分`)}</h3>
        {!oral && <p lang="fr">{item.response || '未作答'}</p>}
        {!oral && ai && estimate && <CriterionEditor key={`${estimate.estimateId}:${item.itemId}`} exercise={ai} heading="AI 估分 · 仅供参考" by="AI" source={`${generationServiceName(estimate.provider)} · ${estimate.model}${estimate.cached ? ' · 已用本机缓存' : ''}`} disabled={busy} onConfirm={(scores) => grade(item.itemId, scores.reduce((a, b) => a + b, 0), { estimateId: estimate.estimateId, criterionPoints: scores })} />}
        {oral && marked && score && <CriterionEditor key={`${score.scoreId}:${item.itemId}`} exercise={marked} heading="逐项改分" by="考官" source="改过并确认后，这一练习以你的分数为准；考官的原始评分保留在上面。" disabled={busy} onConfirm={(scores) => grade(item.itemId, scores.reduce((a, b) => a + b, 0), { estimateId: score.scoreId, criterionPoints: scores })} />}
        <label>练习 {item.exercise} 手动自评分<select disabled={busy} aria-label={`练习 ${item.exercise} 手动自评分`} value={item.awarded ?? ''} onChange={(e) => { if (e.target.value !== '') void grade(item.itemId, Number(e.target.value)) }}><option value="">待自评</option>{Array.from({ length: (item.points ?? 0) * 2 + 1 }, (_, i) => i / 2).map((n) => <option key={n} value={n}>{n} / {item.points}</option>)}</select></label>
        {item.criteria && <p className="note3">已确认明细：{item.criteria.map((c) => `${c.nameZh} ${c.points}/${c.maxPoints}`).join('；')}</p>}
      </section>
    })}
  </div>
}
function CriterionEditor({ exercise, heading, by, source, disabled, onConfirm }: { exercise: EstimateExercise; heading: string; by: string; source: string; disabled: boolean; onConfirm: (points: number[]) => Promise<void> }) {
  const [scores, setScores] = useState(exercise.criteria.map((c) => c.points))
  return <div>
    <h4>{heading}</h4><p className="note3">{source}</p>
    {exercise.criteria.map((c, i) => <div key={i} className="exam6-criterion">
      <p><span lang="fr">{c.nameFr}</span> · {c.nameZh}</p><p className="note3">{by} 给分 {c.points}/{c.maxPoints} · {c.reasonZh}</p>
      <label>确认分数 · {c.nameZh}<select aria-label={`练习 ${exercise.exercise} ${c.nameZh} 确认分数`} disabled={disabled} value={scores[i]} onChange={(e) => setScores((old) => old.map((v, n) => n === i ? Number(e.target.value) : v))}>{Array.from({ length: c.maxPoints * 2 + 1 }, (_, n) => n / 2).map((n) => <option key={n} value={n}>{n} / {c.maxPoints}</option>)}</select></label>
    </div>)}
    <p>{exercise.adviceZh}</p><p className="note3">待确认合计：{scores.reduce((a, b) => a + b, 0)}/{exercise.maxPoints}</p>
    <button className="btn3" disabled={disabled} onClick={() => void onConfirm(scores)}>确认这一练习</button>
  </div>
}
