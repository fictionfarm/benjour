import { randomUUID } from 'node:crypto'
import { createLearnStore } from '../learn.mjs'
import { generationServiceOf } from '../generationPreferences.mjs'
import { transcribeSpeech } from '../speaking.mjs'
import { ExamError, gradingItems } from './content.mjs'
import { runExamAI } from './ai.mjs'
import { saveExamRecording, recordingForTranscription } from './recording.mjs'
import { cleanLiveTurns, createLiveExaminerToken, examInstruction, LiveExaminerError, livePlan, liveTranscriptText } from '../liveExaminer.mjs'
import { oralScene, readOralDraw } from './oral-draw.mjs'
import { analyzeLongRecording } from '../audioAnalysisLong.mjs'
import { AudioAnalysisError } from '../audioAnalysis.mjs'
import { mockDurations } from './mock-rules.mjs'
import { LIVE_EXAMINER_MODEL, oralExaminerServiceOf } from '../voicePreferences.mjs'
import { levelCriteria, OralScoringError, scoreOral } from '../oralScoring.mjs'

export function productionResult(history, activityId) {
  const local = history.filter((e) => e.activityId === activityId)
  return { estimate: local.findLast((e) => e.type === 'ai-estimated') ?? null,
    transcription: local.findLast((e) => e.type === 'oral-transcribed') ?? null,
    oralFeedback: local.findLast((e) => e.type === 'oral-feedback') ?? null,
    audioAnalysis: local.findLast((e) => e.type === 'oral-audio-analysed') ?? null,
    oralScore: local.findLast((e) => e.type === 'oral-scored') ?? null }
}
export function confirmedCriteria(input, history, result) {
  if (input.estimateId === undefined && input.criterionPoints === undefined) return null
  // A writing estimate, or the examiner's mark of a live oral (oral-scored, its scoreId): the learner's own figures replace it item by item.
  const oral = result.started.section === 'po'
  const estimate = history.find((e) => e.activityId === result.started.activityId && (oral ? e.type === 'oral-scored' && e.scoreId === input.estimateId : e.type === 'ai-estimated' && e.estimateId === input.estimateId))
  const exercise = estimate?.exercises.find((e) => e.itemId === input.itemId)
  if (!exercise || !Array.isArray(input.criterionPoints) || input.criterionPoints.length !== exercise.criteria.length) throw new ExamError('估分明细与练习不一致，请重新估分。')
  const criteria = exercise.criteria.map((c, i) => {
    const points = input.criterionPoints[i]
    if (!Number.isFinite(points) || points < 0 || points > c.maxPoints || !Number.isInteger(points * 2)) throw new ExamError('自评分须为 0 到满分之间的 0.5 分档位。')
    return { ...c, estimatedPoints: c.points, points }
  })
  return { criteria, estimateId: oral ? estimate.scoreId : estimate.estimateId, points: criteria.reduce((n, c) => n + c.points, 0) }
}
export function createProductionActions({ directory, content, context, save, serial, base, recording, aiOptions = {}, transcribe = transcribeSpeech, liveToken = createLiveExaminerToken, analyzeLong = analyzeLongRecording, score = scoreOral }) {
  // Pieces of a long recording already analysed, kept while the server runs so a retry does not send them again.
  const analysed = new Map()
  async function submitted(id, code) {
    const ctx = await context(id)
    if (ctx.started.section !== code || !ctx.result.submitted) throw new ExamError('请先完成并交本项。')
    if (ctx.started.mockId && ctx.history.filter((e) => e.mockId === ctx.started.mockId && e.type === 'section-submitted').length !== 4) throw new ExamError('请完成四项后再使用 AI 或转写。', 409)
    return ctx
  }
  // The live examiner (server/liveExaminer.mjs) works inside the oral exam itself, for a practice or a mock alike.
  async function oralLive(id) {
    const ctx = await context(id)
    if (ctx.started.section !== 'po' || !ctx.history.some((e) => e.activityId === id && e.type === 'oral-exam-started')) throw new ExamError('请在口语考试段和考官对话。')
    return ctx
  }
  async function ai(input, code) {
    const ctx = await submitted(input?.activityId, code), section = ctx.manifest.sections[code]
    const transcript = ctx.history.findLast((e) => e.type === 'oral-transcribed' && e.activityId === input.activityId)
    if (code === 'po' && !transcript?.text.trim()) throw new ExamError('请先转写或输入发言内容并保存。')
    const items = gradingItems(ctx.manifest, code).map(({ itemId, exercise, points }) => ({ itemId, exercise, points }))
    const settings = await createLearnStore(directory).settings()
    // The first estimate is DeepSeek flash; a redo uses the service saved in 设置. A service named by the client is ignored.
    const redo = input.redo === true
    const output = await runExamAI({ kind: code === 'pe' ? 'writing' : 'oral', ...(redo ? { redo, provider: generationServiceOf(settings) } : {}), reasoningEffort: settings.reasoningEffort,
      examId: ctx.manifest.id, level: ctx.manifest.level, items, promptText: section.promptText, rubricText: section.rubricText,
      responses: code === 'pe' ? Object.fromEntries(ctx.result.items.map((i) => [i.itemId, i.response])) : transcript.text,
    }, { ...aiOptions, directory })
    return serial(async () => {
      await submitted(input.activityId, code) // Content changes during the request must not create a mismatched record.
      const { result, ...metadata } = output
      const event = { ...base(ctx.started), type: code === 'pe' ? 'ai-estimated' : 'oral-feedback', ...metadata,
        ...(code === 'pe' ? { estimateId: randomUUID(), exercises: result.exercises } : { feedback: result, transcriptAt: transcript.at, transcriptText: transcript.text }) }
      await save(event); return event
    })
  }
  return {
    writingEstimate: (input) => ai(input, 'pe'),
    oralFeedback: (input) => ai(input, 'po'),
    oralTranscribe: async (input) => {
      const ctx = await submitted(input?.activityId, 'po')
      const names = ctx.result.recordings
      if (!names.length) throw new ExamError('没有录音，可以直接输入发言内容。')
      const chunks = []
      try { for (const name of names) chunks.push(await transcribe(recordingForTranscription(await recording(name)), directory ? { settingsDirectory: directory } : {})) }
      catch (error) { throw new ExamError(error?.name === 'AbortError' ? '转写已取消，可以重试。' : error?.statusCode ? error.message : '转写失败，请检查「设置 › 语音与朗读」里的语音转写。', error?.statusCode ?? 502) }
      if (chunks.some((c) => c.truncated)) throw new ExamError('录音转写未完整完成，请分段录音后重试，或手动输入。', 502)
      const text = chunks.map((c) => c.text).join('\n\n')
      if (!text.trim() || text.length > 60000) throw new ExamError('没有识别到可用的发言内容，请手动输入或重试。', 502)
      return serial(async () => {
        await submitted(input.activityId, 'po')
        const event = { ...base(ctx.started), type: 'oral-transcribed', text, originalText: text, model: [...new Set(chunks.map((c) => c.modelId))].join(', '), edited: false, source: 'whisper', recordings: names }
        await save(event); return event
      })
    },
    oralTranscript: (input) => serial(async () => {
      const ctx = await submitted(input?.activityId, 'po')
      if (typeof input.text !== 'string' || !input.text.trim() || input.text.length > 60000) throw new ExamError('发言内容不能为空，最多 60000 字符。')
      const previous = ctx.history.findLast((e) => e.activityId === input.activityId && e.type === 'oral-transcribed')
      const originalText = previous?.originalText ?? null
      const event = { ...base(ctx.started), type: 'oral-transcribed', text: input.text, originalText, model: previous?.model ?? null,
        source: originalText === null ? 'manual' : previous?.source === 'live' ? 'live' : 'whisper', edited: originalText !== null && input.text !== originalText, recordings: previous?.recordings ?? [] }
      await save(event); return event
    }),
    // A single-use token for one connection to Google's Live API; the page never receives the key.
    // Nothing else is tried when it fails: the reason goes back as a fixed message.
    oralLiveToken: async (input) => {
      const ctx = await oralLive(input?.activityId)
      if (ctx.result.submitted) throw new ExamError('本项已交卷，不能再连接考官。', 409)
      const settings = await createLearnStore(directory).settings()
      if (oralExaminerServiceOf(settings) !== 'google') throw new ExamError('实时口语考官没有开启。请在「设置 › 语音与朗读」把口语考官改为 Google。', 409)
      // The examiner knows what is being examined: the oral's parts and what this practice drew and chose, read here from
      // the content library and the exam's own records (never from the page). A continued session gets the same subject.
      const scene = oralScene(await readOralDraw(content, ctx.manifest.id), ctx.history, input.activityId)
      const level = ctx.manifest.level, totalSeconds = (mockDurations(ctx.manifest)?.po.exam ?? ctx.manifest.sections.po.durationMinutes ?? 10) * 60
      try { return await liveToken({ level, instruction: examInstruction({ level, scene }), plan: livePlan({ level, scene, totalSeconds }), ...(input.handle === undefined ? {} : { handle: input.handle }) }) }
      catch (error) { throw new ExamError(error instanceof LiveExaminerError ? error.message : '考官没有接通，请稍后重试。', error instanceof LiveExaminerError ? error.statusCode : 502) }
    },
    // Both sides of the live conversation, as Google transcribed them, become this oral's transcript.
    // Each conversation of the same oral is a part (a pause or a new start begins another); a part saved again replaces itself.
    oralLiveTranscript: (input) => serial(async () => {
      const ctx = await oralLive(input?.activityId), turns = cleanLiveTurns(input.turns)
      if (typeof input.partId !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/u.test(input.partId) || !turns?.length) throw new ExamError('考官对话内容无效，没有保存。')
      const previous = ctx.history.findLast((e) => e.activityId === input.activityId && e.type === 'oral-transcribed')
      if (previous && (previous.source !== 'live' || previous.edited)) throw new ExamError('这次口语已有转写稿，考官对话没有覆盖它。', 409)
      const parts = [...(previous?.parts ?? []).filter((part) => part.id !== input.partId), { id: input.partId, text: liveTranscriptText(turns) }]
      const text = parts.map((part) => part.text).join('\n')
      if (text.length > 60000) throw new ExamError('考官对话过长，没有保存。', 413)
      const event = { ...base(ctx.started), type: 'oral-transcribed', text, originalText: text, model: LIVE_EXAMINER_MODEL, edited: false, source: 'live', recordings: [], parts }
      await save(event); return event
    }),
    // The whole of the learner's side, analysed once the oral is handed in (用户 2026-12-13 定：考官对话结束后的分析自动做).
    // Only for an oral that was a conversation with the live examiner: the page asks for it by itself on the result page.
    // Pronunciation and fluency only; nothing here marks. A failure is a fixed reason, and nothing else is tried.
    // The examiner's mark, after the oral is handed in (用户 2026-12-13 定：考官必须按评分表打分). Only for an oral held
    // with the live examiner, by Google Gemini like the examiner itself. The paper's own oral rubric when its text is in
    // the content library; otherwise the level's general oral items, and the record says which. It is the first result:
    // the learner can still change every figure (self-graded), and the two stay apart in the record.
    oralScore: async (input) => {
      const ctx = await submitted(input?.activityId, 'po'), section = ctx.manifest.sections.po
      const own = ctx.history.filter((e) => e.activityId === input.activityId)
      const transcript = own.findLast((e) => e.type === 'oral-transcribed')
      if (transcript?.source !== 'live') throw new ExamError('只有和实时考官对话的口语才由考官评分。', 409)
      const analysis = own.findLast((e) => e.type === 'oral-audio-analysed')
      // The mark hears the recording itself and reads its analysis: the analysis comes first whenever there is a recording.
      if (ctx.result.recordings.length && !analysis) throw new ExamError('请先完成整场录音分析，再由考官评分。', 409)
      const previous = own.findLast((e) => e.type === 'oral-scored')
      if (previous && input.redo !== true && previous.transcriptAt === transcript.at && previous.analysisAt === (analysis?.at ?? null)) return previous
      const items = gradingItems(ctx.manifest, 'po').filter((item) => !item.referenceOnly && Number.isFinite(item.points) && item.points > 0).map(({ itemId, exercise, points }) => ({ itemId, exercise, points }))
      if (!items.length) throw new ExamError('这套题的口语没有可评分的练习。', 409)
      const rubricText = typeof section.rubricText === 'string' ? section.rubricText.trim() : ''
      const rubric = rubricText ? { kind: 'paper', examId: section.rubricSource ?? ctx.manifest.id } : { kind: 'level', level: ctx.manifest.level }
      const settings = await createLearnStore(directory).settings()
      let output
      try {
        const waves = []
        for (const name of ctx.result.recordings) waves.push(await recording(name))
        output = await score({ level: ctx.manifest.level, items, rubricText, official: rubricText ? null : Object.fromEntries(items.map((item) => [item.itemId, levelCriteria(ctx.manifest.level, item.points)])),
          promptText: typeof section.promptText === 'string' ? section.promptText : '', transcript: transcript.text, audioAnalysis: analysis?.analysis ?? null, waves, effort: settings.reasoningEffort }, {}, aiOptions.scoringDeps ?? {})
      } catch (error) { throw new ExamError(error instanceof OralScoringError ? error.message : '考官评分失败，请重试。', error instanceof OralScoringError ? error.statusCode : 502) }
      return serial(async () => {
        await submitted(input.activityId, 'po')
        const event = { ...base(ctx.started), type: 'oral-scored', scoreId: randomUUID(), provider: 'gemini', model: output.model, attempts: output.attempts, rubric,
          exercises: output.exercises, transcriptAt: transcript.at, analysisAt: analysis?.at ?? null, recordings: ctx.result.recordings, heard: output.heard ?? 0 }
        await save(event); return event
      })
    },
    oralAudioAnalysis: async (input) => {
      const ctx = await submitted(input?.activityId, 'po'), names = ctx.result.recordings
      const own = ctx.history.filter((e) => e.activityId === input.activityId)
      if (!own.some((e) => e.type === 'oral-transcribed' && e.source === 'live')) throw new ExamError('只有和实时考官对话的口语才做整场录音分析。', 409)
      if (!names.length) throw new ExamError('这次口语没有录音，无法分析。', 409)
      const previous = own.findLast((e) => e.type === 'oral-audio-analysed')
      if (previous && input.redo !== true && previous.recordings.join() === names.join()) return previous
      let result
      try {
        const waves = []
        for (const name of names) waves.push(await recording(name))
        result = await analyzeLong({ waves, cache: analysed, cacheKey: `${input.activityId}:${names.join()}`, limits: { pronunciationLimit: 30, suggestionLimit: 6 } }, { directory })
      } catch (error) { throw new ExamError(error instanceof AudioAnalysisError ? error.message : '整场录音分析失败，请重试。', error instanceof AudioAnalysisError ? error.statusCode : 502) }
      return serial(async () => {
        await submitted(input.activityId, 'po')
        const event = { ...base(ctx.started), type: 'oral-audio-analysed', analysis: result.analysis, audioSeconds: result.audioSeconds, segments: result.segments, recordings: names }
        await save(event); return event
      })
    },
    oralExam: (input) => serial(async () => {
      const ctx = await context(input?.activityId)
      if (ctx.started.mockId || ctx.started.section !== 'po' || ctx.result.submitted) throw new ExamError('请在口语分项准备时进入考试。')
      const existing = ctx.history.find((e) => e.activityId === input.activityId && e.type === 'oral-exam-started')
      if (existing) return existing
      const event = { ...base(ctx.started), type: 'oral-exam-started', reason: 'manual' }; await save(event); return event
    }),
    practiceRecording: (id, bytes) => serial(async () => {
      const ctx = await context(id)
      if (ctx.started.mockId || ctx.started.section !== 'po' || !ctx.history.some((e) => e.activityId === id && e.type === 'oral-exam-started')) throw new ExamError('请在口语分项考试段录音。')
      const name = await saveExamRecording(directory, bytes)
      await save({ ...base(ctx.started), type: 'recording-saved', recording: name }); return { recording: name }
    }),
  }
}
