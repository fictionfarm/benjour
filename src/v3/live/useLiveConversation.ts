// One conversation with the live examiner (Google gemini-4-live), shared by the exam's oral (exams/LiveExaminer.tsx)
// and 口语答辩 (pages/Speaking.tsx). It owns the connection (exams/liveSession.ts), the microphone and the loudspeaker
// (exams/liveAudio.ts); where the token comes from and where the conversation is kept are the caller's.
// No fallback: a failure says why and nothing else is started in its place.
import { useEffect, useRef, useState } from 'react'
import { usePlayer } from '../shell/playerContext'
import { createLivePlayer, startLiveMicrophone, type LiveMicrophone, type LivePlayer } from '../exams/liveAudio'
import { createLiveSession, type LiveSession, type LiveState, type LiveTicket, type LiveTurn } from '../exams/liveSession'
import { createPacer, type LivePlan, type Pacer } from './livePacing'

/** A finished conversation not yet kept. `save` may keep it in steps and mark them (transcriptSaved, recording cleared), so a retry does not repeat them. */
export interface LiveTake { partId: string; turns: LiveTurn[]; transcriptSaved: boolean; recording?: Blob }

export interface LiveConversationOptions {
  /** Asks the server for a single-use token; `handle` continues the session a previous connection left. */
  ticket: (handle?: string) => Promise<LiveTicket>
  /** Seconds of the learner's side kept as the recording. */
  maximum: number
  /** A pause, time running out or a busy page: an open conversation ends and is saved. */
  disabled: boolean
  /** Keeps a finished conversation; throwing leaves it for 重试保存. */
  save: (take: LiveTake) => Promise<void> | void
  onSaved?: () => void
}

/** Where the oral stands: the part in progress, of how many, and the seconds spent in it of those it is given. */
export interface LivePart { index: number; count: number; number: number; titleFr: string; spent: number; seconds: number }

const TICK_MS = 500

export interface LiveConversation {
  /** Present once the server's plan has arrived, while the conversation is open. */
  part: LivePart | null
  /** The last conversation was ended by the examiner, or by the clock when the examiner did not end it. */
  endedBy: 'examiner' | 'clock' | null
  state: LiveState; turns: LiveTurn[]; busy: boolean; error: string; pending: boolean; saved: boolean
  /** Open from the first connection attempt until it is ended, a lost examiner included. */
  running: boolean
  start: () => Promise<void>
  /** Ends the conversation, then saves it. Throws when the save fails, so nothing is submitted over it. */
  stop: () => Promise<void>
  reconnect: () => void
  /** Drops a conversation whose save failed. */
  discard: () => void
}

export function useLiveConversation(options: LiveConversationOptions): LiveConversation {
  const session = useRef<LiveSession | undefined>(undefined), microphone = useRef<LiveMicrophone | undefined>(undefined), speaker = useRef<LivePlayer | undefined>(undefined)
  const unsaved = useRef<LiveTake | undefined>(undefined), saving = useRef<Promise<void> | undefined>(undefined), alive = useRef(true), opening = useRef(false)
  const [state, setState] = useState<LiveState>('idle'), [turns, setTurns] = useState<LiveTurn[]>([])
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [pending, setPending] = useState(false), [saved, setSaved] = useState(false)
  const [part, setPart] = useState<LivePart | null>(null), [endedBy, setEndedBy] = useState<'examiner' | 'clock' | null>(null)
  const pacer = useRef<Pacer | undefined>(undefined), plan = useRef<LivePlan | undefined>(undefined), clock = useRef<number | undefined>(undefined), live = useRef(false)
  const { player } = usePlayer()
  const latest = useRef(options)
  useEffect(() => { latest.current = options })

  const save = async () => {
    const work = unsaved.current
    if (!work) return
    await latest.current.save(work)
    unsaved.current = undefined
  }
  const stop = async () => {
    if (saving.current) return saving.current
    const talk = session.current, mic = microphone.current
    session.current = undefined; microphone.current = undefined
    window.clearInterval(clock.current); clock.current = undefined; pacer.current = undefined; plan.current = undefined; live.current = false
    if (alive.current) setPart(null)
    if (!talk && !mic && !unsaved.current) return
    if (alive.current) setBusy(true)
    const work = (async () => {
      if (talk || mic) {
        const said = talk?.stop() ?? []
        speaker.current?.close(); speaker.current = undefined
        const recording = await mic?.stop().catch(() => undefined)
        if (said.length || recording) unsaved.current = { partId: `live-${crypto.randomUUID()}`, turns: said, transcriptSaved: false, recording }
      }
      const had = Boolean(unsaved.current)
      await save()
      if (alive.current) { setPending(false); setError(''); if (had) { setSaved(true); latest.current.onSaved?.() } }
    })()
    saving.current = work
    try { await work } catch (reason) {
      if (alive.current) { setPending(Boolean(unsaved.current)); setError(reason instanceof Error ? reason.message : '考官对话保存失败。') }
      throw reason
    } finally { saving.current = undefined; if (alive.current) setBusy(false) }
  }
  // Leaving the page, a pause or time running out ends the conversation and saves it.
  const stopRef = useRef(stop)
  useEffect(() => { stopRef.current = stop })
  useEffect(() => { alive.current = true; return () => { alive.current = false; void stopRef.current().catch(() => {}) } }, [])
  useEffect(() => { if (options.disabled) void stopRef.current().catch(() => {}) }, [options.disabled])

  const show = () => {
    const at = pacer.current?.part(), parts = plan.current?.parts
    if (!alive.current || !at || !parts) return
    const now = parts[at.index]
    setPart((before) => before?.index === at.index && before.spent === at.spent ? before : { index: at.index, count: parts.length, number: now.number, titleFr: now.titleFr, spent: at.spent, seconds: now.seconds })
  }
  const start = async () => {
    if (opening.current || session.current || saving.current || unsaved.current) return
    opening.current = true
    setBusy(true); setError(''); setSaved(false); setTurns([]); setEndedBy(null); player.pause()
    try {
      const talk = createLiveSession({
        ticket: (handle) => latest.current.ticket(handle),
        onAudio: (pcm) => speaker.current?.play(pcm),
        onInterrupted: () => speaker.current?.flush(),
        onTurns: (value) => { if (alive.current) setTurns(value) },
        // The page keeps the oral's time (livePacing.ts): only the plan's own sentences are sent, and the oral always ends.
        onPlan: (value) => {
          plan.current = value
          pacer.current = createPacer(value, {
            send: (text) => talk.sendCue(text),
            end: (by) => { if (alive.current) setEndedBy(by); void stopRef.current().catch(() => {}) },
          })
          show()
        },
        onCall: (name) => { pacer.current?.called(name); show() },
        onState: (next, message) => {
          if (!alive.current) return
          setState(next); live.current = next === 'live'
          if (next === 'failed') { speaker.current?.flush(); setError(message ?? '考官已断开。') }
          else if (next === 'live') setError('')
        },
      })
      // The microphone first: without it there is nothing to send, and nothing is sent.
      const mic = await startLiveMicrophone((pcm) => talk.sendAudio(pcm), latest.current.maximum)
      if (!alive.current) { void mic.stop(); return }
      speaker.current = createLivePlayer()
      microphone.current = mic; session.current = talk
      // Only time in conversation counts: a lost connection stops the clock until the examiner is back.
      clock.current = window.setInterval(() => {
        if (!live.current || !pacer.current) return
        pacer.current.tick(TICK_MS, { speaking: talk.speaking(), playing: speaker.current?.playing() ?? false })
        show()
      }, TICK_MS)
      talk.start()
    } catch (reason) { if (alive.current) setError(reason instanceof Error ? reason.message : '麦克风不可用，考官没有接通。') }
    finally { opening.current = false; if (alive.current) setBusy(false) }
  }
  const running = state === 'connecting' || state === 'live' || state === 'reconnecting' || state === 'failed'
  return {
    state, turns, busy, error, pending, saved, running, part, endedBy, start, stop,
    reconnect: () => session.current?.start(),
    discard: () => { unsaved.current = undefined; setPending(false); setError('') },
  }
}

const ROLES = { examiner: 'Examinateur', candidate: 'Candidat' } as const
/** Both sides as one transcript, one line a turn: the same lines server/liveExaminer.mjs (liveTranscriptText) saves for an exam's oral. */
export function liveDialogueText(turns: LiveTurn[]): string {
  return turns.map((turn) => `${ROLES[turn.role]} : ${turn.text}`).join('\n')
}
