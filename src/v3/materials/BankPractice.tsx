import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CodexRetired } from '../ai/CodexRetired'
import { generationServiceName, useGenerationService } from '../learn/generationService'
import { readBankSet, submitBankAnswer, type BankQuestion, type BankResult, type BankSet, type BankSetSummary } from './bank'
import './materials.css'

const typeLabels = { choice: '选择', trueFalse: '判断并抄原句', open: '开放题', dictation: '听写' }
const points = (value: number) => `${value} 分`
const describe = (set: BankSetSummary) => [set.counts.choice && `选择 ${set.counts.choice}`, set.counts.trueFalse && `判断 ${set.counts.trueFalse}`,
  set.counts.open && `开放 ${set.counts.open}`, set.counts.dictation && `听写 ${set.counts.dictation}`].filter(Boolean).join(' · ')

/**
 * 预先出好的题（题库）。读题和选择、判断、听写的比对都在本机完成，不调用模型；
 * 只有开放题在提交后把题目、得分要点和回答发给设置里选的服务批改。
 */
export function BankPractice({ sets }: { sets: BankSetSummary[] }) {
  const [chosen, setChosen] = useState(sets[0]?.id)
  const summary = sets.find((entry) => entry.id === chosen) ?? sets[0]
  if (!summary) return null
  return <div className="material5-scroll" tabIndex={0} aria-label="题库练习内容">
    {sets.length > 1 && <label className="note3">题组 <select value={summary.id} onChange={(event) => setChosen(event.target.value)}>
      {sets.map((entry) => <option key={entry.id} value={entry.id}>{entry.titleZh ?? entry.id} · {entry.level}</option>)}</select></label>}
    <p className="note3">预先出好的题 · 题型和题量参照 DELF/DALF {summary.level} · {describe(summary)} · 共 {points(summary.points)}</p>
    <BankLoader key={`${summary.material.kind}/${summary.material.id}/${summary.id}`} summary={summary} />
  </div>
}

function BankLoader({ summary }: { summary: BankSetSummary }) {
  const [set, setSet] = useState<BankSet>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    readBankSet(summary.material.kind, summary.material.id, summary.id, controller.signal).then(setSet)
      .catch((reason: unknown) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '题目读取失败。') })
    return () => controller.abort()
  }, [summary])
  if (error) return <p role="alert" className="error3">{error}</p>
  return set ? <BankRound set={set} /> : <p role="status">正在读取题目…</p>
}

function BankRound({ set }: { set: BankSet }) {
  const [sessionId, setSessionId] = useState(() => `bq-${crypto.randomUUID()}`)
  const [index, setIndex] = useState(0)
  const [done, setDone] = useState<BankResult[]>([])
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (index === set.questions.length) heading.current?.focus() }, [index, set.questions.length])
  if (index === set.questions.length) {
    const got = done.reduce((sum, entry) => sum + entry.record.grading.score, 0)
    return <div><h3 ref={heading} tabIndex={-1}>本组小结</h3>
      <p>得分 {got} / {set.points}</p>
      <ul className="bank5-summary">{set.questions.map((question, order) => <li key={question.id}>{order + 1}. {typeLabels[question.type]} · {done[order]?.record.grading.score ?? 0} / {question.points}</li>)}</ul>
      <p role="status">{done.length} 条作答记录已保存在本机。</p>
      <button type="button" className="btn3" onClick={() => { setSessionId(`bq-${crypto.randomUUID()}`); setDone([]); setIndex(0) }}>重新作答</button>
    </div>
  }
  const question = set.questions[index]
  return <>
    {set.modality === 'listening' && set.audio && <div className="bank5-listen"><p className="note3">先听整段录音再答题，可以重听。答题时看不到文稿。</p>
      <audio className="bank5-audio" controls preload="none" src={set.audio.src} aria-label="整段录音" /></div>}
    <BankTurn key={`${sessionId}:${question.id}`} set={set} question={question} index={index} sessionId={sessionId}
    onNext={(result) => { setDone([...done, result]); setIndex(index + 1) }} />
  </>
}

function BankTurn({ set, question, index, sessionId, onNext }: { set: BankSet; question: BankQuestion; index: number; sessionId: string; onNext: (result: BankResult) => void }) {
  const service = useGenerationService(), retired = service === 'codex'
  const [choice, setChoice] = useState('')
  const [verdict, setVerdict] = useState('')
  const [text, setText] = useState('')
  const [result, setResult] = useState<BankResult>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const title = useRef<HTMLHeadingElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  useEffect(() => { title.current?.focus({ preventScroll: true }) }, [])
  useEffect(() => { if (result) next.current?.focus({ preventScroll: true }) }, [result])
  const open = question.type === 'open'
  const answer = question.type === 'choice' ? choice : question.type === 'trueFalse' ? (verdict && text.trim() ? JSON.stringify({ verdict: verdict === 'vrai', quote: text }) : '') : text.trim() ? text : ''
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!answer || busy || result || open && retired) return
    setBusy(true); setError('')
    try { setResult(await submitBankAnswer(set, question.id, sessionId, answer)) }
    catch (reason) { setError(reason instanceof Error ? reason.message : '提交失败，请重试。') }
    finally { setBusy(false) }
  }
  const locked = busy || Boolean(result)
  const audio = question.type === 'dictation' && set.audio ? `${set.audio.src}${question.audio ? `#t=${question.audio.start},${question.audio.end}` : ''}` : undefined
  return <div className="material5-turn">
    <p className="note3">{index + 1} / {set.questions.length} · {typeLabels[question.type]}{open ? question.length === 'long' ? '（长答）' : '（短答）' : ''} · {points(question.points)}</p>
    {question.type === 'trueFalse' && <p className="note3">Vrai ou faux ? 判断后抄出原文里支持你判断的句子，两样都对才得分。（DELF 2020 年改版前的题型）</p>}
    <h3 ref={title} tabIndex={-1} lang="fr">{question.promptFr}</h3>
    <form onSubmit={(event) => void submit(event)}>
      {question.type === 'choice' && <fieldset disabled={locked} aria-label="选择答案">{question.options.map((option, order) =>
        <label className={`material5-option${result?.solution.answer === order ? ' is-correct' : ''}`} key={order}>
          <input type="radio" name={question.id} value={order} checked={choice === String(order)} onChange={(event) => setChoice(event.target.value)} required />
          <span lang={/\p{Script=Han}/u.test(option) ? 'zh' : 'fr'}>{option}</span></label>)}</fieldset>}
      {question.type === 'trueFalse' && <>
        <fieldset disabled={locked} aria-label="判断对错" className="bank5-verdict">{(['vrai', 'faux'] as const).map((value) =>
          <label className={`material5-option${result && result.solution.answer === (value === 'vrai') ? ' is-correct' : ''}`} key={value}>
            <input type="radio" name={question.id} value={value} checked={verdict === value} onChange={() => setVerdict(value)} required /><span lang="fr">{value === 'vrai' ? 'Vrai' : 'Faux'}</span></label>)}</fieldset>
        <label>抄出原文里的依据<textarea lang="fr" maxLength={1200} value={text} disabled={locked} onChange={(event) => setText(event.target.value)} required /></label></>}
      {open && <label>{question.length === 'long' ? '用自己的话回答' : '你的回答'}<textarea lang="fr" maxLength={6000} className={question.length === 'long' ? 'bank5-long' : undefined} value={text} disabled={locked} onChange={(event) => setText(event.target.value)} required /></label>}
      {question.type === 'dictation' && <>
        {audio ? <audio className="bank5-audio" controls preload="none" src={audio} aria-label="听写录音" /> : <p className="note3">在上方播放这段录音，再写下听到的内容。</p>}
        <label>写下你听到的内容<textarea lang="fr" maxLength={6000} className="bank5-long" spellCheck={false} autoCorrect="off" autoCapitalize="off" value={text} disabled={locked} onChange={(event) => setText(event.target.value)} required /></label></>}
      {open && !result && (retired ? <CodexRetired then="可以批改开放题" /> : <p className="note3">提交后，这道题的题目、得分要点和你的回答会发给 {generationServiceName(service)} 批改。</p>)}
      {!result && <button className="btn3 primary" type="submit" data-motion-busy={busy} disabled={busy || open && retired}>{busy ? open ? '正在批改…' : '正在保存…' : open ? '提交批改' : '确认答案'}</button>}
    </form>
    {error && <p role="alert" className="error3">{error}</p>}
    {result && <BankFeedback question={question} result={result} />}
    {result && <button ref={next} type="button" className="btn3 primary" onClick={() => onNext(result)}>{index + 1 === set.questions.length ? '查看小结' : '下一题'}</button>}
  </div>
}

function BankFeedback({ question, result }: { question: BankQuestion; result: BankResult }) {
  const { record: { grading }, solution } = result
  const quotes = solution.justifications ?? solution.evidence ?? []
  return <div className="material5-feedback">
    <p role="status">{'correct' in grading ? grading.correct ? '✓ 答对了' : question.type === 'trueFalse'
      ? `× 没有得分：判断${grading.verdictCorrect ? '对了' : '错了'}，原句${grading.quoteMatched ? '抄对了' : '没有对上'}`
      : '× 这题答错了' : `得分 ${grading.score} / ${question.points}`}</p>
    {'words' in grading && <>
      <p className="note3">写对 {grading.counts.ok} / {grading.counts.total} 词{grading.counts.accent ? ` · 重音有误 ${grading.counts.accent}` : ''}{grading.counts.missing ? ` · 漏写 ${grading.counts.missing}` : ''}{grading.counts.extra ? ` · 多写 ${grading.counts.extra}` : ''}</p>
      <p lang="fr" className="bank5-diff" aria-label="逐词对照">{grading.words.map((word, order) => <span key={order} data-op={word.op} title={word.op === 'accent' ? `你写的是 ${word.written}` : word.op === 'missing' ? '漏写' : word.op === 'extra' ? '多写' : undefined}>{word.expected ?? word.written} </span>)}</p>
      <p lang="fr">{solution.transcript}</p></>}
    {'keyPoints' in grading && <>
      <ul className="bank5-points" aria-label="得分要点">{solution.keyPoints?.map((point, order) => <li key={order} data-met={grading.keyPoints[order]}><span aria-hidden="true">{grading.keyPoints[order] ? '✓' : '×'}</span> <span lang="fr">{point}</span></li>)}</ul>
      <p>{grading.feedbackZh}</p>{grading.languageZh && <p>{grading.languageZh}</p>}
      <p className="note3">由 {generationServiceName(grading.service)} 批改</p>
      <p className="note3">参考答案</p><p lang="fr">{solution.referenceAnswer}</p></>}
    {quotes.map((quote) => <blockquote lang="fr" key={quote}>{quote}</blockquote>)}
    <p>{solution.explanationZh}</p>
  </div>
}
