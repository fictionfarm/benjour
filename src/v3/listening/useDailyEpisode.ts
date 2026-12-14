import { useEffect, useState } from 'react'
import { listeningApi, type EpisodeDetails } from '@/v3/api'
import type { BlindListening } from '@/v3/learn/listening'

// Kept for the visit: coming back to 盲听 shows the episode at once.
let known: { material: BlindListening; details?: EpisodeDetails } | undefined

export function useDailyEpisode(enabled: boolean) {
  const [state, setState] = useState<{ material?: BlindListening; details?: EpisodeDetails; error?: string }>(known ?? {})
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController(), live = () => !controller.signal.aborted
    void (async () => {
      try {
        const material = await listeningApi.preview(controller.signal)
        if (!live()) return
        if (known?.material.episode.id !== material.episode.id) known = { material }
        setState({ ...known })
        // The summary and transcript are extra: when the page cannot be read the episode still shows, without them.
        const details = await listeningApi.episode(material.episode.pageUrl, controller.signal).catch((): EpisodeDetails => ({ transcript: '', title: '', description: '', authors: [], tags: [], paragraphs: [] }))
        if (!live()) return
        known = { material, details }
        setState(known)
      } catch (reason) {
        if (live()) setState((current) => current.material ? current : { error: reason instanceof Error ? reason.message : 'RFI 暂时连不上。' })
      }
    })()
    return () => controller.abort()
  }, [enabled, attempt])
  return { ...state, retry: () => setAttempt((count) => count + 1) }
}
