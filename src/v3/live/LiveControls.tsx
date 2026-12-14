import { useRef, useState } from 'react'
import type { LiveState } from '../exams/liveSession'
import type { LiveConversation } from './useLiveConversation'

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
const ENDED = { examiner: '考官宣布口语结束，对话已自动结束。', clock: '口语时间到，对话已自动结束。' } as const
const STATUS: Record<LiveState, string> = { idle: '', connecting: '正在接通考官…', live: '考官在线，直接说话', reconnecting: '正在续接考官…', ended: '', failed: '考官已断开' }

/**
 * The right side of a live examiner conversation while it runs (useLiveConversation), for the exam's oral and 口语答辩
 * alike: the part in progress, its clock, where the whole oral stands, and the one button that ends it.
 */
export function LiveControls({ live, disabled, intro, startLabel = '开始和考官对话', again = false, savedNote, failedHint }: {
  live: LiveConversation; disabled: boolean
  /** Before the first conversation: what will be sent, in one sentence. */
  intro?: string
  startLabel?: string
  /** A kept conversation may be followed by another (an exam's oral, until it is handed in). */
  again?: boolean
  /** Shown once a conversation is kept. */
  savedNote?: string
  /** Follows a lost examiner's reason: what the learner can still do. */
  failedHint: string
}) {
  const { state, busy, error, pending, saved, running, part, endedBy } = live
  // 结束对话 takes the place of the start button: a conversation the learner ended says so, with how long it ran.
  const [byHand, setByHand] = useState<number>()
  const began = useRef(0)
  const before = part ? part.index : 0
  return <div className="live9-controls">
    {running && <p className="live9-status" role="status" data-state={state}><span aria-hidden="true" />{STATUS[state]}</p>}
    {running && part && <div className="live9-part" aria-label="口语进度">
      <p className="live9-part-name" lang="fr">{part.titleFr}</p>
      <p className="live9-clock"><span role="timer" aria-label="这一部分已用时间">{clock(part.spent)}</span><span> / {clock(part.seconds)}</span></p>
      <div className="live9-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, part.spent / Math.max(1, part.seconds) * 100)}%` }} /></div>
      <ol className="live9-parts" aria-label={`第 ${part.index + 1} 部分，共 ${part.count} 部分`}>{Array.from({ length: part.count }, (_, index) => <li key={index} data-done={index < before || undefined} aria-current={index === part.index ? 'step' : undefined} />)}</ol>
      <p className="live9-meta">第 {part.index + 1} 部分 / 共 {part.count} 部分</p>
    </div>}
    {!running && !saved && intro && <p className="live9-intro">{intro}</p>}
    {endedBy && !running && <p className="live9-meta" role="status">{ENDED[endedBy]}</p>}
    {byHand !== undefined && !endedBy && !running && <p className="live9-meta" role="status">你结束了对话 · {clock(byHand)}</p>}
    {saved && !running && savedNote && <p className="live9-meta" role="status">{savedNote}</p>}
    {error && <p className="error3" role="alert">{error}{running && state === 'failed' && failedHint}</p>}
    <p className="row3">
      {(running || !saved || again) && <button className={`btn3${running ? '' : ' primary'}`} type="button" disabled={disabled || busy || pending} onClick={() => { if (running) setByHand(Math.round((Date.now() - began.current) / 1000)); else { setByHand(undefined); began.current = Date.now() } void (running ? live.stop() : live.start()).catch(() => {}) }}>{busy ? '请稍候…' : running ? '结束对话' : startLabel}</button>}
      {running && state === 'failed' && <button className="btn3 quiet" type="button" disabled={disabled || busy} onClick={live.reconnect}>重新连接考官</button>}
      {pending && <><button type="button" className="btn3" disabled={busy} onClick={() => void live.stop().catch(() => {})}>重试保存对话</button><button type="button" className="btn3 quiet" disabled={busy} onClick={live.discard}>不保存这段对话</button></>}
    </p>
  </div>
}
