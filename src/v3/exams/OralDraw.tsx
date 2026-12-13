import { useEffect, useRef, useState } from 'react'
import { drawRuleLabel, oralDrawApi, type OralDrawItem, type OralDrawPage, type OralDrawPart, type OralDrawState, type OralDrawnPart } from './oralDrawApi'

/*
 * 口语抽题（docs/oral-draw.md），放在答题卡里：准备时点「抽题」，抽到的卡片、情景或文档
 * 在准备和考试全程都看得到；要二选一的，考生在这里选。没有整理好材料的样题只说明题卡在
 * 「评分表」栏，并给一键切过去的按钮，不假装能抽。
 */
interface Props {
  activityId: string
  phase: 'preparation' | 'exam'
  disabled?: boolean
  rubricPages: number
  onShowRubric: () => void
  onShowPage?: (page: OralDrawPage) => void
}
const message = (e: unknown) => e instanceof Error ? e.message : '操作没有完成，请重试。'

export function OralDraw({ activityId, phase, disabled = false, rubricPages, onShowRubric, onShowPage }: Props) {
  const [state, setState] = useState<OralDrawState>(), [error, setError] = useState(''), [busy, setBusy] = useState(false), [retry, setRetry] = useState(0)
  const lock = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    void oralDrawApi.state(activityId, controller.signal).then((value) => { setState(value); setError('') })
      .catch((e: unknown) => { if (!controller.signal.aborted) setError(message(e)) })
    return () => controller.abort()
  }, [activityId, retry])
  const act = async (fn: () => Promise<OralDrawState>) => {
    if (lock.current) return
    lock.current = true; setBusy(true); setError('')
    try { setState(await fn()) } catch (e) { setError(message(e)) } finally { lock.current = false; setBusy(false) }
  }
  if (!state) return <section className="oral8" aria-label="抽题">{error ? <p className="error3" role="alert">{error} <button type="button" className="btn3 small" onClick={() => setRetry((n) => n + 1)}>重试</button></p> : <p className="note3" role="status">正在读取抽题…</p>}</section>
  if (!state.available) return <section className="oral8" aria-label="抽题">
    <p className="note3">{rubricPages ? `这套没有整理好的题卡。考官的题卡和情景在「评分表」栏（共 ${rubricPages} 页），可以在那里自己挑题准备。` : '这套没有考官材料，按考生册的题目准备。'}</p>
    {rubricPages > 0 && <button type="button" className="btn3 small" onClick={onShowRubric}>看评分表</button>}
  </section>
  const off = disabled || busy
  const drawn = state.drawn
  return <section className="oral8" aria-label="抽题">
    {error && <p className="error3" role="alert">{error}</p>}
    {state.stale && <p className="note3" role="status">抽题材料已更新，这次抽到的题对不上，无法显示。重新开始一次练习可以再抽。</p>}
    {!drawn && !state.stale && <>
      <ol className="oral8-outline">{state.parts.map((part) => <li key={part.id}><span>{part.number} · {part.titleFr}</span><span>{drawRuleLabel(part)}</span></li>)}</ol>
      {state.locked ? <p className="note3">本项已交卷，没有抽题。</p>
        : <button type="button" className="btn3 primary small" disabled={off} onClick={() => void act(() => oralDrawApi.draw(activityId))}>抽题</button>}
    </>}
    {drawn && state.parts.map((part) => {
      const entry = drawn.parts.find((p) => p.partId === part.id)
      if (!entry) return phase === 'preparation' ? <p key={part.id} className="oral8-plain">{part.number} · {part.titleFr} · 不抽题</p> : null
      return <DrawnPart key={part.id} part={part} entry={entry} phase={phase} disabled={off || state.locked} choiceLocked={state.choiceLocked} onShowPage={onShowPage}
        onChoose={(itemId) => void act(() => oralDrawApi.choose(activityId, part.id, itemId))} />
    })}
  </section>
}

function DrawnPart({ part, entry, phase, disabled, choiceLocked, onChoose, onShowPage }: { part: OralDrawPart; entry: OralDrawnPart; phase: Props['phase']; disabled: boolean; choiceLocked: boolean; onChoose: (itemId: string) => void; onShowPage?: Props['onShowPage'] }) {
  const choosing = Boolean(part.draw && part.draw.choose < part.draw.count)
  const heading = `${part.number} · ${part.titleFr}`
  if (part.kind === 'cards') return <section className="oral8-part" aria-label={heading}>
    <h3>{heading}</h3>
    <ul className="oral8-cards" lang="fr">{entry.items.map((item) => <li key={item.id}>{item.text ?? item.title}</li>)}</ul>
  </section>
  // Once chosen, the exam shows only the chosen one; while preparing, both stay to compare.
  const items = choosing && entry.chosen && phase === 'exam' ? entry.items.filter((item) => item.id === entry.chosen) : entry.items
  const canChange = choosing && !disabled && (!entry.chosen || !choiceLocked)
  return <section className="oral8-part" aria-label={heading}>
    <h3>{heading}{choosing && !entry.chosen && <span> · 选 1 个</span>}</h3>
    {part.note && <p className="note3">{part.note}</p>}
    {items.map((item) => <div key={item.id} className="oral8-item" data-chosen={entry.chosen === item.id || undefined}>
      <ItemText item={item} />
      <div className="row3">
        {choosing && (entry.chosen === item.id ? <span className="oral8-mark">已选</span>
          : canChange && <button type="button" className="btn3 small" onClick={() => onChoose(item.id)} aria-label={`选这个：${item.title ?? item.text?.slice(0, 40) ?? ''}`}>选这个</button>)}
        {item.pages?.[0] && onShowPage && <button type="button" className="btn3 quiet small" onClick={() => onShowPage(item.pages![0])}>看原页</button>}
      </div>
    </div>)}
  </section>
}

function ItemText({ item }: { item: OralDrawItem }) {
  return <>{item.title && <p className="oral8-title" lang="fr">{item.title}</p>}{item.text && <p lang="fr">{item.text}</p>}{item.role && <p className="oral8-role" lang="fr">{item.role}</p>}</>
}
