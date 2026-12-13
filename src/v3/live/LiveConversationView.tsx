import { useEffect, useRef, type ReactNode } from 'react'
import type { LiveState } from '../exams/liveSession'
import type { LiveConversation } from './useLiveConversation'

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
const ENDED = { examiner: '考官宣布口语结束，对话已自动结束。', clock: '口语时间到，对话已自动结束。' } as const

const STATUS: Record<LiveState, string> = { idle: '', connecting: '正在接通考官…', live: '考官在线，直接说话。', reconnecting: '正在续接考官…', ended: '', failed: '' }

/**
 * The controls and the running transcript of a live examiner conversation (useLiveConversation), for the exam's oral and
 * 口语答辩 alike. The log grows into the room its container gives `.live8` (flex column), instead of a small box.
 */
export function LiveConversationView({ live, disabled, savedNote, failedHint, children }: {
  live: LiveConversation; disabled: boolean
  /** Shown once a conversation is kept. */
  savedNote?: string
  /** Follows a lost examiner's reason: what the learner can still do. */
  failedHint: string
  /** Between the controls and the log (the caller's own notes). */
  children?: ReactNode
}) {
  const { state, turns, busy, error, pending, saved, running, part, endedBy } = live
  const log = useRef<HTMLDivElement>(null)
  useEffect(() => { const node = log.current; if (node) node.scrollTop = node.scrollHeight }, [turns])
  return <>
    <div className="row3">
      <button className="btn3" type="button" disabled={disabled || busy || pending} onClick={() => void (running ? live.stop() : live.start()).catch(() => {})}>{busy ? '请稍候…' : running ? '结束对话并保存' : saved ? '再开始一段对话' : '开始和考官对话'}</button>
      {running && state === 'failed' && <button className="btn3 quiet" type="button" disabled={disabled || busy} onClick={live.reconnect}>重新连接考官</button>}
    </div>
    {running && STATUS[state] && <p className="note3" role="status">{STATUS[state]}</p>}
    {running && part && <p className="note3" aria-label="口语进度">第 {part.index + 1} 部分 / 共 {part.count} 部分 · <span lang="fr">{part.titleFr}</span> · {clock(part.spent)} / {clock(part.seconds)}</p>}
    {endedBy && !running && <p className="note3" role="status">{ENDED[endedBy]}</p>}
    {saved && !running && savedNote && <p className="note3" role="status">{savedNote}</p>}
    {error && <p className="error3" role="alert">{error}{running && state === 'failed' && failedHint}</p>}
    {pending && <p className="row3"><button type="button" className="btn3" disabled={busy} onClick={() => void live.stop().catch(() => {})}>重试保存对话</button><button type="button" className="btn3 quiet" disabled={busy} onClick={live.discard}>不保存这段对话</button></p>}
    {children}
    {turns.length > 0 && <div ref={log} className="live8-log" role="log" aria-label="考官对话" tabIndex={0} lang="fr">
      {turns.map((turn, index) => <p key={index}><span className="note3" lang="zh-Hans">{turn.role === 'examiner' ? '考官' : '你'}</span> {turn.text}</p>)}
    </div>}
  </>
}
