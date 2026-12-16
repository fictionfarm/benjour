import { useRef, useState } from 'react'
import { CLOSE_NUMBERS, drawNumber, NUMBER_KINDS, numberWords, sameNumber, type HeardNumber, type NumberKind } from '@/v3/learn/frenchNumbers'
import { Segmented } from '../ui/Segmented'
import { useSpeech } from '../ui/useSpeech'

/* 流利度, under the conjugations: a number is said, one types it in figures. None of the rounds trains the ear for
   numbers. The count is of this visit only (no learning record). Below, pairs that sound close, each half to be heard.
   The player in the toolbar is given a label of its own: the words it would show are the answer. */
export function PracticeNumbers() {
  const { state, error, speak } = useSpeech(undefined, '听数字')
  const [kind, setKind] = useState<NumberKind>('tens')
  const [item, setItem] = useState<HeardNumber>(), [answer, setAnswer] = useState(''), [right, setRight] = useState<boolean>()
  const [tally, setTally] = useState({ right: 0, total: 0 })
  const field = useRef<HTMLInputElement>(null)
  const playing = state === 'playing' || state === 'loading'
  const say = (text: string) => { void (async () => { if (playing) await speak(text); await speak(text) })() }
  const next = (of = kind) => {
    const drawn = drawNumber(of, Math.random, item?.shown)
    setItem(drawn); setAnswer(''); setRight(undefined); say(drawn.spoken)
    requestAnimationFrame(() => field.current?.focus())
  }
  const choose = (value: NumberKind) => { setKind(value); setItem(undefined); setAnswer(''); setRight(undefined) }
  const submit = () => {
    if (!item || right !== undefined) { next(); return }
    if (!/\d/u.test(answer)) return
    const correct = sameNumber(item, answer)
    setRight(correct)
    setTally((count) => ({ right: count.right + (correct ? 1 : 0), total: count.total + 1 }))
  }
  return <section className="v8-zone v8-numbers" aria-label="听数字">
    <h2 className="v8-zone-title"><span>听数字</span>{tally.total > 0 && <span>{tally.total} 题 · 对 {tally.right}</span>}</h2>
    <Segmented label="数字的种类" items={NUMBER_KINDS} value={kind} onChange={choose} />
    <form onSubmit={(event) => { event.preventDefault(); submit() }}>
      {item && <>
        <button type="button" className="btn3 small" disabled={state === 'loading'} onClick={() => say(item.spoken)}>{state === 'loading' ? '正在生成…' : '再听'}</button>
        <input ref={field} className="v8-input" aria-label="听到的数字" inputMode="decimal" autoComplete="off" value={answer} readOnly={right !== undefined} data-right={right} onChange={(event) => setAnswer(event.target.value)} />
      </>}
      <button type="submit" className={`btn3 small${item && right === undefined ? '' : ' primary'}`}>{!item ? '开始听' : right === undefined ? '核对' : '下一个'}</button>
    </form>
    <p className="v8-numbers-result" role="status">{error ? error : item && right !== undefined ? <><strong data-right={right}>{right ? '对' : item.shown}</strong> <span lang="fr">{item.spoken}</span></> : ''}</p>
    <h3>听着像的</h3>
    <ul className="v8-scroll">{CLOSE_NUMBERS.map((pair) => <li key={pair.join('-')}>{pair.map((value) =>
      <button key={value} type="button" aria-label={`听 ${value}`} onClick={() => say(numberWords(value))}><strong>{value}</strong><span lang="fr">{numberWords(value)}</span></button>)}</li>)}</ul>
  </section>
}
