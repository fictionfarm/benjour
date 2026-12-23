import { Link } from 'react-router-dom'
import { useTodayPlan } from '../learn/useTodayPlan'
import { useRecords } from '../learn/recordsContext'
import type { Textbook, Unit } from './types'
import { exerciseSummary } from '../learn/mainline'
import { unitStepLinks } from './unitStepLinks'

/* A unit's six steps as status rows (2026-12-14): a done step carries ✓ and no words, a step not begun
   nothing at all; only a step under way, one not open yet (with what opens it) or the quiz's result is
   written out. */
export function UnitSteps({ book, unit }: { book: Textbook; unit: Unit }) {
  const { records } = useRecords(), plan = useTodayPlan()
  const links = unitStepLinks(book, unit, plan, records)
  if (!links) return null
  const { progress } = links
  return <ol className="textbook3-unit-steps" aria-label="本单元六步">{links.steps.map(({ step, to, unavailable, label }) => {
    const locked = step.status === 'locked'
    const lock = locked ? step.id === 'quiz' ? progress.quiz.finished ? '复习错题后，第二天可重测' : '前五步完成后开放'
      : `输入做过一半后开放 · 单元输入 ${progress.pagesSeen + progress.audioHeard} / ${progress.inputTotal}，到 ${progress.inputUnlockAt} 开放` : undefined
    // Said in words: under way, not applicable, and whatever the quiz says of itself. A lock says what opens it instead.
    const said = step.status === 'complete' || step.status === 'pending' || lock ? undefined : label
    const notes = [
      step.id === 'vocabulary' && (progress.level === 'A1' || progress.level === 'A2') ? '并入输入' : undefined,
      step.id === 'focus' && progress.exercises.length > 0 ? `${exerciseSummary(progress.exercises)}${progress.exercises.length > 60 ? ' · 做满 60 题算完成' : ''}` : undefined,
      step.reason, lock,
    ].filter(Boolean)
    return <li key={step.id} data-status={step.status}>
      <span className="c7-step-mark" aria-hidden="true">{step.status === 'complete' ? '✓' : ''}</span>
      {unavailable ? <span className="c7-step-name">{step.name}</span> : <Link className="c7-step-name" to={to}>{step.name}</Link>}
      {step.status === 'complete' && <span className="sr-only">已完成</span>}
      {said && <span className="c7-step-said">{said}</span>}
      {notes.map((note) => <small key={note}>{note}</small>)}
      {(step.id === 'focus' || step.id === 'output') && step.pages.map((p) => <Link key={p.key} className="btn3 quiet" to={`/library/textbooks/${book.id}/${p.key}`}>p.{p.page}</Link>)}
    </li>
  })}</ol>
}
