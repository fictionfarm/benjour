import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { LiveTurn } from '../exams/liveSession'

const flat = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[’']/gu, "'").replace(/[^\p{L}\p{N}']+/gu, ' ').trim()

/** Where `quote` was said: the candidate's turns first, then the examiner's. `at`/`length` when the words are found as written. */
function findQuote(turns: LiveTurn[], quote: string): { turn: number; at?: number; length?: number } | undefined {
  const wanted = flat(quote)
  if (!wanted) return undefined
  for (const role of ['candidate', 'examiner'] as const) {
    for (const [turn, item] of turns.entries()) {
      if (item.role !== role || !flat(item.text).includes(wanted)) continue
      const at = item.text.toLowerCase().indexOf(quote.trim().toLowerCase())
      return at < 0 ? { turn } : { turn, at, length: quote.trim().length }
    }
  }
  return undefined
}

export interface LiveTranscriptHandle {
  /** Scrolls to the turn where `quote` was said and marks it; false when it is not in the conversation. */
  show: (quote: string) => boolean
}

/**
 * Both sides of a live examiner conversation. The examiner's turns sit on the left in plain text, the learner's on the
 * right on a light wash: who speaks is read from the layout, not from a label (a hidden one names the speaker for
 * assistive technology). While the conversation runs (`follow`) the log stays at its last line.
 */
export const LiveTranscript = forwardRef<LiveTranscriptHandle, { turns: LiveTurn[]; follow?: boolean; empty?: string }>(function LiveTranscript({ turns, follow = false, empty }, ref) {
  const log = useRef<HTMLDivElement>(null)
  const [mark, setMark] = useState<{ turn: number; at?: number; length?: number }>()
  useEffect(() => { const node = log.current; if (follow && node) node.scrollTop = node.scrollHeight }, [turns, follow])
  useImperativeHandle(ref, () => ({
    show(quote) {
      const found = findQuote(turns, quote)
      if (!found) return false
      setMark(found)
      log.current?.querySelector(`[data-turn="${found.turn}"]`)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
      return true
    },
  }), [turns])
  return <div ref={log} className="live9-log" role="log" aria-label="考官对话" tabIndex={0} lang="fr">
    {turns.length === 0 && empty && <p className="live9-empty" lang="zh-Hans">{empty}</p>}
    {turns.map((turn, index) => {
      const marked = mark?.turn === index ? mark : undefined
      return <p key={index} data-turn={index} data-role={turn.role} data-marked={marked ? '' : undefined}>
        <span className="sr-only" lang="zh-Hans">{turn.role === 'examiner' ? '考官：' : '你：'}</span>
        {marked?.at !== undefined && marked.length ? <>{turn.text.slice(0, marked.at)}<mark>{turn.text.slice(marked.at, marked.at + marked.length)}</mark>{turn.text.slice(marked.at + marked.length)}</> : turn.text}
      </p>
    })}
  </div>
})
