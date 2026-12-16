import { useState, type CSSProperties } from 'react'
import { CAN_DO, type CanDoLevel } from '../learn/canDo'
import { personalBests } from '../learn/personalBests'
import type { LearnRecords } from '../learn/types'
import { useTodayPlan } from '../learn/useTodayPlan'
import { readPreference, savePreference } from '../shell/progress'
import { Segmented } from '../ui/Segmented'
import { monthDay } from './meLabels'

/** 最好成绩, under 里程碑: the best day, round or answer so far and when it was. */
export function PersonalBests({ records }: { records: LearnRecords }) {
  const rows = personalBests(records)
  if (rows.length === 0) return null
  return <section className="v8-zone v8-me-bests" aria-label="最好成绩">
    <h2>最好成绩</h2>
    <dl style={{ '--across': Math.max(2, Math.ceil(rows.length / 2)) } as CSSProperties}>{rows.map((row) => <div key={row.key}><dt>{row.name}</dt><dd><strong>{row.value}{row.unit && <small> {row.unit}</small>}</strong><span>{monthDay(row.day)}</span></dd></div>)}</dl>
  </section>
}

const STORE = 'parcours.v8.cando', LEVELS = ['A1', 'A2', 'B1', 'B2'] as const
function ticked(): string[] {
  try { const stored: unknown = JSON.parse(readPreference(STORE) ?? '[]'); return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [] } catch { return [] }
}
/** 我能做到, at the foot of the right column: ticked by the learner. Kept on this Mac only (a preference, not a learning record). */
export function CanDo() {
  const { position } = useTodayPlan()
  const [chosen, setChosen] = useState<CanDoLevel>()
  const [done, setDone] = useState(ticked)
  const level = chosen ?? LEVELS.find((value) => value === position.current?.level) ?? 'A1'
  const rows = CAN_DO.filter((item) => item.level === level)
  const toggle = (id: string) => { const now = ticked(), next = now.includes(id) ? now.filter((other) => other !== id) : [...now, id]; savePreference(STORE, JSON.stringify(next)); setDone(next) }
  return <section className="v8-zone v8-me-cando" aria-label="我能做到">
    <header><h2>我能做到 <small>{rows.filter((item) => done.includes(item.id)).length} / {rows.length}</small></h2>
      <Segmented label="等级" items={LEVELS.map((value) => [value, value] as const)} value={level} onChange={setChosen} /></header>
    <ul className="v8-scroll">{rows.map((item) => <li key={item.id}><label>
      <input type="checkbox" checked={done.includes(item.id)} onChange={() => toggle(item.id)} /><span className="v8-me-cando-skill">{item.skill}</span><span>{item.text}</span></label></li>)}</ul>
  </section>
}
