import { expect, it, vi } from 'vitest'
import { createPacer, type LivePlan } from './livePacing'

// An invented plan: three short parts. The cues are stand-ins for the server's fixed sentences.
const plan: LivePlan = {
  parts: [{ number: 1, titleFr: 'Un', seconds: 10 }, { number: 2, titleFr: 'Deux', seconds: 20 }, { number: 3, titleFr: 'Trois', seconds: 30 }],
  cues: { next: ['cue-1', 'cue-2'], end: 'cue-end' }, functions: { next: 'suite', end: 'fin' },
}
const quiet = { speaking: false, playing: false }
function pacer(options: { graceMs?: number; endGraceMs?: number } = {}) {
  const send = vi.fn<(text: string) => void>(), end = vi.fn<(by: 'examiner' | 'clock') => void>(), onPart = vi.fn<(index: number) => void>()
  const it = createPacer(plan, { send, end, onPart, graceMs: 5000, endGraceMs: 8000, ...options })
  const run = (seconds: number, now = quiet) => { for (let i = 0; i < seconds * 2; i += 1) it.tick(500, now) }
  return { it, send, end, onPart, run }
}

it('sends the part’s fixed cue when its time is up, once, and moves on when the examiner announces the next part', () => {
  const p = pacer()
  p.run(9.5); expect(p.send).not.toHaveBeenCalled(); expect(p.it.part()).toEqual({ index: 0, spent: 9 })
  p.run(0.5); expect(p.send).toHaveBeenCalledExactlyOnceWith('cue-1')
  p.run(2); expect(p.send).toHaveBeenCalledOnce()
  p.it.called('suite')
  expect(p.it.part()).toEqual({ index: 1, spent: 0 }); expect(p.onPart).toHaveBeenCalledWith(1)
  p.run(20); expect(p.send).toHaveBeenLastCalledWith('cue-2')
})

it('moves on by itself when the examiner does not announce the next part', () => {
  const p = pacer()
  p.run(10); p.run(4.5); expect(p.it.part().index).toBe(0)
  p.run(0.5); expect(p.it.part().index).toBe(1)
})

it('lets the examiner finish a sentence before the cue, but not for long', () => {
  const p = pacer()
  p.run(10, { speaking: true, playing: true }); p.run(3, { speaking: true, playing: true }); expect(p.send).not.toHaveBeenCalled()
  p.run(0.5); expect(p.send).toHaveBeenCalledWith('cue-1')
  const q = pacer()
  q.run(30, { speaking: true, playing: true }); expect(q.send).toHaveBeenCalledWith('cue-1')
})

it('a part the examiner opens early starts its own time', () => {
  const p = pacer()
  p.run(4); p.it.called('suite'); p.run(19.5)
  expect(p.send).not.toHaveBeenCalled()
  p.run(0.5); expect(p.send).toHaveBeenCalledExactlyOnceWith('cue-2')
})

it('ends when the examiner closes the oral, once their last words have been heard', () => {
  const p = pacer()
  p.it.called('suite'); p.it.called('suite'); p.run(5)
  p.it.called('fin')
  p.run(3, { speaking: true, playing: true }); expect(p.end).not.toHaveBeenCalled()
  p.run(1, { speaking: false, playing: true }); expect(p.end).not.toHaveBeenCalled()
  p.run(0.5); expect(p.end).toHaveBeenCalledExactlyOnceWith('examiner')
  p.run(60); p.it.called('fin'); expect(p.end).toHaveBeenCalledOnce(); expect(p.send).not.toHaveBeenCalled()
})

it('does not wait for ever on the examiner’s last words', () => {
  const p = pacer()
  p.it.called('suite'); p.it.called('suite'); p.it.called('fin')
  p.run(12, { speaking: true, playing: true })
  expect(p.end).toHaveBeenCalledExactlyOnceWith('examiner')
})

it('an end called at the very start is a slip and ends nothing', () => {
  const p = pacer()
  p.run(3); p.it.called('fin'); p.run(5)
  expect(p.end).not.toHaveBeenCalled(); expect(p.it.part().index).toBe(0)
})

it('ends by the clock when the examiner never ends the oral: the last cue, then the grace time', () => {
  const p = pacer()
  p.run(10 + 5 + 20 + 5) // both middle parts run out and are moved on from
  expect(p.it.part().index).toBe(2)
  p.run(30); expect(p.send).toHaveBeenLastCalledWith('cue-end'); expect(p.end).not.toHaveBeenCalled()
  p.run(8); expect(p.end).toHaveBeenCalledExactlyOnceWith('clock')
  p.run(10); expect(p.send).toHaveBeenCalledTimes(3)
})
