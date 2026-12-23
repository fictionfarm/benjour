import type { ReactNode } from 'react'
import './live9.css'

/**
 * The page of a live examiner conversation and of its result: two columns that fill the height, each scrolling inside.
 * Left: the subject, then the conversation. Right: the clock while the conversation runs, the result afterwards.
 * Under 1000px the two sit one above the other.
 */
export function LiveStage({ subject, transcript, panel, actions, note }: {
  /** The subject or material, fixed above the conversation. */
  subject?: ReactNode
  transcript: ReactNode
  panel: ReactNode
  /** Fixed under the right column. */
  actions?: ReactNode
  /** One small line under everything on the right: who was sent what. */
  note?: ReactNode
}) {
  return <div className="live9">
    <section className="live9-left" aria-label="题目与对话">
      {subject && <header className="live9-subject">{subject}</header>}
      {transcript}
    </section>
    <section className="live9-right" aria-label="考官与结果">
      <div className="live9-panel">{panel}{note && <p className="live9-note">{note}</p>}</div>
      {actions && <div className="live9-actions">{actions}</div>}
    </section>
  </div>
}
