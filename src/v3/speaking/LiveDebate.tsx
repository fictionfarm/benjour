import { useEffect, useRef, useState, type ReactNode } from 'react'
import { speakingApi, type DebateLiveScene } from '../api'
import { LIVE_EXAMINER_MODEL } from '../../../server/voicePreferences.mjs'
import type { LiveTurn } from '../exams/liveSession'
import type { DebateReview } from '../learn/types'
import { useLiveConversation } from '../live/useLiveConversation'
import { LiveStage } from '../live/LiveStage'
import { LiveTranscript, type LiveTranscriptHandle } from '../live/LiveTranscript'
import { LiveControls } from '../live/LiveControls'
import { OralResult } from '../live/OralResult'
import { AudioPlayback } from './AudioPlayback'

/** The learner's side is kept for up to this long, as the debate's recording (the conversation itself may go on). */
export const LIVE_DEBATE_SECONDS = 20 * 60

/**
 * 口语答辩 with the live examiner (口语考官 = Google): the learner gives their view, then the examiner asks, objects and
 * discusses, as in the « expression d'un point de vue » of the DELF B1/B2 oral. The server writes the examiner's
 * instruction and looks the material up itself (server/speakingLive.mjs).
 * One page, two columns (../live/LiveStage): the subject and the conversation on the left; on the right the clock
 * while the conversation runs, then the result. When the conversation ends one thing happens by itself: the recording
 * and both sides go to Google in one request, and one result comes back with the mark, the structure and what was
 * heard (`onReview`). A failure says why and waits for 重试; nothing else is tried in its place.
 */
export function LiveDebate({ scene, subject, disabled, review, onActivity, onStart, onTake, onReview, actions }: {
  scene: DebateLiveScene
  /** The material, fixed above the conversation. */
  subject: ReactNode
  disabled: boolean
  review?: DebateReview
  onActivity: (active: boolean) => void
  /** A new conversation begins: an earlier one is replaced. */
  onStart: () => void
  onTake: (turns: LiveTurn[], recording: Blob | undefined) => void
  onReview: (review: DebateReview) => void
  /** Under the right column once the conversation is over (完成…). */
  actions?: ReactNode
}) {
  const [take, setTake] = useState<{ turns: LiveTurn[]; recording?: Blob }>()
  const session = useLiveConversation({
    ticket: (handle) => speakingApi.liveToken(scene, handle), maximum: LIVE_DEBATE_SECONDS, disabled,
    save: (kept) => { setTake({ turns: kept.turns, recording: kept.recording }); onTake(kept.turns, kept.recording) },
  })
  // A new conversation replaces the earlier take and its result.
  const live = { ...session, start: () => { setTake(undefined); onStart(); return session.start() } }
  const active = live.running || live.busy
  useEffect(() => { onActivity(active) }, [active, onActivity])

  const [pending, setPending] = useState(false), [error, setError] = useState('')
  const request = useRef<AbortController | undefined>(undefined), tried = useRef<LiveTurn[] | undefined>(undefined)
  useEffect(() => () => request.current?.abort(), [])
  const spoke = Boolean(take?.turns.some((turn) => turn.role === 'candidate'))
  const run = async () => {
    if (request.current || !take || !spoke) return
    const controller = new AbortController()
    request.current = controller; setPending(true); setError('')
    try {
      const value = await speakingApi.liveScore(scene, take.turns, take.recording, controller.signal)
      if (!controller.signal.aborted) onReview(value)
    } catch (reason) { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '考官评分失败，请重试。') }
    finally { if (request.current === controller) { request.current = undefined; if (!controller.signal.aborted) setPending(false) } }
  }
  // Once per conversation, by itself; a failure waits for the learner's retry.
  const runRef = useRef(run)
  useEffect(() => { runRef.current = run })
  useEffect(() => {
    if (!take || !spoke || review || tried.current === take.turns) return
    tried.current = take.turns
    void runRef.current()
  }, [take, spoke, review])

  const log = useRef<LiveTranscriptHandle>(null)
  const over = Boolean(take) && !active
  // Leaving now would drop the request and save the practice without its mark: 完成 comes back with the result, or with the reason it failed.
  const marking = pending || (spoke && !review && !error)
  const sent = 'documentId' in scene ? '和这份材料' : 'bookId' in scene ? '和这道题' : 'promptId' in scene ? '、这道题和出题所用的那段原文文字' : ''
  return <LiveStage subject={subject}
    transcript={<LiveTranscript ref={log} turns={over && take ? take.turns : live.turns} follow={!over}
      empty={live.running ? '考官会先开口。' : over ? '这次对话没有转写出文字。' : '对话开始后，你和考官说的话会显示在这里。'} />}
    panel={!over || !spoke ? <>
      <LiveControls live={live} disabled={disabled} failedHint=" 不会改用本机录音代替；也可以结束对话，用已说的部分评分。"
        intro={`考官由 Google ${LIVE_EXAMINER_MODEL} 实时扮演，对话期间你的声音${sent}会发给 Google。到时间考官会收尾并结束对话，之后自动评分。建议戴耳机。`} />
      {over && !spoke && <p className="live9-meta" role="status">这次对话里没有你的发言，没有评分。可以再开始一次。</p>}
      {over && !spoke && <p className="row3"><button type="button" className="btn3 primary" disabled={disabled || live.busy} onClick={() => void live.start().catch(() => {})}>再开始一次对话</button></p>}
    </> : <>
      {pending && <div className="live9-waiting" role="status"><p>考官正在听录音并评分…</p><span className="live9-bar" aria-hidden="true"><span /></span></div>}
      {error && !pending && <><p className="error3" role="alert">{error}</p><p className="row3"><button type="button" className="btn3" disabled={disabled} onClick={() => void run()}>重试</button></p></>}
      {review && !pending && <OralResult total={review.score} summary={review.score.adviceZh} groups={[{ criteria: review.score.criteria }]}
        structure={review.structure} speech={review.speech} onQuote={(quote) => { log.current?.show(quote) }} />}
      {take?.recording && !pending && <AudioPlayback blob={take.recording} label="回放你的发言" />}
    </>}
    note={over && spoke && review && !pending ? `按 DELF ${review.score.level} 口语「表达观点 + 讨论」的评分项给分，不是官方评分表。题目、双方转写${review.score.heard ? '和你这一侧的录音（评分后即从 Google 删除）' : ''}发给了 Google Gemini（${review.score.model}），结果可能有错。` : undefined}
    actions={over && spoke ? <>
      {review && !pending && <button type="button" className="btn3 quiet" disabled={disabled} onClick={() => void run()}>请考官重新评分</button>}
      <span className="live9-spacer" />
      {!marking && actions}
    </> : undefined} />
}
