import { forwardRef, useImperativeHandle, type ReactNode } from 'react'
import { examsApi } from '../api'
import { usePlayer } from '../shell/playerContext'
import { LIVE_EXAMINER_MODEL } from '../../../server/voicePreferences.mjs'
import type { MockRecordingHandle } from './MockRecording'
import { useLiveConversation, type LiveTake } from '../live/useLiveConversation'
import { LiveControls } from '../live/LiveControls'
import { LiveTranscript } from '../live/LiveTranscript'
import { ExamRight } from './ExamStage'

/**
 * The oral exam with a live examiner (Google gemini-4-live), in place of MockRecording when the learner chose it.
 * While it runs, the learner's voice goes to Google and the examiner answers aloud; afterwards both sides, as
 * transcribed, become this oral's transcript and the learner's side is kept as its recording. During the conversation
 * the examiner does not comment or mark, as in the exam; once the oral is handed in the result page asks for its one
 * result: the mark against the paper's oral rubric, the structure, pronunciation and fluency (ProductionReview). The examiner knows what was drawn
 * (server/exams/oral-draw.mjs, oralScene), keeps to the parts' times with the page's clock (../live/livePacing.ts) and
 * closes the oral itself. A failure says why and is never replaced by anything else.
 * The conversation itself (connection, microphone, saving and retrying) is shared with 口语答辩: ../live/.
 */
export const LiveExaminer = forwardRef<MockRecordingHandle, {
  mockId?: string; activityId: string; maximum: number; disabled: boolean; recordings: string[]; onSaved: () => void
  /** The page's left column, given the conversation (ExamStage's ExamLeft); alone, the conversation is the left column. */
  left?: (conversation: ReactNode) => ReactNode
  /** Fixed under the right column (交卷). */
  actions?: ReactNode
}>(function LiveExaminer({ mockId, activityId, maximum, disabled, recordings, onSaved, left, actions }, ref) {
  const { player } = usePlayer()
  const save = async (work: LiveTake) => {
    if (!work.transcriptSaved && work.turns.length) { await examsApi.oralLiveTranscript(activityId, work.partId, work.turns); work.transcriptSaved = true }
    if (work.recording) {
      if (mockId) await examsApi.mockRecording(mockId, work.recording)
      else await examsApi.practiceRecording(activityId, work.recording)
      work.recording = undefined
    }
  }
  const live = useLiveConversation({ ticket: (handle) => examsApi.oralLiveToken(activityId, handle), maximum, disabled, save, onSaved })
  useImperativeHandle(ref, () => ({ stop: live.stop }))
  const conversation = <LiveTranscript turns={live.turns} follow empty={live.running ? '考官会先开口。' : live.saved ? '对话已保存。' : '你和考官说的话会显示在这里。'} />
  return <div className="live9 exam9">
    {left ? left(conversation) : <section className="live9-left" aria-label="对话">{conversation}</section>}
    <ExamRight label="考官" actions={actions}>
      <LiveControls live={live} disabled={disabled} startLabel={live.saved ? '再开始一段对话' : '开始和考官对话'} again
        intro={`考官由 Google ${LIVE_EXAMINER_MODEL} 实时扮演。对话期间你的声音、这套题口语各部分的说明和你抽到的题目会发给 Google；交卷后考官听录音按评分表评分。建议戴耳机。`}
        savedNote="对话已保存，交卷后评分。" failedHint=" 不会改用本机代替；也可以结束对话后直接交卷。" />
      {recordings.length > 0 && <p className="row3">{recordings.map((recording, i) => <button key={recording} type="button" className="btn3 quiet" disabled={disabled || live.running || live.busy} onClick={() => void player.play({ key: `mock-recording:${recording}`, src: `/api/learn/exams/recordings/${recording}`, title: `口语录音 ${i + 1}` })}>回放口语录音 {i + 1}</button>)}</p>}
    </ExamRight>
  </div>
})
