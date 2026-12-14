import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Pause, Play } from '@phosphor-icons/react'

/* A recording in 题库: play or pause, a bar to drag, and the time (2026-12-14, in place of the browser's
   own grey control). `src` may carry a media fragment (#t=3,9, a dictation's passage): the bar then
   covers that passage only. Nothing is sent anywhere: the file plays from this Mac. */

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
function passage(src: string): [number, number | undefined] {
  const match = /#t=([\d.]+)?(?:,([\d.]+))?$/u.exec(src)
  return [Number(match?.[1] ?? 0), match?.[2] ? Number(match[2]) : undefined]
}

export function AudioStrip({ src, label }: { src: string; label: string }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false), [at, setAt] = useState(0), [length, setLength] = useState(0), [failed, setFailed] = useState(false)
  const [from, until] = passage(src)
  const end = (element: HTMLAudioElement) => until ?? (Number.isFinite(element.duration) ? element.duration : 0)
  useEffect(() => {
    if (!playing) return
    let frame = requestAnimationFrame(function follow() {
      const element = audio.current
      if (element) {
        // Not every browser stops at a fragment's end by itself.
        if (until !== undefined && element.currentTime >= until) element.pause()
        setAt(Math.max(0, element.currentTime - from))
      }
      frame = requestAnimationFrame(follow)
    })
    return () => cancelAnimationFrame(frame)
  }, [playing, from, until])
  const toggle = () => {
    const element = audio.current
    if (!element) return
    if (playing) { element.pause(); return }
    setFailed(false)
    if (element.currentTime < from || element.currentTime >= end(element) - 0.05) element.currentTime = from
    void element.play().catch(() => { setPlaying(false); setFailed(true) })
  }
  const seek = (value: number) => { const element = audio.current; if (element) element.currentTime = from + value; setAt(value) }
  return <div className="bank5-strip" role="group" aria-label={label}>
    <audio ref={audio} preload="none" src={src} hidden onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
      onLoadedMetadata={(event) => setLength(Math.max(0, end(event.currentTarget) - from))} onError={() => { setPlaying(false); setFailed(true) }} />
    <button type="button" className="bank5-strip-play" aria-label={playing ? `暂停${label}` : `播放${label}`} onClick={toggle}>
      {playing ? <Pause size={13} weight="fill" aria-hidden="true" /> : <Play size={13} weight="fill" aria-hidden="true" />}
    </button>
    <input type="range" min={0} max={length || 1} step={0.1} value={Math.min(at, length || 1)} disabled={!length} aria-label={`${label}进度`}
      aria-valuetext={clock(at)} style={{ '--played': `${length ? Math.min(100, at / length * 100) : 0}%` } as CSSProperties} onChange={(event) => seek(Number(event.target.value))} />
    {failed ? <span className="bank5-strip-time" role="alert">播放不了，再点一次</span> : <span className="bank5-strip-time">{clock(at)}{length ? ` / ${clock(length)}` : ''}</span>}
  </div>
}
