import { forwardRef, useImperativeHandle } from 'react'
import { examsApi } from '../api'
import { usePlayer } from '../shell/playerContext'
import { LIVE_EXAMINER_MODEL } from '../../../server/voicePreferences.mjs'
import type { MockRecordingHandle } from './MockRecording'
import { useLiveConversation, type LiveTake } from '../live/useLiveConversation'
import { LiveConversationView } from '../live/LiveConversationView'

/**
 * The oral exam with a live examiner (Google gemini-4-live), in place of MockRecording when the learner chose it.
 * While it runs, the learner's voice goes to Google and the examiner answers aloud; afterwards both sides, as
 * transcribed, become this oral's transcript and the learner's side is kept as its recording. During the conversation
 * the examiner does not comment or mark, as in the exam; once the oral is handed in the result page has it marked against
 * the paper's oral rubric and the recording analysed (ProductionReview). The examiner knows what was drawn
 * (server/exams/oral-draw.mjs, oralScene), keeps to the parts' times with the page's clock (../live/livePacing.ts) and
 * closes the oral itself. A failure says why and is never replaced by anything else.
 * The conversation itself (connection, microphone, saving and retrying) is shared with 口语答辩: ../live/.
 */
export const LiveExaminer = forwardRef<MockRecordingHandle, { mockId?: string; activityId: string; maximum: number; disabled: boolean; recordings: string[]; onSaved: () => void }>(function LiveExaminer({ mockId, activityId, maximum, disabled, recordings, onSaved }, ref) {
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
  return <div className="live8">
    <p className="note3">考官由 Google {LIVE_EXAMINER_MODEL} 实时扮演：对话期间你的声音和考官指令会发给 Google，指令里带这套题口语各部分的说明和你抽到、选定的题目；没抽题时考官会先问你抽到了什么。各部分到时间考官会收尾并进入下一部分，最后一部分结束后对话自动结束并保存。建议戴耳机。对话中考官不评价、不报分；交卷后你这一侧的录音会自动发给 Google 做发音和流利度分析，考官再按这套题的口语评分表逐项给分，分数可以自己改。</p>
    <LiveConversationView live={live} disabled={disabled} savedNote="对话已保存，交卷后可以看到转写稿、录音分析和考官评分。" failedHint=" 不会改用本机代替；也可以结束对话后直接交卷。" />
    {recordings.map((recording, i) => <p key={recording}><button type="button" className="btn3 quiet" disabled={disabled || live.running || live.busy} onClick={() => void player.play({ key: `mock-recording:${recording}`, src: `/api/learn/exams/recordings/${recording}`, title: `口语录音 ${i + 1}` })}>回放口语录音 {i + 1}</button></p>)}
  </div>
})
