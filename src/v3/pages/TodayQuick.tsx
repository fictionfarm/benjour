import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { conjugate } from '@/learn/conjugation.mjs'
import type { MainlineLevel } from '@/learn/mainline.mjs'
import { ACCENTS } from '@/v3/learn/accents'
import { grade, type Grade } from '@/v3/learn/answers'
import { BANK } from '@/v3/learn/bank'
import { availableTenses, cellItem, cellKey, conjugationStats, seededRandom, subjectOf, TENSE_LABELS } from '@/v3/learn/fluency'
import { drawSheet, sheetSize } from '@/v3/learn/quickSheet'
import { recordId } from '@/v3/learn/outbox'
import { RecordsContext } from '@/v3/learn/recordsContext'
import { localDate } from '@/v3/learn/schedule'
import type { ConjugationCell, ConjugationRecord, FluencyInput, LearnRecords } from '@/v3/learn/types'
import './quick8.css'

/* The free room under 今天's session and under 流利度's rounds: a sheet of conjugations answered in place. The room decides how
   many: one line in a short window, up to sixteen in two columns in a tall wide one. The cells answered
   wrong come first; every answer is saved like one from 变位速答 (the same record, a session id of its
   own for the day), so 我的 and 今天做过 count it. */

const sessionOf = (today: string) => `today-quick-${today}`
const now = () => performance.now()

interface Line { response: string; result?: Grade }

export function QuickConjugation({ records, today, level, from = 'today', verbs }: { records: LearnRecords; today: string; level: MainlineLevel; from?: 'today' | 'practice'; verbs?: string[] }) {
  // A beginner's sheet keeps to the verbs the units have brought up, and to any they have already practised (0.9.6): a
  // learner on the first unit was asked boire, lire and mettre the day they met s'appeler.
  const [pool] = useState(() => verbs && [...new Set([...verbs, ...records.fluency.flatMap((record) => record.kind === 'conjugation' ? [record.verb] : [])])])
  // 今天 also stands without the provider (its plan carries the records); an answer is then only shown, not saved.
  const recordFluency = useContext(RecordsContext)?.recordFluency
  const slot = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ count: 0, columns: 1, accents: false })
  useEffect(() => {
    const node = slot.current
    if (!node) return
    const read = () => setSize((current) => {
      const next = sheetSize(node.clientWidth, node.clientHeight)
      return next.count === current.count && next.columns === current.columns && next.accents === current.accents ? current : next
    })
    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const [random] = useState(() => seededRandom(crypto.getRandomValues(new Uint32Array(1))[0]))
  const [tenses] = useState(() => availableTenses(records.attempts, BANK, level))
  // Answers given here, beside the saved ones: the day's count and the next sheet read both.
  const [given, setGiven] = useState<ConjugationRecord[]>([])
  const history = useMemo(() => {
    const saved = new Set(records.fluency.map((record) => record.clientId).filter(Boolean))
    return [...records.fluency, ...given.filter((record) => !record.clientId || !saved.has(record.clientId))]
  }, [records.fluency, given])
  const [cells, setCells] = useState<ConjugationCell[]>([])
  const [lines, setLines] = useState<Record<string, Line>>({})
  const [unsaved, setUnsaved] = useState(false)
  // A larger room adds lines to the sheet; a smaller one only hides them.
  // Drawn once for each size reached: a bank with fewer cells than the room holds is not asked again.
  const [drawnFor, setDrawnFor] = useState(0)
  if (drawnFor < size.count) { setDrawnFor(size.count); setCells(drawSheet(size.count, tenses, history, random, cells, pool)) }

  const inputs = useRef(new Map<string, HTMLInputElement>())
  const focused = useRef<string | undefined>(undefined)
  const startedAt = useRef(new Map<string, number>())
  const shown = cells.slice(0, size.count)
  const done = shown.length > 0 && shown.every((cell) => lines[cellKey(cell)]?.result)

  const submit = (cell: ConjugationCell) => {
    const key = cellKey(cell), line = lines[key]
    if (!line?.response.trim() || line.result) return
    let graded: Grade
    try {
      // The row already names the subject, so the verb form alone is as right as subject + form (2026-12-15).
      const item = cellItem(cell)
      graded = grade({ ...item, accept: [...item.accept ?? [], ...conjugate(cell.verb, cell.tense, cell.person, { gender: cell.gender })] }, line.response)
    } catch { return }
    const input: FluencyInput = {
      verb: cell.verb, tense: cell.tense, person: cell.person, ...(cell.gender ? { gender: cell.gender } : {}),
      kind: 'conjugation', answer: line.response.trim(), correct: graded.correct,
      ms: Math.round(now() - (startedAt.current.get(key) ?? now())), sessionId: sessionOf(today), clientId: recordId(),
    }
    setGiven((current) => [...current, { ...input, at: new Date().toISOString() }])
    setLines((current) => ({ ...current, [key]: { ...line, result: graded } }))
    setUnsaved(false)
    recordFluency?.(input).catch(() => setUnsaved(true))
    const next = shown.find((other) => cellKey(other) !== key && !lines[cellKey(other)]?.result)
    if (next) inputs.current.get(cellKey(next))?.focus()
  }
  const again = () => {
    const fresh = drawSheet(size.count, tenses, history, random, [], pool)
    setCells(fresh); setLines({}); startedAt.current.clear()
    requestAnimationFrame(() => { const first = fresh[0]; if (first) inputs.current.get(cellKey(first))?.focus() })
  }
  const insert = (character: string) => {
    const key = focused.current, field = key ? inputs.current.get(key) : undefined
    if (!key || !field || lines[key]?.result) return
    const value = lines[key]?.response ?? '', start = field.selectionStart ?? value.length, end = field.selectionEnd ?? value.length
    setLines((current) => ({ ...current, [key]: { response: `${value.slice(0, start)}${character}${value.slice(end)}` } }))
    field.focus()
    requestAnimationFrame(() => { field.setSelectionRange(start + character.length, start + character.length) })
  }
  const tally = conjugationStats(history.filter((record) => record.kind === 'conjugation' && record.sessionId === sessionOf(today) && localDate(record.at) === today))

  return <div className="v8-quick-slot" ref={slot}>
    {shown.length > 0 && <section className="v8-quick" aria-label="顺手练变位">
      <p className="v8-zone-title"><span>顺手练变位</span>
        <span>{tally.total > 0 && <span className="v8-quick-tally">今天 {tally.total} 题 · 对 {tally.right}{unsaved && ' · 有一题没存上'}</span>}{done && <button className="v8-quick-again" type="button" onClick={again}>再来一组</button>}{from === 'today' && <Link to="/fluency?mode=conjugation&from=today">整轮 ›</Link>}</span></p>
      <ol className="v8-quick-sheet" data-columns={size.columns}>{shown.map((cell) => {
        const key = cellKey(cell), line = lines[key], result = line?.result
        let answer = ''
        try { answer = cellItem(cell).answer } catch { /* a cell this engine cannot answer shows no key */ }
        return <li key={key} data-correct={result?.correct}>
          <form onSubmit={(event) => { event.preventDefault(); submit(cell) }}>
            <label htmlFor={`today-quick-${key}`}><span lang="fr">{subjectOf(cell)} · {cell.verb}</span><small>{TENSE_LABELS[cell.tense]}</small></label>
            <input id={`today-quick-${key}`} ref={(node) => { if (node) inputs.current.set(key, node); else inputs.current.delete(key) }} lang="fr"
              value={line?.response ?? ''} readOnly={Boolean(result)} maxLength={300} autoComplete="off" spellCheck={false} enterKeyHint="done"
              onFocus={() => { focused.current = key; if (!startedAt.current.has(key)) startedAt.current.set(key, now()) }}
              onChange={(event) => { const response = event.target.value; setLines((current) => ({ ...current, [key]: { response } })) }}
              onKeyDown={(event) => { if (event.key === 'Enter' && (event.repeat || event.nativeEvent.isComposing)) event.preventDefault() }} />
            <span className="v8-quick-mark" role="status">{result && (result.correct ? '对' : <strong lang="fr">{answer}</strong>)}</span>
          </form>
        </li>
      })}</ol>
      {size.accents && <div className="v8-quick-foot">
        <div className="v8-quick-accents" role="group" aria-label="插入法语字母">
          {ACCENTS.map((character) => <button key={character} type="button" tabIndex={-1} onMouseDown={(event) => event.preventDefault()} onClick={() => insert(character)}>{character}</button>)}
        </div>
        <span className="v8-quick-hint">回车核对</span>
      </div>}
    </section>}
  </div>
}
