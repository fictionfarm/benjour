import { parseRfiFeed } from './listening.mjs'

const RFI_TERMS_URL = 'https://www.rfi.fr/fr/p/mentions-l%C3%A9gales/'

export const DAILY_LISTENING_SOURCES = [
  {
    id: 'rfi-journal-facile', name: 'RFI · Journal en français facile', kind: 'radio',
    feedUrl: 'https://francaisfacile.rfi.fr/fr/podcasts/journal-en-fran%C3%A7ais-facile/podcast',
    publisherUrl: 'https://francaisfacile.rfi.fr/fr/podcasts/journal-en-fran%C3%A7ais-facile/',
    levelRange: 'B1–B2', typicalDuration: '10 分钟', updateMode: 'active',
  },
  {
    id: 'rfi-la-puce', name: 'RFI · La Puce à l’oreille', kind: 'radio',
    feedUrl: 'https://francaisfacile.rfi.fr/fr/podcasts/la-puce-%C3%A0-l-oreille/podcast',
    publisherUrl: 'https://francaisfacile.rfi.fr/fr/podcasts/la-puce-%C3%A0-l-oreille/',
    levelRange: 'B1–B2', typicalDuration: '约 5 分钟', updateMode: 'active',
  },
  {
    id: 'rfi-un-mot', name: 'RFI · Un mot, une histoire', kind: 'podcast',
    feedUrl: 'https://francaisfacile.rfi.fr/fr/podcasts/un-mot-une-histoire/podcast',
    publisherUrl: 'https://francaisfacile.rfi.fr/fr/podcasts/un-mot-une-histoire/',
    levelRange: 'B1–B2', typicalDuration: '3–4 分钟', updateMode: 'active',
  },
  {
    id: 'rfi-nouvelles-12-bis', name: 'RFI · Des nouvelles du 12 bis', kind: 'podcast',
    feedUrl: 'https://francaisfacile.rfi.fr/fr/podcasts/des-nouvelles-du-12-bis-le-podcast-en-fran%C3%A7ais/podcast',
    publisherUrl: 'https://francaisfacile.rfi.fr/fr/podcasts/des-nouvelles-du-12-bis-le-podcast-en-fran%C3%A7ais/',
    levelRange: 'A2–B1', typicalDuration: '3–5 分钟', updateMode: 'active',
  },
  {
    id: 'rfi-mots-actualite', name: 'RFI · Les mots de l’actualité', kind: 'radio',
    feedUrl: 'https://francaisfacile.rfi.fr/fr/podcasts/les-mots-de-l-actualit%C3%A9/podcast',
    publisherUrl: 'https://francaisfacile.rfi.fr/fr/podcasts/les-mots-de-l-actualit%C3%A9/',
    levelRange: 'B1–B2', typicalDuration: '约 3 分钟', updateMode: 'archive',
  },
  {
    id: 'rfi-voisins-12-bis', name: 'RFI · Les voisins du 12 bis', kind: 'podcast',
    feedUrl: 'https://francaisfacile.rfi.fr/fr/podcasts/les-voisins-du-12-bis-le-podcast-en-fran%C3%A7ais/podcast',
    publisherUrl: 'https://francaisfacile.rfi.fr/fr/podcasts/les-voisins-du-12-bis-le-podcast-en-fran%C3%A7ais/',
    levelRange: 'A2–B1', typicalDuration: '情境短剧', updateMode: 'archive', minimumSeconds: 60,
  },
  {
    id: 'rfi-regards-droits', name: 'RFI · Regards croisés sur les droits humains', kind: 'podcast',
    feedUrl: 'https://francaisfacile.rfi.fr/fr/podcasts/regards-crois%C3%A9s-sur-la-d%C3%A9claration-universelle-des-droits-de-l-homme/podcast',
    publisherUrl: 'https://francaisfacile.rfi.fr/fr/podcasts/regards-crois%C3%A9s-sur-la-d%C3%A9claration-universelle-des-droits-de-l-homme/',
    levelRange: 'B2', typicalDuration: '6–20 分钟', updateMode: 'archive',
  },
].map((source) => ({
  ...source,
  feedType: 'rss',
  termsUrl: RFI_TERMS_URL,
  transcriptSource: 'publisher-official',
  approved: true,
}))

function readableFailure(error) {
  const message = error instanceof Error ? error.message : ''
  if (/aborted|abort|timeout|timed out/i.test(message)) return '连接超时'
  if (!message || /fetch failed|network/i.test(message)) return '网络连接失败'
  return message
}

export async function fetchApprovedFeed(source) {
  if (!DAILY_LISTENING_SOURCES.some((candidate) => candidate.id === source?.id && candidate.feedUrl === source.feedUrl)) {
    throw new Error('来源不在批准登记表中。')
  }
  let response
  try {
    response = await fetch(source.feedUrl, {
      headers: { 'User-Agent': 'Parcours/0.4 (+local learning app)' },
      signal: AbortSignal.timeout(12_000),
    })
  } catch (error) {
    throw new Error(`${source.name} RSS ${readableFailure(error)}。`, { cause: error })
  }
  if (!response.ok) throw new Error(`${source.name} RSS 读取失败（${response.status}）。`)
  return parseRfiFeed(await response.text()).map((episode) => ({ ...episode, source: source.name }))
}
