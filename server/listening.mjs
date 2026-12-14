import { XMLParser } from 'fast-xml-parser'
import { JSDOM } from 'jsdom'

export const RFI_FEED_URL = 'https://francaisfacile.rfi.fr/fr/podcasts/journal-en-fran%C3%A7ais-facile/podcast'
const ALLOWED_HOST = 'francaisfacile.rfi.fr'
const transcriptCache = new Map()

function assertRfiUrl(rawUrl) {
  const url = new URL(rawUrl)
  if (url.protocol !== 'https:' || url.hostname !== ALLOWED_HOST) {
    throw new Error('当前只支持 RFI Français Facile 官方节目页。')
  }
  return url
}

function normalizeText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

// RFI's CMS sometimes encodes an entity twice (« 4&amp;nbsp;euros »), so textContent still reads « 4&nbsp;euros ».
// Decode only what is shaped like an entity; a textarea parses its content as text, so nothing else is interpreted.
function decodeLeftoverEntities(value, document) {
  return String(value ?? '').replace(/&(?:[a-z][a-z0-9]{1,31}|#\d{1,7}|#x[0-9a-f]{1,6});/giu, (entity) => {
    const area = document.createElement('textarea')
    area.innerHTML = entity
    return area.value
  })
}

function pickEnclosure(item) {
  const enclosure = item?.enclosure
  if (typeof enclosure === 'string') return enclosure
  if (typeof enclosure?.['@_url'] === 'string') return enclosure['@_url']
  return ''
}

export function parseRfiFeed(xml) {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' })
  const parsed = parser.parse(xml)
  const items = parsed?.rss?.channel?.item
  const list = Array.isArray(items) ? items : items ? [items] : []
  return list.slice(0, 30).map((item, index) => ({
    id: normalizeText(item.guid?.['#text'] ?? item.guid ?? item.link ?? `rfi-${index}`),
    title: normalizeText(item.title),
    description: normalizeText(item.description).replace(/<[^>]*>/g, ''),
    publishedAt: normalizeText(item.pubDate),
    duration: normalizeText(item['itunes:duration']),
    pageUrl: normalizeText(item.link),
    audioUrl: pickEnclosure(item),
    source: 'RFI · Journal en français facile',
  })).filter((item) => item.title && item.pageUrl && item.audioUrl)
}

export async function fetchRfiFeed() {
  const response = await fetch(RFI_FEED_URL, {
    headers: { 'User-Agent': 'Parcours/0.2 (+local learning app)' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`RFI 节目列表读取失败（${response.status}）。`)
  return parseRfiFeed(await response.text())
}

export function extractRfiTranscript(html, pageUrl, { minimumCharacters = 80 } = {}) {
  const dom = new JSDOM(html, { url: pageUrl })
  const document = dom.window.document
  const root = document.querySelector('.t-content__transcription, .m-transcription')
  if (!root) throw new Error('这个节目页暂未提供可读取的官方转录。')
  root.querySelectorAll('script, style, a, button, svg').forEach((node) => node.remove())
  let transcript = normalizeText(decodeLeftoverEntities(root.textContent, document))
  transcript = transcript.replace(/^Transcription\s*/i, '').replace(/^Ouvrir le PDF\s*/i, '').trim()
  if (transcript.length < minimumCharacters) throw new Error('官方转录内容过短，无法建立听写练习。')
  return transcript
}

/**
 * What the programme page says about the episode besides its transcript: the summary, who presents it,
 * its subjects, and the transcript in the page's own paragraphs. Read from the page's JSON-LD and meta tags;
 * anything the page does not give is left out.
 */
export function extractRfiDetails(html, pageUrl) {
  const dom = new JSDOM(html, { url: pageUrl })
  const document = dom.window.document
  const clean = (value) => normalizeText(decodeLeftoverEntities(value, document))
  const blocks = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((node) => {
    try { const data = JSON.parse(node.textContent ?? ''); return Array.isArray(data) ? data : Array.isArray(data?.['@graph']) ? data['@graph'] : [data] } catch { return [] }
  }).filter((block) => block && typeof block === 'object')
  const article = blocks.find((block) => block.author || block.headline) ?? {}
  const list = (value) => (Array.isArray(value) ? value : value ? [value] : [])
  const meta = (selector) => document.querySelector(selector)?.getAttribute('content')
  const description = clean(typeof article.description === 'string' ? article.description : meta('meta[name="description"]')).slice(0, 1200)
  const authors = [...new Set(list(article.author).map((author) => clean(typeof author === 'string' ? author : author?.name)).filter(Boolean))].slice(0, 6)
  const tags = [...new Set(list(typeof article.keywords === 'string' ? article.keywords.split(',') : article.keywords).map(clean).filter(Boolean))].slice(0, 8)
  const root = document.querySelector('.t-content__transcription, .m-transcription')
  root?.querySelectorAll('script, style, a, button, svg').forEach((node) => node.remove())
  const paragraphs = root ? [...root.querySelectorAll('p')].map((node) => clean(node.textContent)).filter((text) => text && !/^(Transcription|Ouvrir le PDF)$/iu.test(text)).slice(0, 400) : []
  dom.window.close()
  return { description, authors, tags, paragraphs }
}

/** The episode page's details with its transcript (one fetch of the official page, cached with the transcript). */
export async function rfiEpisodeDetails(rawUrl, options = {}) {
  const url = assertRfiUrl(rawUrl)
  const transcript = await fetchRfiTranscript(url.href, options)
  const cached = transcriptCache.get(url.href)
  return { transcript, title: cached?.title ?? '', ...(cached?.details ?? { description: '', authors: [], tags: [], paragraphs: [] }) }
}

export async function fetchRfiTranscript(rawUrl, options = {}) {
  const url = assertRfiUrl(rawUrl)
  const cached = transcriptCache.get(url.href)
  if (cached && !options.fresh && cached.transcript.length >= (options.minimumCharacters ?? 80)) { options.onMetadata?.({ title: cached.title }); return cached.transcript }
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Parcours/0.2 (+local learning app)' },
    signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
    ...(options.fresh ? { redirect: 'error' } : {}),
  })
  if (!response.ok) throw new Error(`RFI 转录读取失败（${response.status}）。`)
  const html = await response.text()
  const transcript = extractRfiTranscript(html, url.href, options)
  const dom = new JSDOM(html, { url: url.href })
  const title = normalizeText(decodeLeftoverEntities(dom.window.document.querySelector('h1')?.textContent
    || dom.window.document.querySelector('meta[property="og:title"]')?.getAttribute('content'), dom.window.document)).slice(0, 500)
  dom.window.close()
  let details
  try { details = extractRfiDetails(html, url.href) } catch { details = undefined }
  transcriptCache.set(url.href, { transcript, title, details })
  options.onMetadata?.({ title })
  return transcript
}
