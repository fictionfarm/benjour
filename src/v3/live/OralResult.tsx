import type { ReactNode } from 'react'
import type { AudioAnalysis, DebateStructure } from '../learn/types'
import './live9.css'

export interface ResultCriterion { nameFr: string; nameZh: string; points: number; maxPoints: number; reasonZh: string }
export interface ResultGroup { title?: string; criteria: ResultCriterion[]; adviceZh?: string }

const figure = (value: number) => Number.isInteger(value) ? String(value) : value.toFixed(1)

/** A reason with its quotations (「…」 or « … ») as buttons: a click shows where the words were said. */
function Reason({ text, onQuote }: { text: string; onQuote?: (quote: string) => void }) {
  if (!onQuote) return <>{text}</>
  const out: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(/「([^」]{2,})」|«\s*([^»]{2,}?)\s*»/gu)) {
    const quote = match[1] ?? match[2]
    out.push(text.slice(last, match.index), <button key={match.index} type="button" className="live9-quote" lang="fr" onClick={() => onQuote(quote)}>{quote}</button>)
    last = match.index + match[0].length
  }
  out.push(text.slice(last))
  return <>{out}</>
}

function Quote({ text, onQuote }: { text: string; onQuote?: (quote: string) => void }) {
  return onQuote ? <button type="button" className="live9-quote" lang="fr" onClick={() => onQuote(text)}>{text}</button> : <span className="live9-quote" lang="fr">{text}</span>
}

/** The structure of what was said: the live examiner's result and the structure check of a recorded statement show it alike. */
export function StructureSection({ structure, onQuote }: { structure: DebateStructure; onQuote?: (quote: string) => void }) {
  return <section className="live9-section" aria-label="结构">
    <h3>结构</h3>
    <dl className="live9-structure">
      <div><dt>立场</dt><dd data-ok={structure.position || undefined}>{structure.position ? '已表明' : '还没有明确表明'}{structure.positionFr && <Quote text={structure.positionFr} onQuote={onQuote} />}</dd></div>
      <div><dt>论点</dt><dd>{structure.arguments.length ? <ol>{structure.arguments.map((argument, index) => <li key={index}>
        <span>{argument.summaryZh}</span><span className="live9-flag" data-ok={argument.hasExample || undefined}>{argument.hasExample ? '有例子' : '还没有例子'}</span>
        {argument.evidenceFr && <Quote text={argument.evidenceFr} onQuote={onQuote} />}
      </li>)}</ol> : '还没有明确的论点'}</dd></div>
      <div><dt>结论</dt><dd data-ok={structure.conclusion || undefined}>{structure.conclusion ? '有' : '还没有'}</dd></div>
      <div><dt>衔接词</dt><dd>{structure.connecteurs.length ? <span lang="fr">{structure.connecteurs.join(' · ')}</span> : '还没有'}</dd></div>
      <div><dt>最该补</dt><dd>{structure.adviceZh}</dd></div>
    </dl>
  </section>
}

/** What was heard in the recording: four figures in a row, then the pronunciation issues. */
export function SpeechSection({ speech, onQuote }: { speech: AudioAnalysis; onQuote?: (quote: string) => void }) {
  const pauses = speech.pauses
  return <section className="live9-section" aria-label="发音与流利度">
    <h3>发音与流利度</h3>
    <dl className="live9-metrics">
      <div><dt>语速</dt><dd>{speech.wordsPerMinute !== null ? <>{speech.wordsPerMinute}<small> 词/分</small></> : '—'}</dd></div>
      <div><dt>明显停顿</dt><dd>{pauses?.count !== null && pauses?.count !== undefined ? <>{pauses.count}<small> 次</small></> : '—'}</dd></div>
      <div><dt>最长停顿</dt><dd>{pauses?.longestSeconds !== null && pauses?.longestSeconds !== undefined ? <>{pauses.longestSeconds.toFixed(1)}<small> 秒</small></> : '—'}</dd></div>
      <div><dt>填充词</dt><dd className="live9-fillers">{pauses ? (pauses.fillers.length ? <span lang="fr">{pauses.fillers.join(' · ')}</span> : '无') : '—'}</dd></div>
    </dl>
    {speech.pronunciation.length > 0 ? <ol className="live9-issues" aria-label="发音问题">
      {speech.pronunciation.map((item, index) => <li key={`${item.word}-${index}`}>
        <p><Quote text={item.word} onQuote={onQuote} /><span>听到 <span lang="fr">{item.heard}</span> → 应为 <span lang="fr">{item.expected}</span></span></p>
        {item.noteZh && <p className="live9-meta">{item.noteZh}</p>}
      </li>)}
    </ol> : <p className="live9-meta">没有发现明显影响理解的发音问题。</p>}
    {speech.suggestionsZh.length > 0 && <ul className="live9-tips" aria-label="练习建议">{speech.suggestionsZh.map((tip, index) => <li key={index}>{tip}</li>)}</ul>}
  </section>
}

/**
 * The one result after speaking: the total and a sentence, the rubric's items (each a line with its score and a thin
 * bar; the reason opens on a click), the structure, then pronunciation and fluency. One panel with small headings.
 * A quotation or a pronunciation issue calls `onQuote`, which shows where it was said in the conversation.
 */
export function OralResult({ label = '考官评分结果', total, summary, groups = [], structure, speech, onQuote, children }: {
  label?: string
  total?: { points: number; maxPoints: number }
  summary?: string
  groups?: ResultGroup[]
  structure?: DebateStructure | null
  speech?: AudioAnalysis | null
  onQuote?: (quote: string) => void
  children?: ReactNode
}) {
  return <div className="live9-result" role="group" aria-label={label}>
    {total && <p className="live9-total"><strong>{figure(total.points)}</strong><span> / {figure(total.maxPoints)}</span></p>}
    {summary && <p className="live9-summary">{summary}</p>}
    {groups.some((group) => group.criteria.length) && <section className="live9-section" aria-label="评分项">
      <h3>评分项</h3>
      {groups.map((group, at) => <div key={at} className="live9-group" role={group.title ? 'group' : undefined} aria-label={group.title}>
        {group.title && <h4>{group.title}<span>{figure(group.criteria.reduce((sum, item) => sum + item.points, 0))} / {figure(group.criteria.reduce((sum, item) => sum + item.maxPoints, 0))}</span></h4>}
        <ul className="live9-criteria">{group.criteria.map((item, index) => <li key={index}><details>
          <summary>
            <span className="live9-criterion"><span>{item.nameZh}</span><span lang="fr">{item.nameFr}</span></span>
            <span className="live9-points">{figure(item.points)}<small> / {figure(item.maxPoints)}</small></span>
            <span className="live9-bar" aria-hidden="true"><span style={{ width: `${item.maxPoints ? item.points / item.maxPoints * 100 : 0}%` }} /></span>
            <span className="live9-preview">{item.reasonZh}</span>
          </summary>
          <p className="live9-reason"><Reason text={item.reasonZh} onQuote={onQuote} /></p>
        </details></li>)}</ul>
        {group.title && group.adviceZh && <p className="live9-meta">{group.adviceZh}</p>}
      </div>)}
    </section>}
    {structure && <StructureSection structure={structure} onQuote={onQuote} />}
    {speech && <SpeechSection speech={speech} onQuote={onQuote} />}
    {children}
  </div>
}
