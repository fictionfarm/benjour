import { PageHead } from '../ui/PageHead'
import { SupplementalNotes } from '../notes/SupplementalNotes'
import { Workspace } from '../ui/Workspace'
import { useLearningStep } from '../shell/stepContext'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { speakingApi, type DebateLiveScene } from '../api'
import { useRecords } from '../learn/recordsContext'
import { useGenerationService } from '../learn/generationService'
import { CodexRetired } from '../ai/CodexRetired'
import { recordId } from '../learn/outbox'
import { clockLabel, durationLabel, nextSpeakingDocument, SPEAKING_DOCUMENTS, SPEAKING_SECONDS, type SpeakingDocument } from '../learn/speaking'
import type { AudioAnalysis, DebateResult, DebateReview, LearnRecords } from '../learn/types'
import { AudioAnalysisPanel } from '../speaking/AudioAnalysisPanel'
import { useAudioAnalysisStatus } from '../speaking/useAudioAnalysisStatus'
import { ExaminerQuestion } from '../speaking/ExaminerQuestion'
import { RecordingTurn } from '../speaking/RecordingTurn'
import type { TimedTake } from '../speaking/useTimedRecording'
import { useActivity } from '../learn/activity'
import { unitPrompt } from '../learn/mainline'
import { MaterialPromptLoader } from '../materials/MaterialPromptLoader'
import { MaterialPromptSaved } from '../ui/MaterialPromptSaved'
import { materialReturnPath } from '../materials/returnPath'
import type { MaterialPromptItem } from '../materials/types'
import { ToolbarLead } from '../shell/toolbarSlots'
import { useOralExaminerService } from '../exams/oralExaminer'
import type { LiveTurn } from '../exams/liveSession'
import { liveDialogueText } from '../live/useLiveConversation'
import { LiveDebate } from '../speaking/LiveDebate'
import { OralResult } from '../live/OralResult'
import { LiveStage } from '../live/LiveStage'
import { LiveTranscript, type LiveTranscriptHandle } from '../live/LiveTranscript'
import { RecordingPlayButton } from '../speaking/RecordingPlayButton'
import './drills7.css'
import './drill8.css'

export function SpeakingPage() {
  const { ready: activityReady } = useActivity()
  const { records, error } = useRecords()
  const [params] = useSearchParams()
  if (error) return <div className="page3"><p className="error3">{error}</p></div>
  if (!records || !activityReady) return <div className="page3"><p className="note3">正在准备答辩…</p></div>
  if (params.has('prompt')) return <MaterialPromptLoader key={params.get('prompt')} id={params.get('prompt')!} kind="speaking" back={params.get('back')}>
    {(prompt) => <SpeakingRunner records={records} today={false} materialPrompt={prompt} />}
  </MaterialPromptLoader>
  return <SpeakingRunner key={params.toString()} records={records} today={params.get('mode') === 'today'} />
}

function PreparationTimer() {
  const [visible, setVisible] = useState(false)
  const [started, setStarted] = useState<number>()
  const [remaining, setRemaining] = useState(60)
  useEffect(() => {
    if (started === undefined) return
    const tick = () => setRemaining(Math.max(0, Math.ceil(60 - (performance.now() - started) / 1000)))
    const timer = window.setInterval(tick, 100)
    return () => window.clearInterval(timer)
  }, [started])
  return <div className="speaking3-preparation">
    <p className="row3"><button type="button" className="btn3 quiet" aria-expanded={visible} onClick={() => setVisible(!visible)}>{visible ? '隐藏准备计时' : '显示 1 分钟准备计时'}</button>
      {visible && <><span role="timer" aria-label="准备倒计时" className="fluency3-timer">{clockLabel(remaining)}</span><button type="button" className="btn3" onClick={() => { setRemaining(60); setStarted(performance.now()) }}>{started === undefined ? '开始准备' : '重新计时'}</button></>}</p>
    <p className="note3" role="status">{visible && remaining === 0 ? '准备时间到' : ''}</p>
  </div>
}

function SpeakingRunner({ records, today, materialPrompt }: { records: LearnRecords; today: boolean; materialPrompt?: MaterialPromptItem }) {
  const { recordSpeaking } = useRecords()
  const activity = useActivity()
  const navigate = useNavigate(), [params] = useSearchParams()
  const [doc, setDoc] = useState<SpeakingDocument | undefined>(() => {
    if (materialPrompt) return { id: materialPrompt.id, level: materialPrompt.level, titleFr: materialPrompt.material.label,
      textFr: materialPrompt.evidence.join('\n'), questionFr: materialPrompt.questionFr, questionZh: materialPrompt.explanationZh, anglesZh: materialPrompt.anglesZh }
    const prompt = today || activity.context.sourceRef ? unitPrompt(activity.bookId, activity.unit) : undefined
    if (prompt) return { id: activity.task?.itemId ?? `mainline-${activity.bookId}-${activity.unit}-speak`, level: activity.level, titleFr: `Unité ${activity.unit}`, textFr: prompt.speak, questionFr: prompt.speak, questionZh: prompt.speakZh ? `${prompt.speakZh}用本单元学过的表达说一次。` : '用本单元学过的表达说一次。', anglesZh: [] }
    return SPEAKING_DOCUMENTS.find((d) => d.id === activity.task?.itemId) ?? nextSpeakingDocument(records.speaking, today ? SPEAKING_DOCUMENTS.filter((d) => d.level === activity.level) : SPEAKING_DOCUMENTS) ?? (today ? undefined : SPEAKING_DOCUMENTS[0])
  })
  // The live examiner is told which material this is; the server looks the text up itself (server/speakingLive.mjs):
  // the app's own documents, mainline prompts, and a material prompt's question with the sentences it rests on.
  const [mainline] = useState(() => !materialPrompt && (today || activity.context.sourceRef) && unitPrompt(activity.bookId, activity.unit) ? { bookId: activity.bookId, unit: String(activity.unit) } : undefined)
  const liveScene: DebateLiveScene | undefined = !doc ? undefined : materialPrompt ? { promptId: materialPrompt.id }
    : mainline ? { ...mainline, level: activity.level } : SPEAKING_DOCUMENTS.some((item) => item.id === doc.id) ? { documentId: doc.id } : undefined
  const [stage, setStage] = useState<'material' | 'statement' | 'structure' | 'followup' | 'summary'>('material')
  const [sessionId] = useState(() => `s-${today ? 'today' : 'practice'}-${crypto.randomUUID()}`)
  const [statement, setStatement] = useState<TimedTake>()
  const [statementTyped, setStatementTyped] = useState(false)
  const [statementAnalysis, setStatementAnalysis] = useState<AudioAnalysis>()
  const [transcript, setTranscript] = useState('')
  const [result, setResult] = useState<DebateResult>()
  const [question, setQuestion] = useState(0)
  const [answers, setAnswers] = useState<{ take?: TimedTake; text: string; typed?: boolean; audioAnalysis?: AudioAnalysis }[]>([{ text: '' }, { text: '' }])
  const [active, setActive] = useState(false)
  // 设置 › 语音与朗读 › 口语考官 = Google: the statement and the follow-ups are one conversation with the live examiner.
  // A typed statement stays as before; with 只录音 nothing here changes.
  const examinerService = useOralExaminerService()
  const liveMode = examinerService === 'google' && !statementTyped && Boolean(liveScene)
  const [liveTurns, setLiveTurns] = useState<LiveTurn[]>()
  const [liveReview, setLiveReview] = useState<DebateReview>()
  const [pending, setPending] = useState(false)
  // The structure check and follow-ups use the service saved in 设置; Codex, chosen before, is no longer offered.
  const retired = useGenerationService() === 'codex'
  const hasRecordedAudio = Boolean((!statementTyped && statement?.audio) || answers.some((answer) => !answer.typed && Boolean(answer.take?.audio)))
  const audioStatus = useAudioAnalysisStatus(hasRecordedAudio)
  // The record's clientId: 重试保存 after the queue already saved it is answered with the stored row, not written twice.
  const [clientId] = useState(recordId)
  const [error, setError] = useState<string>()
  const [saveFailed, setSaveFailed] = useState(false)
  const [saved, setSaved] = useState(false)
  useLearningStep(stage === 'summary' || saved ? undefined : { title: '口语答辩', progress: ({ material: '准备陈述', statement: liveMode ? (liveTurns ? '考官评分' : '和考官对话') : '陈述与转写', structure: '结构检查', followup: `追问 ${question + 1} / 2` })[stage], skill: '口语' })
  const request = useRef<AbortController | undefined>(undefined)
  const examiner = useRef<{ stop: () => void } | null>(null)
  const locked = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null), said = useRef<LiveTranscriptHandle>(null)
  const back = materialPrompt ? materialReturnPath(materialPrompt.returnTo) : today ? '/' : '/practice/output'
  const speakingLevel = materialPrompt?.level ?? activity.level
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (stage === 'statement' && statementTyped) document.getElementById('speaking-transcript')?.focus()
    else heading.current?.focus()
    document.getElementById('main-content')?.scrollTo({ top: 0 })
  }, [stage, question, statementTyped])
  const typeStatement = () => {
    setStatementTyped(true); setStatement({ seconds: 0 }); setStatementAnalysis(undefined)
    setActive(false); setError(undefined); setStage('statement')
  }
  const recordedStatement = useCallback((take: TimedTake) => { setStatement(take); setStatementAnalysis(undefined); setTranscript(''); setError(undefined) }, [])
  const liveStarted = useCallback(() => { setStatement(undefined); setLiveTurns(undefined); setLiveReview(undefined); setError(undefined) }, [])
  // The learner's side as recorded: 16 kHz 16-bit mono WAVE after a 44-byte header.
  const liveTake = useCallback((turns: LiveTurn[], recording: Blob | undefined) => {
    setLiveTurns(turns); setLiveReview(undefined); setError(undefined)
    setStatement({ seconds: recording ? Math.max(0, (recording.size - 44) / 32_000) : 0 })
  }, [])
  const analyze = async () => {
    if (retired || !doc || !statement || !transcript.trim() || locked.current) return
    locked.current = true
    const controller = new AbortController()
    request.current = controller
    setPending(true); setError(undefined)
    try {
      const value = await speakingApi.debate(doc.textFr, doc.questionFr, transcript, controller.signal)
      if (!controller.signal.aborted) { setResult(value); setStage('structure') }
    } catch (reason) { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '结构检查失败，请重试。') }
    finally { locked.current = false; if (!controller.signal.aborted) setPending(false) }
  }
  // 再练一题 saves like 完成, then opens a new run: a new `n` in the address is a new runner (SpeakingPage's key).
  const finish = async (again = false) => {
    if (!statement || !doc || (statementTyped && !transcript.trim()) || locked.current) return
    locked.current = true; setPending(true); setError(undefined)
    try {
      // A live debate keeps both sides of the conversation as its transcript; its follow-ups are in that conversation.
      await recordSpeaking({ kind: 'debate', documentId: doc.id, ...(liveMode ? { live: true as const, seconds: Math.min(3600, Math.round(statement.seconds)), transcript: liveDialogueText(liveTurns ?? []).slice(0, 40_000) } : { seconds: statement.seconds, transcript }),
        // The transcription is taken as usable and no longer rated by the learner (用户 2026-12-14 定).
        recognized: null,
        // A live debate's one result: the mark, the structure and what was heard in the recording.
        structure: (liveMode ? liveReview?.structure : result?.structure) ?? null,
        ...(liveMode ? (liveReview?.speech ? { audioAnalysis: liveReview.speech } : {}) : !statementTyped && statementAnalysis ? { audioAnalysis: statementAnalysis } : {}),
        ...(liveMode && liveReview ? { score: liveReview.score } : {}),
        followUps: liveMode ? [] : (result?.followUps ?? []).flatMap((item, index) => answers[index].take || answers[index].text.trim()
          ? [{ questionFr: item.questionFr, answerTranscript: answers[index].text, ...(!answers[index].typed && answers[index].audioAnalysis ? { audioAnalysis: answers[index].audioAnalysis } : {}) }] : []), sessionId,
        ...(materialPrompt ? { sourceRef: materialPrompt.sourceRef } : activity.context), clientId })
      if (materialPrompt) setSaved(true)
      else await navigate(again ? `/speaking?${new URLSearchParams({ ...Object.fromEntries(params), n: Date.now().toString(36) })}` : back)
    } catch (reason) { setSaveFailed(true); setError(reason instanceof Error ? reason.message : '答辩记录没有保存上。') }
    finally { locked.current = false; setPending(false) }
  }
  const summary = () => { setError(undefined); setActive(false); setStage('summary') }
  if (saved && materialPrompt) return <MaterialPromptSaved prompt={materialPrompt} />
  if (!doc) return <div className="page3 rd-drill"><h1>口语答辩</h1><p>20 份答辩材料都练过了。</p><Link className="btn3" to="/speaking?mode=practice">选材料再练</Link></div>
  const subject = <>
    <p className="live9-kicker">{materialPrompt ? '材料口语' : '答辩材料'}<span className="v8-tag" data-tone="oat">{materialPrompt?.level ?? doc.level}</span><span lang="fr">{doc.titleFr}</span></p>
    <p className="live9-question" lang="fr">{doc.questionFr}</p>
    {(doc.textFr !== doc.questionFr || doc.questionZh) && <details><summary>看材料和中文</summary>
      {doc.textFr !== doc.questionFr && <p lang="fr">{doc.textFr}</p>}
      <p>{doc.questionZh}</p>{doc.anglesZh.length > 0 && <ul>{doc.anglesZh.map((angle) => <li key={angle}>{angle}</li>)}</ul>}
    </details>}
  </>
  const done = <>{!today && !materialPrompt && !activity.context.sourceRef && <button type="button" className="btn3" disabled={pending} onClick={() => void finish(true)}>再练一题</button>}
    <button type="button" className="btn3 primary" disabled={pending} onClick={() => void finish()}>{pending ? '正在保存…' : saveFailed ? '重试保存' : '完成'}</button></>
  // What was said, as one conversation: the statement, then each follow-up with its answer.
  const asked = stage === 'summary' ? result?.followUps ?? [] : []
  const saidTurns: LiveTurn[] = [...(transcript.trim() ? [{ role: 'candidate' as const, text: transcript }] : []),
    ...asked.flatMap((item, index): LiveTurn[] => [{ role: 'examiner', text: item.questionFr }, ...(answers[index].text.trim() ? [{ role: 'candidate' as const, text: answers[index].text }] : [])])]
  const takes = [
    ...(!statementTyped && statement?.audio ? [{ label: '陈述', seconds: statement.seconds as number | undefined, blob: statement.audio.playback, prompt: doc.questionFr, analysis: statementAnalysis, onAnalysis: setStatementAnalysis as (value: AudioAnalysis) => void }] : []),
    ...asked.flatMap((item, index) => !answers[index].typed && answers[index].take?.audio ? [{ label: `追问 ${index + 1} 的回答`, seconds: undefined as number | undefined, blob: answers[index].take.audio.playback, prompt: item.questionFr, analysis: answers[index].audioAnalysis,
      onAnalysis: (value: AudioAnalysis) => setAnswers((current) => current.map((answer, i) => i === index ? { ...answer, audioAnalysis: value } : answer)) }] : []),
  ]
  // Until the summary the toolbar already says 口语答辩 (useLearningStep above).
  return <div className="page3 session3 speaking3 page5-fixed rd-drill v8-page v8-drill" data-wide="">
    <PageHead title={({ material: '读材料，准备陈述', statement: liveMode ? (liveTurns ? '考官评分' : '和考官对话') : '陈述与转写', structure: '结构检查', followup: `考官追问 ${question + 1} / 2`, summary: '答辩小结' })[stage]} headingRef={heading} hideTitle />
    {/* Where the debate stands, in the toolbar: four steps, the current one named. */}
    <ToolbarLead><ol className="v8-steps" aria-label="答辩步骤">{(liveMode ? ['准备陈述', '和考官对话', '考官评分'] : ['准备陈述', '录音与转写', '考官追问', '小结']).map((name, at) => {
      const now = liveMode ? (stage === 'material' ? 0 : liveTurns && !active ? 2 : 1) : { material: 0, statement: 1, structure: 2, followup: 2, summary: 3 }[stage]
      return <li key={name} aria-current={at === now ? 'step' : undefined} data-done={at < now || undefined}><span aria-hidden="true">{at + 1}</span>{name}</li>
    })}</ol></ToolbarLead>
    <SupplementalNotes placement={`speaking:${doc.id}`} />

    {liveMode && liveScene && stage === 'statement' ? <>
      <LiveDebate scene={liveScene} disabled={pending} review={liveReview} onActivity={setActive} onStart={liveStarted} onTake={liveTake} onReview={setLiveReview}
        subject={subject} actions={done} />
      {error && <p className="error3" role="alert">{error}</p>}
    </> : (stage === 'structure' || stage === 'summary') && statement ? <>
      {/* The statement and the follow-ups on the left as one conversation; the structure and the recordings on the right. */}
      <LiveStage subject={subject}
        transcript={<LiveTranscript ref={said} turns={saidTurns} empty={statementTyped ? '没有输入陈述。' : '没有转写出文字。'} />}
        panel={<>
          {result ? <OralResult label="结构检查结果" structure={result.structure} onQuote={(quote) => { said.current?.show(quote) }} /> : <p className="live9-meta">这次没有做结构检查。</p>}
          {stage === 'summary' && takes.length > 0 && <section className="live9-result speak9-takes" aria-label="录音">
            <div className="live9-section"><h3>录音</h3>
              <ul>{takes.map((take) => <li key={take.label}>
                <p className="retell8-round"><RecordingPlayButton blob={take.blob} label={`回放${take.label}`} /><span>{take.label}{take.seconds !== undefined && ` · ${durationLabel(take.seconds)}`}</span></p>
                <AudioAnalysisPanel blob={take.blob} mode="speaking" prompt={take.prompt} analysis={take.analysis} onAnalysis={take.onAnalysis} label={take.label} disabled={pending} status={audioStatus} note={false} />
              </li>)}</ul>
            </div>
          </section>}
          {error && <p className="error3" role="alert">{error}</p>}
        </>}
        note={[result && '结构检查由 DeepSeek 生成，可能有错', stage === 'summary' && takes.length > 0 && '录音离开本页即删，点「分析录音」才发给 Google'].filter(Boolean).join(' · ') || undefined}
        actions={stage === 'structure' ? <><span className="live9-spacer" /><button type="button" className="btn3 quiet" onClick={summary}>跳过追问</button><button type="button" className="btn3 primary" onClick={() => setStage('followup')}>开始第一个追问</button></>
          : <><span className="live9-spacer" />{done}</>} />
    </> : <Workspace label="口语工作区" asideLabel="材料与提示" aside={<><p className="v8-zone-title">{materialPrompt ? '材料口语' : '答辩材料'}<span className="v8-tag" data-tone="oat">{materialPrompt?.level ?? doc.level}</span></p><h2 lang="fr">{doc.titleFr}</h2>{materialPrompt && <p className="note3">主题依据 · {materialPrompt.accuracy === 'ocr' ? '识别文字，待核对' : '已核对原文'}</p>}<p className="speaking3-text" lang="fr">{doc.textFr}</p>      <details onKeyDown={(event) => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus() } }}>
        <summary>看中文</summary><p>{doc.questionZh}</p><ul>{doc.anglesZh.map((angle) => <li key={angle}>{angle}</li>)}</ul>
      </details>
</>} footer={<>
      {stage === 'material' && <><p className="row3"><button type="button" className="btn3 primary" onClick={() => setStage('statement')}>准备好了，开始陈述</button><button type="button" className="btn3 quiet" onClick={typeStatement}>直接输入陈述</button></p></>}
      {stage === 'statement' && statement && !active && <>{retired && <CodexRetired then="可以检查结构和追问" />}<p className="row3">{!retired && <button type="button" className="btn3 primary" disabled={pending || !transcript.trim()} onClick={() => void analyze()}>{pending ? '正在检查结构…' : error ? '重试结构检查' : '检查结构，开始追问'}</button>}
          <button type="button" className="btn3 quiet" disabled={pending || (statementTyped && !transcript.trim())} onClick={summary}>直接看小结</button></p></>}
      {stage === 'followup' && result && <>      {(answers[question].take || answers[question].text.trim()) && !active && <p className="row3"><button type="button" className="btn3 primary" onClick={() => { if (question + 1 < result.followUps.length) setQuestion(question + 1); else summary() }}>{question + 1 < result.followUps.length ? '确认回答，下一问' : '确认回答，看小结'}</button></p>}
      {!active && <p><button type="button" className="btn3 quiet" onClick={summary}>结束追问，看小结</button></p>}
</>}
    </>}>
    {stage === 'material' && <>
      {!materialPrompt && !today && !activity.context.sourceRef && <label className="speaking3-select">选择答辩材料<select value={doc.id} onChange={(event) => setDoc(SPEAKING_DOCUMENTS.find((item) => item.id === event.target.value))}>
        {SPEAKING_DOCUMENTS.map((item) => <option key={item.id} value={item.id}>{item.level} · {item.titleFr}</option>)}
      </select></label>}
      <p className="prompt3" lang="fr">{doc.questionFr}</p>
      <p>{materialPrompt ? `围绕这个问题说 ${SPEAKING_SECONDS[speakingLevel]} 秒，不需要复述原文。` : doc.level === 'A1' || doc.level === 'A2' ? `准备好本单元的表达，说 ${SPEAKING_SECONDS[activity.level]} 秒。` : '先想一分钟：立场、两个论点、一个例子、一个结论。'}</p>
      <PreparationTimer />

    </>}
    {stage === 'statement' && <>
      <p className="speaking3-text" lang="fr">{doc.questionFr}</p>
      <RecordingTurn typed={statementTyped} onType={typeStatement} inputLabel="直接输入陈述" disabled={pending} label="陈述" maximum={Math.max(180, SPEAKING_SECONDS[speakingLevel])} target={SPEAKING_SECONDS[speakingLevel]} take={statement} onTake={recordedStatement}
        transcript={transcript} onTranscript={setTranscript} onActivity={setActive} />
      {statement && !active && <>
        {!statementTyped && statement.audio && <AudioAnalysisPanel blob={statement.audio.playback} mode="speaking" prompt={doc.questionFr}
          analysis={statementAnalysis} onAnalysis={setStatementAnalysis} disabled={pending} status={audioStatus} />}
        {!retired && <p className="note3">{`检查结构会把${materialPrompt ? '主题依据' : '材料'}、问题和陈述文字发给 DeepSeek`}</p>}
      </>}
    </>}
    {stage === 'followup' && result && <>
      <ExaminerQuestion ref={examiner} key={`question-${question}`} text={result.followUps[question].questionFr} recording={active} />
      <p className="note3">{result.followUps[question].whyZh}</p>
      <RecordingTurn typed={Boolean(answers[question].typed)} inputLabel="直接输入回答" onType={() => {
        setAnswers((current) => current.map((answer, index) => index === question ? { text: answer.text, typed: true } : answer)); setActive(false)
      }} beforeStart={() => examiner.current?.stop()} key={`answer-${question}`} label={`追问 ${question + 1} 的回答`} maximum={60} take={answers[question].take}
        onTake={(take) => setAnswers((current) => current.map((answer, index) => index === question ? { take, text: '' } : answer))}
        transcript={answers[question].text} onTranscript={(text) => setAnswers((current) => current.map((answer, index) => index === question ? { ...answer, text } : answer))}
        onActivity={setActive} />
      {!answers[question].typed && answers[question].take?.audio && !active && <AudioAnalysisPanel blob={answers[question].take.audio.playback} mode="speaking"
        prompt={result.followUps[question].questionFr} analysis={answers[question].audioAnalysis}
        onAnalysis={(value) => setAnswers((current) => current.map((answer, index) => index === question ? { ...answer, audioAnalysis: value } : answer))}
        disabled={pending} status={audioStatus} />}
    </>}
    {error && <p className="error3" role="alert">{error}</p>}
    </Workspace>}
  </div>
}
