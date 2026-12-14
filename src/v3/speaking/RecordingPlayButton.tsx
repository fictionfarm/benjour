import { useEffect, useRef, useState } from 'react'

/** One recording plays at a time: starting another stops the one before. */
let current: HTMLAudioElement | undefined

const RADIUS = 12.25, ROUND = 2 * Math.PI * RADIUS

/** A recording's playback as one small round button (the native control is a wide grey bar): play or pause,
    with a ring that fills as it plays. `label` names the recording for assistive technology. */
export function RecordingPlayButton({ blob, label }: { blob: Blob; label: string }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [played, setPlayed] = useState(0)
  useEffect(() => {
    const element = audio.current
    if (!element) return
    const url = URL.createObjectURL(blob)
    element.src = url
    return () => { element.pause(); element.removeAttribute('src'); URL.revokeObjectURL(url); if (current === element) current = undefined }
  }, [blob])
  useEffect(() => {
    if (!playing) return
    let frame = requestAnimationFrame(function follow() {
      const element = audio.current
      // A recording whose length the browser cannot tell keeps an empty ring.
      if (element && Number.isFinite(element.duration) && element.duration > 0) setPlayed(Math.min(1, element.currentTime / element.duration))
      frame = requestAnimationFrame(follow)
    })
    return () => cancelAnimationFrame(frame)
  }, [playing])
  const toggle = () => {
    const element = audio.current
    if (!element) return
    if (playing) { element.pause(); return }
    if (current && current !== element) current.pause()
    current = element
    void element.play().catch(() => setPlaying(false))
  }
  return <button type="button" className="rec8-play" aria-label={label} aria-pressed={playing} onClick={toggle}>
    <svg viewBox="0 0 28 28" aria-hidden="true">
      <circle className="rec8-track" cx="14" cy="14" r={RADIUS} />
      {played > 0 && <circle className="rec8-played" cx="14" cy="14" r={RADIUS} strokeDasharray={ROUND} strokeDashoffset={ROUND * (1 - played)} />}
      {playing ? <path className="rec8-icon" d="M10.5 9.5h2.4v9h-2.4zM15.1 9.5h2.4v9h-2.4z" /> : <path className="rec8-icon" d="M11.3 9.2v9.6l7.6-4.8z" />}
    </svg>
    <audio ref={audio} preload="metadata" hidden onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setPlayed(0) }} />
  </button>
}
