import { afterEach, describe, expect, it, vi } from 'vitest'
import { DAILY_LISTENING_SOURCES, fetchApprovedFeed } from './daily-listening.mjs'

afterEach(() => vi.unstubAllGlobals())

describe('approved RFI programmes', () => {
  it('registers only the seven explicitly approved RFI sources', () => {
    expect(DAILY_LISTENING_SOURCES).toHaveLength(7)
    expect(DAILY_LISTENING_SOURCES.every((source) => source.approved && source.feedType === 'rss')).toBe(true)
    expect(DAILY_LISTENING_SOURCES.map((source) => source.id)).toEqual([
      'rfi-journal-facile', 'rfi-la-puce', 'rfi-un-mot', 'rfi-nouvelles-12-bis',
      'rfi-mots-actualite', 'rfi-voisins-12-bis', 'rfi-regards-droits',
    ])
  })

  it('reads a registered feed and names its programme on every episode', async () => {
    // An invented feed.
    const item = (id, title) => `<item><guid>${id}</guid><title>${title}</title><link>https://publisher.test/${id}</link><itunes:duration>00:04:00</itunes:duration><enclosure url="https://audio.test/${id}.mp3" type="audio/mpeg"/></item>`
    const fetch = vi.fn(async () => new Response(`<?xml version="1.0"?><rss><channel><title>Inventé</title>${item('ep-1', 'Premier')}${item('ep-2', 'Deuxième')}</channel></rss>`, { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    const [source] = DAILY_LISTENING_SOURCES
    const episodes = await fetchApprovedFeed(source)
    expect(fetch).toHaveBeenCalledWith(source.feedUrl, expect.anything())
    expect(episodes.map((episode) => [episode.id, episode.source])).toEqual([['ep-1', source.name], ['ep-2', source.name]])
  })

  it('refuses a feed that is not registered, and words an offline or failed request', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(fetchApprovedFeed({ id: 'unknown', feedUrl: 'https://example.test/feed' })).rejects.toThrow(/批准登记表/)
    expect(fetch).not.toHaveBeenCalled()
    const [source] = DAILY_LISTENING_SOURCES
    fetch.mockImplementation(async () => { throw new TypeError('fetch failed') })
    await expect(fetchApprovedFeed(source)).rejects.toThrow(/网络连接失败/)
    fetch.mockImplementation(async () => new Response('', { status: 503 }))
    await expect(fetchApprovedFeed(source)).rejects.toThrow(/读取失败（503）/)
  })
})
