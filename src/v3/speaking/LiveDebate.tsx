import { useEffect } from 'react'
import { speakingApi, type DebateLiveScene } from '../api'
import { LIVE_EXAMINER_MODEL } from '../../../server/voicePreferences.mjs'
import type { LiveTurn } from '../exams/liveSession'
import { useLiveConversation } from '../live/useLiveConversation'
import { LiveConversationView } from '../live/LiveConversationView'
import './liveDebate8.css'

/** The learner's side is kept for up to this long, as the debate's recording (the conversation itself may go on). */
export const LIVE_DEBATE_SECONDS = 20 * 60

/**
 * 口语答辩 with the live examiner (口语考官 = Google): the learner gives their view, then the examiner asks, objects and
 * discusses, as in the « expression d'un point de vue » of the DELF B1/B2 oral. The server writes the examiner's
 * instruction and looks the material up itself (server/speakingLive.mjs): the app's own debate documents and mainline
 * prompts go to Google; material taken from books, textbooks, magazines or RFI does not, and the examiner asks.
 * When the conversation ends, both sides and the learner's recording go back to the page (`onTake`); nothing is
 * stored here. The page then has the recording analysed and the debate marked (DebateScorePanel).
 */
export function LiveDebate({ scene, disabled, onActivity, onStart, onTake }: {
  scene: DebateLiveScene; disabled: boolean
  onActivity: (active: boolean) => void
  /** A new conversation begins: an earlier one is replaced. */
  onStart: () => void
  onTake: (turns: LiveTurn[], recording: Blob | undefined) => void
}) {
  const live = useLiveConversation({
    ticket: (handle) => speakingApi.liveToken(scene, handle), maximum: LIVE_DEBATE_SECONDS, disabled,
    save: (take) => onTake(take.turns, take.recording),
  })
  const active = live.running || live.busy
  useEffect(() => { onActivity(active) }, [active, onActivity])
  useEffect(() => { if (live.state === 'connecting') onStart() }, [live.state, onStart])
  const sent = 'documentId' in scene ? '这份材料（标题、短文和问题）' : 'bookId' in scene ? '这道题' : 'promptId' in scene ? '这道题、材料名和出题所用的那段原文文字（不含音频）' : undefined
  return <div className="live8">
    {!live.running && !live.saved && <p className="note3">考官由 Google {LIVE_EXAMINER_MODEL} 实时扮演：对话期间你的声音{sent ? `和${sent}会发给 Google` : '会发给 Google，材料原文不发送，考官会先问你题目'}。建议戴耳机。到时间考官会收尾并结束对话；结束后你这一侧的录音自动发给 Google 分析，考官再按 DELF 该等级「表达观点 + 讨论」的评分项给分。</p>}
    <LiveConversationView live={live} disabled={disabled} failedHint=" 不会改用本机录音代替；也可以结束对话，用已说的部分继续。" />
  </div>
}
