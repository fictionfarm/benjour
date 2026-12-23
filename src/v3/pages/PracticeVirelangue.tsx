import { useEffect, useState } from 'react'
import { VIRELANGUES, virelangueOf } from '@/v3/learn/virelangues'
import { readPreference, savePreference } from '../shell/progress'
import { SpeakButton } from '../ui/SpeakButton'

/* 流利度, under the five rounds: virelangues, to say three times against the clock. Nothing above trains
   articulation (the rounds are recall, shadowing and retelling), so it repeats none of them. The day's one is first
   and open; the others follow. The best time of each is kept on this Mac only (a preference, not a learning record). */

const STORE = 'parcours.v8.virelangue.best'
function bests(): Record<string, number> {
  try { const stored: unknown = JSON.parse(readPreference(STORE) ?? '{}'); return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored as Record<string, number> : {} } catch { return {} }
}
const now = () => performance.now()

export function PracticeVirelangue({ today }: { today: string }) {
  const first = virelangueOf(today)
  const list = [first, ...VIRELANGUES.filter((item) => item !== first)]
  const [open, setOpen] = useState(first.id)
  const [startedAt, setStartedAt] = useState<number>(), [elapsed, setElapsed] = useState(0), [last, setLast] = useState<number>()
  const [best, setBest] = useState(() => bests())
  useEffect(() => {
    if (startedAt === undefined) return
    const timer = window.setInterval(() => setElapsed((now() - startedAt) / 1000), 100)
    return () => window.clearInterval(timer)
  }, [startedAt])
  const choose = (id: string) => { if (id === open) return; setOpen(id); setStartedAt(undefined); setElapsed(0); setLast(undefined) }
  const toggle = (id: string) => {
    if (startedAt === undefined) { setLast(undefined); setElapsed(0); setStartedAt(now()); return }
    const seconds = Math.round((now() - startedAt) / 100) / 10
    setStartedAt(undefined); setLast(seconds)
    // Under a second is a slip of the hand, not three sayings.
    if (seconds >= 1 && (best[id] === undefined || seconds < best[id])) { const next = { ...bests(), [id]: seconds }; savePreference(STORE, JSON.stringify(next)); setBest(next) }
  }
  const running = startedAt !== undefined
  return <section className="v8-virelangue" aria-label="绕口令">
    <h2 className="v8-zone-title"><span>绕口令</span><span>连说三遍，看多快</span></h2>
    <ul className="v8-scroll">{list.map((item) => {
      const chosen = item.id === open
      return <li key={item.id} data-open={chosen || undefined}>
        <button type="button" className="v8-virelangue-row" aria-expanded={chosen} onClick={() => choose(item.id)}>
          <span className="v8-virelangue-text" lang="fr">{item.text}</span>
          <span className="v8-virelangue-best">{best[item.id] !== undefined ? `${best[item.id].toFixed(1)} 秒` : item === first ? '今天' : ''}</span>
        </button>
        {chosen && <div className="v8-virelangue-open">
          <p className="v8-virelangue-note">练 {item.sounds} · {item.zh}</p>
          <div className="v8-virelangue-foot">
            <SpeakButton text={item.text} label="听一遍" />
            <button type="button" className={`btn3 small${running ? ' primary' : ''}`} aria-pressed={running} onClick={() => toggle(item.id)}>{running ? '说完了' : '开始计时'}</button>
            <span className="v8-virelangue-time" role="status">{running ? `${elapsed.toFixed(1)} 秒` : last !== undefined ? `${last.toFixed(1)} 秒${best[item.id] === last ? ' · 最快' : ''}` : ''}</span>
          </div>
        </div>}
      </li> })}</ul>
  </section>
}
