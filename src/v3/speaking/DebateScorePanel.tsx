import { useEffect, useRef, useState } from 'react'
import { speakingApi, type DebateLiveScene } from '../api'
import type { LiveTurn } from '../exams/liveSession'
import type { AudioAnalysis, DebateScore } from '../learn/types'

export function DebateScoreResult({ score }: { score: DebateScore }) {
  return <div aria-label="考官评分结果" role="group">
    <p><strong>{score.points} / {score.maxPoints}</strong></p>
    <ul>{score.criteria.map((item, index) => <li key={index}><span lang="fr">{item.nameFr}</span> · {item.nameZh} · {item.points}/{item.maxPoints}<p className="note3">{item.reasonZh}</p></li>)}</ul>
    <p>{score.adviceZh}</p>
    <p className="note3">口语答辩没有官方评分表：按 DELF {score.level} 口语「表达观点 + 讨论」的评分项给分（App 按该级的评分维度整理，满分 {score.maxPoints}）。{score.heard ? '考官听了你这一侧的整场录音（经 Google 文件接口上传，评分结束即删除）。' : ''}Google Gemini · {score.model}，可能有错。</p>
  </div>
}

/**
 * The examiner's mark after a live debate (server/speakingLive.mjs, speakingLiveScore). It is asked for once by itself:
 * when the recording's analysis has arrived (`analysis`), or at once when there is nothing to wait for (`wait` false).
 * A failure says why and waits for the learner's retry; the retry does not wait for the analysis.
 */
export function DebateScorePanel({ scene, turns, analysis, recording, wait, score, onScore, disabled = false }: {
  scene: DebateLiveScene; turns: LiveTurn[]; analysis?: AudioAnalysis
  /** The learner's side of the conversation: sent with the request, the model hears it. */
  recording?: Blob
  /** The recording is still to be analysed: the mark waits for it. */
  wait: boolean
  score?: DebateScore; onScore: (score: DebateScore) => void; disabled?: boolean
}) {
  const [pending, setPending] = useState(false), [error, setError] = useState('')
  const request = useRef<AbortController | undefined>(undefined), tried = useRef<LiveTurn[] | undefined>(undefined)
  useEffect(() => () => request.current?.abort(), [])
  const run = async () => {
    if (request.current || disabled) return
    const controller = new AbortController()
    request.current = controller; setPending(true); setError('')
    try {
      const value = await speakingApi.liveScore(scene, turns, analysis, recording, controller.signal)
      if (!controller.signal.aborted) onScore(value)
    } catch (reason) { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '考官评分失败，请重试。') }
    finally { if (request.current === controller) { request.current = undefined; if (!controller.signal.aborted) setPending(false) } }
  }
  const runRef = useRef(run)
  useEffect(() => { runRef.current = run })
  useEffect(() => {
    if (score || disabled || (wait && !analysis) || tried.current === turns) return
    tried.current = turns
    void runRef.current()
  }, [score, disabled, wait, analysis, turns])
  return <section className="audio-analysis3" aria-label="考官评分">
    <h3>考官评分</h3>
    {pending && <p className="note3" role="status">考官正在评分…</p>}
    {!pending && !score && !error && wait && !analysis && <p className="note3">等整场录音分析完成后，考官按评分项给分。</p>}
    {error && <p className="error3" role="alert">{error}</p>}
    {!pending && (error || (!score && wait && !analysis) || score) && <p className="row3"><button type="button" className="btn3 quiet" disabled={disabled} onClick={() => void run()}>{score ? '请考官重新评分' : error ? '重试考官评分' : '不等录音分析，现在评分'}</button></p>}
    {score && <DebateScoreResult score={score} />}
  </section>
}
