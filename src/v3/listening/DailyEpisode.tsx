import { useState } from 'react'
import type { EpisodeDetails } from '@/v3/api'
import type { BlindListening } from '@/v3/learn/listening'

/* 每日盲听 has no list of its own (the programmes on the left have theirs): the middle of the page is the
   episode it would play today, as its official page presents it (2026-12-14, the user: 标题、主持人、主题、简介、原文).
   Looking writes nothing: the episode is read with `preview=1`, and nothing here is sent to a model. */

const dayOf = (value: string) => { const time = Date.parse(value); if (Number.isNaN(time)) return undefined; const date = new Date(time); return `${date.getMonth() + 1} 月 ${date.getDate()} 日` }
const lengthOf = (value: string) => { const parts = value.split(':').map(Number); if (!parts.length || parts.some((part) => !Number.isFinite(part))) return undefined
  const seconds = parts.reduce((total, part) => total * 60 + part, 0); return seconds >= 60 ? `${Math.round(seconds / 60)} 分钟` : `${seconds} 秒` }

export function DailyEpisode({ material, details, error, retry }: { material?: BlindListening; details?: EpisodeDetails; error?: string; retry: () => void }) {
  // The transcript is there to be read after listening: it stays blurred until it is asked for (2026-12-15), episode by episode.
  const [revealed, setRevealed] = useState<string>()
  if (error) return <p className="v8-listen-empty" role="alert">{error} <button type="button" className="btn3 small" onClick={retry}>重新读取</button></p>
  if (!material) return <p className="v8-listen-empty v8-late" role="status">正在读取今天的节目…</p>
  const { episode, source } = material
  const paragraphs = details?.paragraphs.length ? details.paragraphs : details?.transcript ? [details.transcript] : []
  return <article className="v8-episode v8-scroll" aria-label="今天的节目">
    <header>
      <p className="v8-episode-source" lang="fr">{source.name}</p>
      <h2 lang="fr">{episode.title}</h2>
      <p className="v8-episode-meta">{[dayOf(episode.publishedAt), lengthOf(episode.duration), source.levelRange].filter(Boolean).join(' · ')}</p>
    </header>
    {details && (details.authors.length > 0 || details.tags.length > 0) && <dl className="v8-episode-facts">
      {details.authors.length > 0 && <div><dt>主持</dt><dd lang="fr">{details.authors.join('、')}</dd></div>}
      {details.tags.length > 0 && <div><dt>主题</dt><dd lang="fr">{details.tags.join(' · ')}</dd></div>}
    </dl>}
    {details?.description && <section aria-label="简介"><h3>简介</h3><p lang="fr">{details.description}</p></section>}
    {paragraphs.length > 0 && <section aria-label="原文" className="v8-episode-text" data-hidden={revealed !== episode.id || undefined}>
      <h3><span>原文</span><button type="button" className="v8-episode-reveal" aria-pressed={revealed === episode.id} onClick={() => setRevealed(revealed === episode.id ? undefined : episode.id)}>{revealed === episode.id ? '遮住' : '显示原文'}</button></h3>
      <div className="v8-episode-body" aria-hidden={revealed !== episode.id || undefined} onClick={() => setRevealed(episode.id)}>{paragraphs.map((text, index) => <p key={index} lang="fr">{text}</p>)}</div>
    </section>}
    {!details && <p className="v8-listen-empty v8-late" role="status">正在读取简介和原文…</p>}
  </article>
}
