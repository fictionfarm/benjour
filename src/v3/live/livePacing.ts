// The clock of a live examiner conversation. The model does not keep time, so the page does: each part of the oral
// has a length (the plan comes with the server's token: server/liveExaminer.mjs, livePlan), and when a part's time is
// up the page sends the examiner the plan's fixed sentence for it. The sentences are written on the server and carry
// numbers only; nothing typed in the page can reach the examiner this way.
//
// Two signals come back from the examiner as function calls: a new part has begun, and the oral is over. Neither is
// relied on: a part that is not announced within the grace time is taken as begun, and an oral that is not ended is
// ended by the page. So a conversation always moves on and always ends.

export interface LivePlan {
  parts: { number: number; titleFr: string; seconds: number }[]
  cues: { next: string[]; end: string }
  functions: { next: string; end: string }
}

export interface PacerOptions {
  /** Sends one of the plan's fixed sentences to the examiner. */
  send: (text: string) => void
  /** Ends the conversation (it is then saved). */
  end: (by: 'examiner' | 'clock') => void
  onPart?: (index: number) => void
  /** After a cue, how long the examiner has to announce the next part before the page moves on by itself. */
  graceMs?: number
  /** After the last cue, how long the examiner has to close the oral before the page ends it. */
  endGraceMs?: number
}

export interface Pacer {
  /** `ms` of live conversation have passed. `speaking`: the examiner is mid-sentence; `playing`: their voice is still being played. */
  tick(ms: number, now: { speaking: boolean; playing: boolean }): void
  /** A function the examiner called. */
  called(name: string): void
  /** The part in progress (0-based) and the seconds spent in it. */
  part(): { index: number; spent: number }
}

/** A cue waits this long for the examiner to finish a sentence, so it does not cut them off. */
const CUE_WAIT_MS = 8_000
/** Once the examiner has closed the oral, their last words are heard out, at most this long. */
const CLOSING_MS = 12_000
const CLOSING_MIN_MS = 1_500

export function createPacer(plan: LivePlan, options: PacerOptions): Pacer {
  const graceMs = options.graceMs ?? 25_000, endGraceMs = options.endGraceMs ?? 40_000
  const last = plan.parts.length - 1
  const total = plan.parts.reduce((sum, part) => sum + part.seconds, 0) * 1000
  let index = 0, spent = 0, elapsed = 0
  /** The cue for this part was sent; `sinceCue` counts from then. */
  let cued = false, sinceCue = 0, overtime = 0
  /** The examiner closed the oral; `closing` counts while their last words play. */
  let closing: number | undefined
  let ended = false

  const finish = (by: 'examiner' | 'clock') => { if (!ended) { ended = true; options.end(by) } }
  const advance = () => {
    if (index >= last) return
    index += 1; spent = 0; cued = false; sinceCue = 0; overtime = 0
    options.onPart?.(index)
  }
  return {
    tick(ms, now) {
      if (ended || ms <= 0) return
      elapsed += ms; spent += ms
      if (closing !== undefined) {
        closing += ms
        if (closing >= CLOSING_MS || (closing >= CLOSING_MIN_MS && !now.speaking && !now.playing)) finish('examiner')
        return
      }
      if (!cued) {
        if (spent < plan.parts[index].seconds * 1000) return
        overtime += ms
        if (now.speaking && overtime < CUE_WAIT_MS) return
        cued = true; sinceCue = 0
        options.send(index < last ? plan.cues.next[index] : plan.cues.end)
        return
      }
      sinceCue += ms
      if (index < last) { if (sinceCue >= graceMs) advance() }
      else if (sinceCue >= endGraceMs) finish('clock')
    },
    called(name) {
      if (ended) return
      if (name === plan.functions.next) advance()
      // An end called in the middle of the oral is a slip, not the end: only the last part, or most of the time gone, closes it.
      else if (name === plan.functions.end && closing === undefined && (index >= last || elapsed >= total / 2)) closing = 0
    },
    part: () => ({ index, spent: Math.floor(spent / 1000) }),
  }
}
