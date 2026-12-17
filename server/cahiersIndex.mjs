// Incremental Cahiers du cinéma index, ported from script/configure_private_library.py
// so the installed app can add new issues from Apple Books without Python.
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { refuseLinks, temporaryBeside } from './safeFiles.mjs'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { joinHyphenatedLines } from './lineHyphens.mjs'
import { parseCahiersToc } from './cahiers-toc.mjs'
import { agreedLines, capLetter, dropCaps, lineInk, paperTone, scanItems, settleScan, textRegions, withDropCaps, withoutPictureWords } from './cahiers-scan.mjs'
import { PARAGRAPH, readCahiersPage, segmentCahiersIssue } from './cahiers-segment.mjs'

const LIGATURE_FIXES = [
  [/\bilm/giu, 'film'], [/\bidèle/giu, 'fidèle'], [/\bOice\b/giu, 'Office'], [/\binalement/giu, 'finalement'],
  [/\bine\b/giu, 'fine'], [/\bines\b/giu, 'fines'], [/\bdéinition/giu, 'définition'], [/\bdéini/giu, 'défini'],
  [/\bdifér/giu, 'différ'], [/\bafaire/giu, 'affaire'], [/\bafect/giu, 'affect'], [/\bofr/giu, 'offr'],
  [/\befet/giu, 'effet'], [/\befect/giu, 'effect'], [/\binsufer/giu, 'insuffer'], [/\bproil/giu, 'profil'],
  [/\bconie/giu, 'confie'], [/\bconiser/giu, 'confiser'], [/\bille/giu, 'fille'], [/\bselie/giu, 'selfie'],
  [/\bmaléi/giu, 'maléfi'], [/\biltre/giu, 'filtre'], [/\binlu/giu, 'influ'], [/\blux\b/giu, 'flux'],
  [/\btraic/giu, 'trafic'], [/\balux/giu, 'afflux'], [/\beic/giu, 'effic'], [/\bigu/giu, 'figu'],
  [/\bsoule/giu, 'souffle'], [/\bgrefe/giu, 'greffe'], [/\bboufon/giu, 'bouffon'], [/\bindéchifr/giu, 'indéchiffr'],
  [/\bafolement/giu, 'affolement'], [/\befondr/giu, 'effondr'], [/\bidentii/giu, 'identifi'], [/\bcoif/giu, 'coiff'],
  [/\beigie/giu, 'effigie'], [/\bdifus/giu, 'diffus'], [/\binofens/giu, 'inoffens'], [/\bboufe\b/giu, 'bouffe'],
  [/\bsacriier/giu, 'sacrifier'], [/\bréairm/giu, 'réaffirm'], [/\beniler/giu, 'enfiler'], [/\bvériier/giu, 'vérifier'],
  [/\bqualii/giu, 'qualifi'], [/\bini\b/giu, 'fini'], [/\bain de\b/giu, 'afin de'], [/\beforce/giu, 'efforce'],
  [/\bpréixe/giu, 'préfixe'], [/\biction\b/giu, 'fiction'], [/\binit\b/giu, 'finit'], [/\bconian/giu, 'confian'],
  [/\bdific/giu, 'diffic'], [/\bafreux/giu, 'affreux'], [/\bleuron/giu, 'fleuron'], [/\blamme/giu, 'flamme'],
  [/\blamboy/giu, 'flamboy'], [/\blamenc/giu, 'flamenc'], [/\blagrant/giu, 'flagrant'], [/\bluid/giu, 'fluid'],
  [/\bleuve/giu, 'fleuve'], [/\bleuri/giu, 'fleuri'], [/\blash-back/giu, 'flash-back'], [/\blo-i\b/giu, 'lo-fi'],
  [/\blegme/giu, 'flegme'], [/\bafranchi/giu, 'affranchi'], [/\brelet/giu, 'reflet'], [/\befort/giu, 'effort'],
  [/\befac/giu, 'effac'], [/\bbufet/giu, 'buffet'], [/\bcamoul/giu, 'camoufl'], [/\brenilent/giu, 'reniflent'],
  [/\braréi/giu, 'raréfi'], [/\binanc/giu, 'financ'], [/\binirm/giu, 'infirm'], [/\binsule/giu, 'insuffle'],
  [/\bixes\b/giu, 'fixes'], [/\binals\b/giu, 'finals'], [/\bartiice/giu, 'artifice'], [/\binal(e|es)?\b/giu, 'final$1'],
  [/\binaux\b/giu, 'finaux'], [/\bixité\b/giu, 'fixité'], [/\bGrifith\b/giu, 'Griffith'], [/\bmèmes\b/giu, 'mêmes'],
  [/\b(sur le|au|du|par le) il\b/giu, '$1 fil'],
]

const LITERAL_FIXES = {
  'R écemment': 'Récemment', 'L e mot': 'Le mot', 'S i l’on': 'Si l’on', 'F in mai': 'Fin mai', 'U ne': 'Une',
  'P armi': 'Parmi', 'C’ est': 'C’est', 'T out': 'Tout', 'Y ouTube': 'YouTube', 'TikT ok': 'TikTok',
  Netlix: 'Netflix', 'Chat GPT': 'ChatGPT', 'il ne suit pas': 'il ne suffit pas', 'sans in': 'sans fin',
  'à la in': 'à la fin', 'ne suit jamais': 'ne suffit jamais', 'sur le il': 'sur le fil', 'science-iction': 'science-fiction',
  mèmes: 'mêmes', 'maléfiq ue': 'maléfique', 'D iicile': 'Difficile', 'diici lement': 'difficilement',
  'Sacr iice': 'Sacrifice', 'son ils': 'son fils', 'ses ils': 'ses fils',
}

const LOST_F_EXCEPTIONS = new Set(['ishii', 'miike', 'morii', 'oshii', 'sharii', 'viskovskii', 'yoshii'])
const LETTER = 'A-Za-zÀ-ÿ'

function restoreLostFLigatures(text) {
  return text.replace(new RegExp(`(?<![${LETTER}])[${LETTER}]+(?![${LETTER}])`, 'gu'), (word) => {
    const lower = word.toLowerCase()
    if (!lower.includes('ii') || LOST_F_EXCEPTIONS.has(lower) || (lower.length <= 6 && /^[ivxlcdm]+e?$/u.test(lower))) return word
    return word.replace(/ii/gu, 'ifi')
  })
}

/** Joins the lines of a story whose letters were read from the glyphs: nothing is guessed about lost ligatures. */
export function printedText(text) {
  return joinHyphenatedLines(text.replaceAll('\u00a0', ' ')).replace(/\s+/gu, ' ').trim()
    // The superscript of « 75e édition » is drawn with a small capital.
    .replace(/(?<=\d)E(?=\s\p{Ll})/gu, 'e')
    // Years and scores divided at their hyphen: « 1968-\n2015 ».
    .replace(/(?<=\d)- (?=\d)/gu, '-')
    .replace(/(?<!\p{L})no (?=\d)/gu, 'nº ').replace(/(?<!\d)1er(?=\p{Ll})/gu, '1er ')
    // « 2 J’ai rencontré… »: the number of the question answered, hung before the first word.
    .replace(/^(\d{1,2})(?=\p{Lu}[\p{Ll}’ ])/u, '$1 ')
    // Centuries in small capitals come out of the text layer in lower case.
    .replace(/(?<![\p{L}’'])(?:x(?:v?i{0,3}|i[vx]|xi{0,2}|v))(?:es?|E)(?= (?:siècles?|et|ou|au|puis|arrondissement|dont|du|Reich|République)(?!\p{L})|[-–,.)])/gu, (number) => number.replace(/^[xvi]+/u, (digits) => digits.toUpperCase()).replace(/E$/u, 'e'))
    .replace(/(?<=(?<!\p{L})X[IVX]*) (?=e siècle)/gu, '')
    // An address broken at the end of a line.
    .replace(/(?<=\p{L}@) (?=\p{L})/gu, '').replace(/(?<=(?:https?:|www\.)\S*\/) (?=[\p{Ll}\d][^\s]*[-/.])/gu, '').replace(/(?<=https?:\S*=) (?=\S)/gu, '').replace(/(?<=\p{L}\.) (?=(?:fr|com|org|net|ar)(?![\p{L}’']))/gu, '')
    .replace(/(?<=\p{L}),(?=\p{L})/gu, ', ')
    .replace(/(?<![\p{L}’'])(i{2,3}|iv|v)e(?= (?:Reich|République|siècles?)(?!\p{L}))/gu, (_, digits) => `${digits.toUpperCase()}e`)
    // Guillemets stand apart from what they hold, also where the page kerns the space away.
    .replace(/«(?=[^\s])/gu, '« ').replace(/(?<=[^\s«])»/gu, ' »')
    // The number of a note is set against the word it follows.
    .replace(/(?<=[\p{Ll}»]) (?=[⁰¹²³⁴-⁹]+(?:[\s.,;:!?»)]|$))/gu, '')
    // The sign of a picture credit beside the column.
    .replace(/\s*©$/u, '')
    .replace(/ (?=[,)\]]|\.(?![.\d]))/gu, '')
    // No space typed between two sentences: « la lampe tourne.Et le phare… ».
    .replace(/(?<=[\p{Ll})»]\.)(?=\p{Lu}\p{Ll}* \p{Ll})/gu, ' ')
    // A space typed on the wrong side of an apostrophe or a bracket: « d’ Arnaud », « l ’espace », « ( La ».
    .replace(/(?<![\p{L}\d’])((?:[cdjlmnst]|qu|jusqu|lorsqu|puisqu|quoiqu))( ?’ ?)(?=[\p{L}\d«])/giu, '$1’')
    .replace(/(?<=\p{L})\( (?=\p{L})/gu, ' (').replace(/(?<=[([]) (?=\S)/gu, '')
}

/** The same for recognised text, whose thin spaces around marks come and go from line to line. */
export function recognisedText(text) {
  // A dash that closes a line stands apart from the word before it; a hyphen does not.
  return printedText(text.replace(/(?<=\S)[ \t]+[-—][ \t]*\n/gu, ' –\n').replace(/(?<!\p{L})Á(?=\s)/gu, 'À')).replace(/«\s*/gu, '« ').replace(/(?<=[^\s«])\s*»/gu, ' »').replace(/»(?=[\p{L}\d])/gu, '» ')
    .replace(/(?<=[\p{L}\p{M}\d»)\]’.])\s*([?!;])(?=\s|$|[»)])/gu, ' $1').replace(/(?<=[\p{L}\p{M}\d»)\]])\s*:(?=\s)/gu, ' :')
    .replace(/(?<!\p{L})n[°ºo]\s*(?=\d)/gu, 'nº ').replace(/\.{3}/gu, '…').replace(/(?<=\s)-(?=[\s,;.)])/gu, '–')
    .replace(/(?<=\d)[€c°](?= (?:édition|anniversaire|siècle|chambre|arrondissement|étage))/gu, 'e')
    // Quotation marks inside a quotation lose their shape, and a capital its accent.
    .replace(/"([^"]{1,200})"/gu, '“$1”').replace(/(?<=^|[.!?…»:–«] ?)A(?= (?:travers|partir|la|l’|ce|cet|cette|chaque|côté|force|propos|moins|mesure|peine|défaut)(?!\p{L}))/gu, 'À')
    .replace(/(?<!\p{L})Etat(?=s?(?!\p{L}))/gu, 'État')
    // A closing guillemet set close reads as a stray i; a superscript as a quotation mark.
    .replace(/(?<=\p{L}) i(?=[\s,;:.]|$)/gu, ' »').replace(/(?<![\d\p{L}])1\s?[ªº"”](?=\s\p{Ll})/gu, '1er').replace(/\b(XV|XVI|XVII|XVIII|XIX|XX[Il1]|XX)\s?[I°ºª"”e]?(?= siècle)/gu, (_, number) => `${number.replace(/[l1]/gu, 'I')}e`)
}

export function cleanText(text) {
  let value = text.replaceAll('­', '').replaceAll(' ', ' ')
  value = joinHyphenatedLines(value)
  value = value.replace(/\s*\n\s*/gu, ' ')
  value = restoreLostFLigatures(value)
  for (const [source, target] of LIGATURE_FIXES) value = value.replace(source, target)
  for (const [source, target] of Object.entries(LITERAL_FIXES)) value = value.replaceAll(source, target)
  return value.replace(/\s+/gu, ' ').replace(/^[ \n]+|[ \n]+$/gu, '')
}

const READER_FIXES = [
  [/\bictions?\b/gu, (word) => `f${word}`], [/\bdéi(er|ait|aient|ent|é|ée|és|ées|ant)\b/gu, 'défi$1'],
  // A lost fi after a hyphen or before a short word: « petitils », « dans cette in », « Vers la in ».
  [/\bpetit(s?)[‑-]?ils\b/gu, 'petit$1-fils'], [/\bpetite(s?)[‑-]?ille(s?)\b/gu, 'petite$1-fille$2'],
  [/\b(la|cette|une|sa|ta|ma|leur|en|à la|de la) in\b(?![’'-])/gu, '$1 fin'],
  [/\biniltr/gu, 'infiltr'], [/\binluen/gu, 'influen'], [/\bréléch/gu, 'réfléch'], [/\bsuisa/gu, 'suffisa'],
  [/\bsuit\b(?= (?:de|à|pas))/gu, 'suffit'], [/\bconlit/gu, 'conflit'], [/\bdéil/gu, 'défil'],
]

/**
 * Display clean-up for a page of magazine text: drops the running head and
 * folio, rejoins a split drop cap, and repairs common lost fi/fl ligatures
 * (not in a text whose letters were read from the glyphs: there is nothing left to guess).
 */
export function readerText(text, { printedLetters = false } = {}) {
  // Some issues export a ligature as its glyph name: « le /f_ilm », « en/f_in ».
  let value = String(text ?? '').replace(/\/(f(?:_[fil])+)/gu, (_, glyph) => glyph.replaceAll('_', ''))
  // A text read from the glyphs comes without running heads and with its drop caps in place: « À 15 ans » is no folio, « A priori » no split word.
  if (!printedLetters) {
    // Running head and folio, sometimes glued to the issue date: « CAHIER CRITIQUE MAI 202648 ».
    value = value.replace(/^(?:[A-ZÀ-ÖØ-Þ’'&-]+\s){1,4}(?:(?:JANVIER|FÉVRIER|MARS|AVRIL|MAI|JUIN|JUILLET|AOÛT|SEPTEMBRE|OCTOBRE|NOVEMBRE|DÉCEMBRE)\s+20\d{2})?\d{1,3}\s+/u, '')
    // Folio glued to the magazine name or the date, « ÉVÉNEMENT 9CAHIERS DU CINÉMA », « JUILLET-AOÛT 202415 ÉVÉNEMENT »,
    // or a date cut short, « JUILLET- ».
    value = value.replace(/^(?:[A-ZÀ-ÖØ-Þ’'&-]{2,}\s+){0,3}(?:\d{1,3}CAHIERS DU CINÉMA|(?:JUILLET[\s/-]+AOÛT|JANVIER|FÉVRIER|MARS|AVRIL|MAI|JUIN|JUILLET|AOÛT|SEPTEMBRE|OCTOBRE|NOVEMBRE|DÉCEMBRE)[\s-]+20\d{2}\d{1,3})\s+(?:[A-ZÀ-ÖØ-Þ’'&-]{2,}\s+){0,4}/u, '')
      .replace(/^JUILLET\s*[-/]\s+/u, '')
    // A drop cap set apart from its word: « A vant », « L e film », « C ’est » (but « À la », « Y a » are words).
    value = value.replace(/^([A-ZÉ])\s([a-zà-ÿ]{2,})/u, '$1$2').replace(/^([A-XZÉ])\s([a-zà-ÿ](?=[\s’'])|[’'])/u, '$1$2')
    for (const [pattern, replacement] of READER_FIXES) value = value.replace(pattern, replacement)
  }
  // A line-end hyphen kept as a non-breaking hyphen: « por ‑ table », « d’ori‑ gine ».
  value = value.replace(/(\p{Ll})\s?\u2011\s+(\p{Ll})/gu, '$1$2')
  // No space after an elided article or pronoun: « s’ épuise ».
  value = value.replace(/(?<!\p{L})((?:[cdjlmnst]|qu|jusqu|lorsqu|puisqu|quoiqu)[’'])\s+(?=\p{L})/giu, '$1')
  // The euphonic t lost its second hyphen: « murmure-telle » → « murmure-t-elle ».
  value = value.replace(/((?<!\p{L})a|\p{Ll}[ae])-t(elles?|ils?|on)(?!\p{L})/gu, '$1-t-$2')
  // The editorial page also carries the masthead (staff, subscriptions, printer) in its side column.
  value = value.replace(/\s*(?:[\d-]{6,}\s+)?(?:www\.cahiersducinema\.com\s+)?RÉDACTION\s+Rédacteur en chef\b[\s\S]*$/u, (block) => (/Dépôt légal|Commission paritaire|ISBN/u.test(block) ? '' : block))
  // French guillemets and high punctuation never start or end a line on their own.
  return value.replace(/«\s+/gu, '«\u00a0').replace(/\s+([»;:!?])/gu, '\u00a0$1')
}

/**
 * The magazine's fonts map an fi/fl/ff ligature to its last letter only, so the
 * text layer reads « enin », « rélexion », « soufrance ». Each candidate puts an
 * f (or ff) back before one i, l or f; a dictionary decides which one is a word.
 * Self-contained: its source also runs inside the macOS spell-check script.
 */
export function lostLigatureCandidates(word) {
  const candidates = []
  for (let at = 0; at < word.length; at += 1) {
    const letter = word[at].toLowerCase()
    if (letter !== 'i' && letter !== 'l' && letter !== 'f') continue
    for (const insert of at === 0 || letter === 'f' ? ['f'] : ['f', 'ff']) {
      const head = at === 0 && word[0] !== letter ? `${insert.toUpperCase()}${letter}` : `${insert}${word[at]}`
      candidates.push([`${word.slice(0, at)}${head}${word.slice(at + 1)}`, at])
    }
  }
  return candidates
}

const SPELLCHECK_SCRIPT = `ObjC.import('AppKit')
const lostLigatureCandidates = ${lostLigatureCandidates.toString()}
const PREFIXES = ['re', 'ré', 'dé', 'pré', 'in', 'sur', 'co']
function run(argv) {
  const text = argv[0]
  const checker = $.NSSpellChecker.sharedSpellChecker
  const check = (value, start) => checker.checkSpellingOfStringStartingAtLanguageWrapInSpellDocumentWithTagWordCount($(value), start, 'fr', false, 0, null)
  const valid = (value) => Number(check(value, 0).length) === 0
  // A prefixed word the dictionary lacks still counts when its base is a word: re + floraison.
  const prefixed = ([candidate, at]) => PREFIXES.some((prefix) => at >= prefix.length
    && candidate.toLowerCase().startsWith(prefix) && candidate.length - prefix.length >= 5 && valid(candidate.slice(prefix.length)))
  const repairs = (word) => {
    const candidates = lostLigatureCandidates(word)
    const direct = candidates.filter(([candidate]) => valid(candidate))
    return [...new Set((direct.length ? direct : candidates.filter(prefixed)).map(([candidate]) => candidate))]
  }
  const fixes = {}
  const joins = {}
  let start = 0
  while (start < text.length) {
    const range = check(text, start)
    const location = Number(range.location)
    const length = Number(range.length)
    if (!length || location >= text.length) break
    const word = text.slice(location, location + length)
    start = location + length
    if (/^[^a-zà-ÿ]*$/u.test(word.slice(1))) continue
    if (!Object.hasOwn(fixes, word)) fixes[word] = repairs(word)
    // A word broken by stray spacing: « plusieur s ». Names stay as printed.
    const fragment = /^[a-zà-ÿ]/u.test(word) && /^ ([a-zà-ÿ]{1,3})(?![a-zà-ÿ])/u.exec(text.slice(start))
    if (fragment && valid(word + fragment[1])) joins[word + ' ' + fragment[1]] = word + fragment[1]
  }
  return JSON.stringify({ fixes, joins })
}`

/** Asks the macOS French spell checker (on this Mac, no network) which words lost a ligature. */
export function macFrenchSpellcheck(text, { run = execFile, platform = process.platform } = {}) {
  if (platform !== 'darwin') return Promise.resolve(undefined)
  return new Promise((resolvePromise) => {
    // `--` ends osascript's options: article text starting with « -e » or « - » (dialogue) is only ever an argument.
    run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SPELLCHECK_SCRIPT, '--', text], { timeout: 10_000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      if (error) { resolvePromise(undefined); return }
      try { resolvePromise(JSON.parse(stdout)) } catch { resolvePromise(undefined) }
    })
  })
}

const escapePattern = (value) => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')

/**
 * Applies a spell-check report to one text. A word is repaired only when the
 * dictionary accepts exactly one candidate. A capitalised word is often a name or
 * a foreign title (« Rain », « Silent »), so it changes only when the repaired
 * form is attested elsewhere in the magazine (« Truffaut », « enfin »).
 */
export function applyLigatureRepairs(text, report, attested = () => false) {
  let value = String(text ?? '')
  if (!report) return value
  for (const [broken, joined] of Object.entries(report.joins ?? {})) {
    value = value.replace(new RegExp(`(?<!\\p{L})${escapePattern(broken)}(?!\\p{L})`, 'gu'), joined)
  }
  for (const [word, candidates] of Object.entries(report.fixes ?? {})) {
    if (candidates.length !== 1) continue
    const [candidate] = candidates
    if (word[0] !== word[0].toLowerCase() && !attested(candidate) && !attested(candidate.toLowerCase())) continue
    value = value.replace(new RegExp(`(?<!\\p{L})${escapePattern(word)}(?!\\p{L})`, 'gu'), candidate)
  }
  return value
}

/** Repairs lost fi/fl/ff ligatures and split words across an article's pages in one dictionary pass. */
export async function repairLostLigatures(texts, { spellcheck = macFrenchSpellcheck, attested } = {}) {
  const report = texts.some(Boolean) ? await spellcheck(texts.join('\n\n')) : undefined
  return texts.map((text) => applyLigatureRepairs(text, report, attested))
}

const MONTHS = { janvier: 1, février: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, septembre: 9, octobre: 10, novembre: 11, décembre: 12 }
const MONTH_LABELS = { 1: 'Janvier', 2: 'Février', 3: 'Mars', 4: 'Avril', 5: 'Mai', 6: 'Juin', 7: 'Juillet–Août', 8: 'Août', 9: 'Septembre', 10: 'Octobre', 11: 'Novembre', 12: 'Décembre' }

export function issueSortKey(fileName) {
  const name = fileName.normalize('NFC').toLowerCase()
  const year = name.match(/20\d{2}/u)
  if (!year) return 0
  const numeric = name.match(/20\d{2}[_ -](0[1-9]|1[0-2])/u)
  const month = numeric ? Number(numeric[1]) : (Object.entries(MONTHS).find(([label]) => name.includes(label))?.[1] ?? 0)
  return Number(year[0]) * 100 + month
}

export function issueTitle(fileName) {
  const key = issueSortKey(fileName)
  return `Cahiers du cinéma · ${MONTH_LABELS[key % 100] ?? key % 100} ${Math.floor(key / 100)}`
}

const sha1 = (value) => createHash('sha1').update(value, 'utf8').digest('hex')
export const documentId = (fileName) => `cahiers-${sha1(fileName.normalize('NFC')).slice(0, 12)}`

function layoutSegments(line) {
  return [...line.matchAll(/\S(?:.*?\S)?(?=\s{8,}|$)/gu)].map((match) => [match.index, match[0].trim()])
}

function cleanTocTitle(value) {
  return cleanText(value.split(/\b(?:APPEL|Dans le cadre d’un recensement)\b/u)[0].replace(/\s+/gu, ' ')).replace(/^[ .–-]+|[ .–-]+$/gu, '')
}

const SECTION_HEADINGS = [
  ['Courrier des lecteurs', 'courrier des lecteurs'], ['Courrier des lectrices', 'courrier des lectrices'],
  ['Événements', '[eé]v[ée]nements'], ['Événement', '[eé]v[ée]nement'], ['Films du mois', 'films du mois'],
  ['Film du mois', 'film du mois'], ['Cahier critique', 'cahier critique'], ['Journal', 'journal'],
  ['Archives', 'archives'], ['Archive', 'archive'], ['Disparitions', 'disparitions'],
].map(([section, head]) => [section, new RegExp(`^${head}(?:(?:\\s*[·:–—-]\\s*)|\\s+)(\\S.*)$`, 'iu')])

function normalizeArticleHeading(title) {
  for (const [section, pattern] of SECTION_HEADINGS) {
    const match = title.match(pattern)
    if (match) return [match[1].trim(), section]
  }
  return [title, '']
}

export function parseToc(text, pageCount) {
  const lines = text.split('\n')
  const width = Math.max(160, ...lines.map((line) => line.length))
  const boundary = Math.max(62, Math.floor(width * 0.42))
  const columns = [[], []]
  const latest = [null, null]
  for (const line of lines) {
    for (const [offset, raw] of layoutSegments(line)) {
      const column = offset >= boundary ? 1 : 0
      const match = raw.match(/^(\d{1,3})\s+(.+)$/u)
      if (match && Number(match[1]) >= 5 && Number(match[1]) <= pageCount) {
        const item = { page: Number(match[1]), title: match[2].trim() }
        columns[column].push(item)
        latest[column] = item
      } else if (latest[column] && raw.length > 2 && !/^(?:APPEL|©|[A-ZÀ-Ÿ]+\s+20\d{2}|\d{1,3}\b)/u.test(raw)) {
        latest[column].title += ` ${raw}`
      }
    }
  }
  return [...columns[0], ...columns[1]]
    .map((item) => ({ page: item.page, title: cleanTocTitle(item.title) }))
    .filter((item) => item.title.length >= 3 && !/€|www\.|@cahiers/iu.test(item.title))
}

/** Rebuilds a fixed-width text layout (like pypdf's layout mode) from glyph positions. */
export async function layoutText(page) {
  const content = await page.getTextContent()
  const items = content.items.filter((item) => item.str && item.str.trim())
  if (!items.length) return ''
  const heights = items.map((item) => Math.abs(item.transform[3]) || 10).sort((a, b) => a - b)
  const charWidth = heights[Math.floor(heights.length / 2)] * 0.3
  const rows = []
  for (const item of [...items].sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4])) {
    const y = item.transform[5]
    const row = rows.find((candidate) => Math.abs(candidate.y - y) <= 2)
    if (row) row.items.push(item)
    else rows.push({ y, items: [item] })
  }
  return rows.map((row) => {
    let line = ''
    for (const item of row.items.sort((a, b) => a.transform[4] - b.transform[4])) {
      const column = Math.round(item.transform[4] / charWidth)
      if (line.length < column) line = line.padEnd(column, ' ')
      else if (line && !line.endsWith(' ')) line += ' '
      line += item.str
    }
    return line.replace(/\s+$/u, '')
  }).join('\n')
}

async function plainText(page) {
  const content = await page.getTextContent()
  return content.items.map((item) => item.str + (item.hasEOL ? '\n' : '')).join('')
}

const FRONT_MATTER = [
  ['Courrier des lecteurs', /\bCOURRIER DES LECTEURS\b/iu], ['Courrier des lectrices', /\bCOURRIER DES LECTRICES\b/iu],
  ['Archives', /\bARCHIVES\b/iu], ['Top 10 des lecteurs et lectrices', /\bTOP 10\b/iu],
]

function editorialHeading(layout) {
  // Follow the « ÉDITORIAL » column only; the masthead sits in another column.
  const segments = layout.split('\n').flatMap((line) => layoutSegments(line).map(([offset, text]) => ({ offset, text: cleanText(text) })))
  const marker = segments.findIndex((segment) => segment.text.toUpperCase() === 'ÉDITORIAL')
  if (marker < 0) return 'Éditorial'
  const column = segments.slice(marker + 1).filter((segment) => segment.offset >= segments[marker].offset * 0.5).slice(0, 6)
  const byline = column.findIndex((segment) => /^par\s+\S/iu.test(segment.text))
  if (byline < 0) return 'Éditorial'
  const title = column.slice(0, byline).map((segment) => segment.text).join(' ').trim()
  return title ? `${title} ${column[byline].text}` : 'Éditorial'
}

function frontPageTitle(layout, section) {
  const candidates = []
  for (const line of layout.split('\n')) {
    for (const [, fragment] of layoutSegments(line)) {
      const value = cleanText(fragment).replace(/^[ .–—-]+|[ .–—-]+$/gu, '')
      const letters = value.match(/[A-Za-zÀ-ÖØ-öø-ÿŒœÆæ]/gu) ?? []
      if (/^©|COURTESY|PHOTO/iu.test(value) || letters.length < 5 || letters.some((letter) => letter !== letter.toUpperCase())) continue
      if (/CAHIERS DU CINÉMA|JUILLET|JANVIER|FÉVRIER|MARS|AVRIL|MAI|JUIN|AOÛT|SEPTEMBRE|OCTOBRE|NOVEMBRE|DÉCEMBRE/iu.test(value)) continue
      if (FRONT_MATTER.some(([, pattern]) => pattern.test(value))) continue
      if (!candidates.includes(value)) candidates.push(value)
    }
  }
  return section.startsWith('Courrier') ? candidates.slice(0, 2).join(' · ') : ''
}

function pageReadingText(text) {
  return cleanText(text.replace(/\bCAHIERS DU CINÉMA\b/giu, '')
    .replace(/\b(?:JANVIER|FÉVRIER|MARS|AVRIL|MAI|JUIN|JUILLET|AOÛT|SEPTEMBRE|OCTOBRE|NOVEMBRE|DÉCEMBRE)\s+20\d{2}\b/giu, ''))
}


const OCR_COLUMNS = 220

/** The Vision helper ships next to the packaged Node runtime; dev builds use SwiftPM's output. */
export function ocrHelperPath(env = process.env) {
  const candidates = [
    env.PARCOURS_OCR_HELPER,
    join(dirname(process.execPath), 'ParcoursOCR'),
    join(dirname(fileURLToPath(import.meta.url)), '..', 'macos', '.build', 'out', 'Products', 'Debug', 'ParcoursOCR'),
  ]
  return candidates.find((candidate) => candidate && existsSync(candidate))
}

export function runOcr(helper, files, { timeout = 30 * 60_000, env, signal } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(helper, files, { maxBuffer: 64 * 1024 * 1024, timeout, killSignal: 'SIGKILL', ...(signal ? { signal } : {}), ...(env ? { env: { ...process.env, ...env } } : {}) }, (error, stdout) => {
      if (error) { rejectPromise(new Error(`本机文字识别失败：${error.message}`)); return }
      resolvePromise(stdout.split('\n').filter(Boolean).map((line) => JSON.parse(line)))
    })
  })
}

/**
 * Lines of printed text only. Vision also reads words inside photographs and
 * credits set vertically along an image; those come back with low confidence or
 * with a box far taller than its characters are wide.
 */
export function readableOcrLines(lines) {
  return lines.filter((line) => {
    if ((line.confidence ?? 1) < 0.5) return false
    const characters = Math.max(1, String(line.text ?? '').replace(/\s+/gu, '').length)
    return line.h / (line.w / characters) <= 3.5
  })
}

/** Rows of recognised lines placed on a fixed character grid, like a layout text dump. */
export function ocrLayoutText(lines) {
  const rows = []
  for (const line of [...lines].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const centre = line.y + line.h / 2
    const row = rows.find((candidate) => Math.abs(candidate.centre - centre) <= Math.max(0.004, line.h * 0.45))
    if (row) row.items.push(line)
    else rows.push({ centre, items: [line] })
  }
  return rows.map((row) => {
    let text = ''
    for (const item of row.items.sort((a, b) => a.x - b.x)) {
      const column = Math.round(item.x * OCR_COLUMNS)
      if (text.length < column) text = text.padEnd(column, ' ')
      else if (text) text += '        '
      text += item.text
    }
    return text.replace(/\s+$/u, '')
  }).join('\n')
}

/** Column by column, top to bottom; full-width lines stay in vertical order. */
function columnOrder(lines) {
  const body = lines.filter((line) => line.w < 0.6)
  const starts = [...new Set(body.map((line) => Math.round(line.x * 50) / 50))].sort((a, b) => a - b)
  const columns = []
  for (const start of starts) {
    if (!columns.length || start - columns.at(-1) > 0.12) columns.push(start)
  }
  const columnOf = (line) => {
    if (line.w >= 0.6) return -1
    let index = 0
    columns.forEach((start, position) => { if (line.x >= start - 0.02) index = position })
    return index
  }
  return [...lines].sort((a, b) => {
    const left = columnOf(a)
    const right = columnOf(b)
    if (left === -1 || right === -1) return a.y - b.y
    return left - right || a.y - b.y
  })
}

/**
 * Reading order of one scanned page. The running text is read column by column;
 * what sits above it (running head, kicker, title, byline) and below it (film
 * sheet, footer) keeps its top-to-bottom order. Bare folios are dropped.
 */
export function ocrPlainText(lines, { margins = true } = {}) {
  // Running heads, folios and the issue date sit in the top and bottom margins. `margins: false` (书库's
  // scanned books, uploadedBooks.mjs) keeps what is printed there: a book's title often sits that high.
  const kept = lines.filter((line) => !/^\s*\d{1,3}\s*$/u.test(line.text) && (!margins || (line.y > 0.045 && line.y + line.h < 0.958)))
  const heights = kept.filter((line) => line.w >= 0.15 && line.w < 0.6).map((line) => line.h).sort((a, b) => a - b)
  const bodyHeight = heights[heights.length >> 1]
  const isBody = (line) => bodyHeight !== undefined && line.w >= 0.15 && line.w < 0.6 && Math.abs(line.h - bodyHeight) <= bodyHeight * 0.35
  // Running text starts where lines first sit side by side in two columns; a centred title never does.
  const body = kept.filter((line) => isBody(line) && kept.some((other) => other !== line && isBody(other)
    && Math.abs(other.y - line.y) < bodyHeight * 0.6 && Math.abs(other.x - line.x) > 0.15))
  if (body.length < 6) return columnOrder(kept).map((line) => line.text).join('\n')
  const top = Math.min(...body.map((line) => line.y))
  const bottom = Math.max(...body.map((line) => line.y + line.h))
  const byPosition = (a, b) => a.y - b.y || a.x - b.x
  const above = kept.filter((line) => line.y + line.h <= top + 0.002).sort(byPosition)
  const below = kept.filter((line) => line.y >= bottom - 0.002).sort(byPosition)
  const middle = kept.filter((line) => !above.includes(line) && !below.includes(line))
  return [...above, ...columnOrder(middle), ...below].map((line) => line.text).join('\n')
}

// Each block of a scanned page is read at these sizes.
const READING_SIZES = [1, 1.1, 1.25, 1.5, 1.8, 2.2]

/**
 * The text of scanned pages as items with a place, a size and a face (cahiers-scan.mjs). Each column or
 * block is read on its own at several sizes (agreedLines), with its drop caps taken off first and put back after.
 */
async function scannedItems(files, helper, directory) {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas')
  const items = new Map()
  for (const [index, source] of files.entries()) {
    const image = await loadImage(source)
    const canvas = createCanvas(image.width, image.height)
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    const { width, height } = canvas
    const unit = width / 560
    const caps = []
    const crops = []
    const save = (picture, entry) => {
      entry.file = join(directory, `crop-${index}-${crops.length + caps.length}.png`)
      writeFileSync(entry.file, picture.toBuffer('image/png'))
    }
    for (const cap of dropCaps(context.getImageData(0, 0, width, height))) {
      const [w, h, accent] = [cap.x1 - cap.x0 + 1, cap.y1 - cap.y0 + 1, Math.round(unit * 5)]
      // Set at the size of the text, in front of the words it opens: alone it is not recognised.
      const [line, base, scale] = [60 * unit, cap.y0 + 6 * unit, 6.8 * unit / h]
      const letter = createCanvas(Math.ceil((line + 60 * unit) * 2), Math.ceil(40 * unit))
      const ink = letter.getContext('2d')
      ink.fillStyle = '#fff'
      ink.fillRect(0, 0, letter.width, letter.height)
      ink.drawImage(canvas, cap.x1 + 1, base - 9 * unit, line, 11.2 * unit, 40 * unit, 10 * unit, line * 2, 22.4 * unit)
      ink.drawImage(canvas, cap.x0, cap.y0 - accent, w, h + accent, 40 * unit - w * scale * 2 + unit, 28 * unit - (h + accent) * scale * 2, w * scale * 2, (h + accent) * scale * 2)
      const entry = { x: cap.x0 / width, y: cap.y0 / height, w: w / width, h: h / height }
      save(letter, entry)
      caps.push(entry)
      const [r, g, b] = context.getImageData(Math.max(0, cap.x0 - 4), cap.y0, 1, 1).data
      context.fillStyle = `rgb(${r}, ${g}, ${b})`
      context.fillRect(cap.x0 - 2, cap.y0 - accent, w + 4, h + accent + 2)
    }
    const pad = Math.round(6 * unit)
    const paper = paperTone(context.getImageData(0, 0, width, height))
    for (const box of textRegions(context.getImageData(0, 0, width, height))) {
      const [w, h] = [box.x1 - box.x0, box.y1 - box.y0]
      const [r, g, b] = context.getImageData(Math.max(0, box.x0 - 3), Math.max(0, box.y0 - 3), 1, 1).data
      for (const zoom of READING_SIZES) {
        const crop = createCanvas(Math.max(w + pad * 2, 60 * unit) * zoom, (h + pad * 2) * zoom)
        const ink = crop.getContext('2d')
        ink.fillStyle = `rgb(${r}, ${g}, ${b})`
        ink.fillRect(0, 0, crop.width, crop.height)
        ink.drawImage(canvas, box.x0 - 2, box.y0 - 2, w + 4, h + 4, (pad - 2) * zoom, (pad - 2) * zoom, (w + 4) * zoom, (h + 4) * zoom)
        const entry = { box, zoom, width: crop.width, height: crop.height }
        save(crop, entry)
        crops.push(entry)
      }
    }
    // Four at a time: the page is read once per size.
    const pictures = [...caps, ...crops].map((entry) => entry.file)
    const shares = [0, 1, 2, 3].map((share) => pictures.filter((_, at) => at % 4 === share))
    const parts = await Promise.all(shares.map((share) => (share.length ? runOcr(helper, share, { timeout: 5 * 60_000, env: { PARCOURS_OCR_NO_SPLIT: '1' } }) : [])))
    const read = pictures.map((_, at) => parts[at % 4][Math.floor(at / 4)])
    for (const [at, cap] of caps.entries()) cap.text = capLetter(read[at]?.lines?.[0]?.text)
    const readings = crops.map(({ box, zoom, ...crop }, at) => (read[caps.length + at]?.lines ?? []).map((line) => ({
      ...line, block: Math.floor(at / READING_SIZES.length), x: (line.x * crop.width / zoom - pad + box.x0) / width, y: (line.y * crop.height / zoom - pad + box.y0) / height, w: line.w * crop.width / zoom / width, h: line.h * crop.height / zoom / height,
    })))
    const lines = crops.filter((_, at) => at % READING_SIZES.length === 0).flatMap(({ box }, at) => {
      const found = agreedLines(readings.slice(at * READING_SIZES.length, (at + 1) * READING_SIZES.length))
      // The running head may stand on a colour.
      if (box.y1 < 36 * unit) return found
      const tone = (line) => paperTone(context.getImageData(...[line.x * width, line.y * height].map((value) => Math.max(0, Math.floor(value))), ...[line.w * width, line.h * height].map((value) => Math.max(1, Math.ceil(value)))))
      return withoutPictureWords(found.map((line) => ({ ...line, tone: tone(line) })), paper)
    })
    const placed = withDropCaps(readableOcrLines(lines.map((line) => (line.w > 0.3 ? { ...line, confidence: Math.max(line.confidence ?? 1, 0.5) } : line))).map((line) => ({ ...line, ink: lineInk(context, line, { width, height }) })), caps)
    items.set(index + 1, { items: scanItems(placed, { width, height }), images: [], width: 560, height: height / unit })
    for (const { file } of [...caps, ...crops]) rmSync(file, { force: true })
  }
  return items
}

async function ocrPageSource(pdf, fileName, helper, byRegion) {
  const { createCanvas } = await import('@napi-rs/canvas')
  const directory = mkdtempSync(join(tmpdir(), 'parcours-ocr-'))
  try {
    const files = []
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number)
      try {
        const base = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: 1800 / base.width })
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
        await page.render({ canvas, viewport }).promise
        const file = join(directory, `page-${String(number).padStart(3, '0')}.png`)
        writeFileSync(file, canvas.toBuffer('image/png'))
        files.push(file)
      } finally { page.cleanup() }
    }
    const results = []
    for (let offset = 0; offset < files.length; offset += 20) {
      const batch = files.slice(offset, offset + 20)
      // A batch normally takes seconds. If one stalls, read its pages one by one, and a
      // page that still stalls once more without the column re-reads, so one page cannot hold up the issue.
      const read = await runOcr(helper, batch, { timeout: 3 * 60_000 }).catch(() => undefined)
      if (read) { results.push(...read); continue }
      for (const file of batch) {
        const page = await runOcr(helper, [file], { timeout: 60_000 })
          .catch(() => runOcr(helper, [file], { timeout: 60_000, env: { PARCOURS_OCR_NO_SPLIT: '1' } }))
          .catch(() => [{ file, lines: [] }])
        results.push(...page)
      }
    }
    const pages = results.map((result) => readableOcrLines(result.lines ?? []))
    const items = byRegion ? await scannedItems(files, helper, directory) : undefined
    if (pages.every((lines) => !lines.length)) throw new Error(`《${fileName}》识别不到文字。`)
    return {
      layout: async (number) => ocrLayoutText(pages[number - 1] ?? []),
      plain: async (number) => ocrPlainText(pages[number - 1] ?? []),
      items,
      ocr: true,
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

async function hasTextLayer(pdf) {
  for (let number = 1; number <= Math.min(6, pdf.numPages); number += 1) {
    if ((await (await pdf.getPage(number)).getTextContent()).items.some((item) => item.str?.trim())) return true
  }
  return false
}

/** The glyph runs of a page for cahiers-toc.mjs and cahiers-segment.mjs: place, size and the font's own name. */
const concat = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]

/** Where a page paints its pictures: [left, top, right, bottom] in points from the top-left corner. */
export function imageBoxes(operators, height) {
  let matrix = [1, 0, 0, 1, 0, 0]
  const stack = []
  const boxes = []
  for (const [index, fn] of operators.fnArray.entries()) {
    const args = operators.argsArray[index]
    if (fn === OPS.save) stack.push(matrix)
    else if (fn === OPS.restore) matrix = stack.pop() ?? matrix
    else if (fn === OPS.transform) matrix = concat(matrix, args)
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(matrix); if (args?.[0]?.length === 6) matrix = concat(matrix, args[0]) }
    else if (fn === OPS.paintFormXObjectEnd) matrix = stack.pop() ?? matrix
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageXObjectRepeat) {
      const xs = [matrix[4], matrix[4] + matrix[0], matrix[4] + matrix[2], matrix[4] + matrix[0] + matrix[2]]
      const ys = [matrix[5], matrix[5] + matrix[1], matrix[5] + matrix[3], matrix[5] + matrix[1] + matrix[3]]
      boxes.push([Math.min(...xs), height - Math.max(...ys), Math.max(...xs), height - Math.min(...ys)].map((value) => Math.round(value)))
    }
  }
  return boxes
}

/** One glyph as printed. The magazine's fonts name their ligatures after the last letter only (« fi » is « i »,
 *  « ffl » is « l ») and some accented letters after the accent alone, but the glyph keeps the width of what is
 *  drawn and the code of the letter. A soft hyphen that is drawn is a hyphen. */
export function printedGlyph(glyph, font = '') {
  const unicode = glyph.unicode
  if (unicode === '\u00ad' || unicode === '\u2011') return '-'
  if (unicode === '\u203a' && glyph.originalCharCode === 155) return '’'
  if (/^[\p{M}\ufe0f]$/u.test(unicode) && glyph.originalCharCode >= 0xa1 && glyph.originalCharCode <= 0xff) return String.fromCharCode(glyph.originalCharCode)
  if (/Bembo|TradeGothic/u.test(font)) {
    if ((unicode === 'i' || unicode === 'l') && glyph.width >= 430) return `${glyph.width >= 700 ? 'ff' : 'f'}${unicode}`
    if (unicode === 'f' && glyph.width >= 480) return 'ff'
  }
  return /[\ufb00-\ufb06]/u.test(unicode) ? unicode.normalize('NFKC') : unicode.normalize('NFC')
}

// What the text layer and the operators have in common whatever either does to accents, spaces and hyphens.
const glyphKey = (text) => text.normalize('NFKD').replace(/[\p{M}\s\u00ad\u2010\u2011-]/gu, '')

/**
 * The text layer guesses its spaces from the gaps between glyphs, so a line the typesetter stretched comes out
 * as « d u  P r i x ». The drawing operators hold the spaces as they were typed, and the glyphs themselves.
 * Returns a function that gives a piece of the text layer its printed letters and typed spaces.
 */
export function typedSpaces(operators, fontName = () => '') {
  const glyphs = []
  let font = ''
  for (const [index, code] of operators.fnArray.entries()) {
    if (code === OPS.setFont) font = fontName(operators.argsArray[index]?.[0])
    if (code !== OPS.showText && code !== OPS.showSpacedText) continue
    for (const glyph of operators.argsArray[index]?.[0] ?? []) {
      if (typeof glyph === 'number') {
        if (glyph < -180) glyphs.push({ key: '', out: '\u2003', show: index })
        // The typesetter took a stray space back: « ra ccourci » set close again.
        else if (glyph > 220 && glyphs.at(-1)?.out === ' ' && glyphs.at(-1).show === index) glyphs.at(-1).back = true
      }
      else if (glyph?.unicode) {
        if (glyphs.at(-1)?.back && /\p{L}/u.test(glyph.unicode) && /[\p{L}\p{M}-]$/u.test(glyphs.at(-2)?.out ?? '')) glyphs.pop()
        glyphs.push({ key: glyphKey(glyph.unicode), out: printedGlyph(glyph, font), show: index, soft: /^[\p{M}\u00ad]$/u.test(glyph.unicode) })
      }
    }
  }
  let bare = ''
  const places = []
  for (const [index, glyph] of glyphs.entries()) for (const letter of glyph.key) { bare += letter; places.push(index) }
  let cursor = 0
  return (text) => {
    const letters = glyphKey(text)
    if (!letters) {
      // A space the text layer sees between two letters of one string that has none there.
      const [before, after] = [places[cursor - 1], places[cursor]]
      const taken = before !== undefined && after !== undefined && !text.trim() && glyphs[before].show === glyphs[after].show && !glyphs.slice(before, after).some((glyph) => /\s/u.test(glyph.out))
      return taken ? '' : text
    }
    let at = bare.startsWith(letters, cursor) ? cursor : -1
    // A short piece is found anywhere on the page, so it only counts where the last one ended.
    if (at < 0 && letters.length >= 5) at = bare.indexOf(letters, cursor)
    if (at < 0 && letters.length >= 5) at = bare.indexOf(letters)
    if (at < 0) return text
    cursor = at + letters.length
    const first = places[at]
    let last = places[cursor - 1]
    // A hyphen or an accented letter the text layer dropped at the end still belongs to this piece.
    if (/[-\u2010\u2011]\s*$/u.test(text) && glyphs[last + 1]?.out === '-') last += 1
    while (glyphs[last + 1]?.soft && !(glyphs[last + 1].out === '-' && glyphs[last].out === '-')) last += 1
    const lead = /^\s*[-\u2010\u2011]/u.test(text) ? '-' : ''
    const piece = glyphs.slice(first, last + 1)
    const loose = /(?:\p{L} ){3,}\p{L}(?!\p{L})/u.test(text)
    const typed = piece.some((glyph) => glyph.out === ' ')
    // Two words set apart by moving the pen between two strings: the space is only in the text layer.
    const moved = new Set()
    if (!loose) {
      let count = 0
      for (const word of text.trim().split(/\s+/u).slice(0, -1)) { count += glyphKey(word).length; if (count) moved.add(at + count) }
    }
    let found = lead
    let place = at
    for (const [index, glyph] of piece.entries()) {
      if (glyph.key && moved.has(place) && glyph.show !== piece[index - 1]?.show && !/\s$/u.test(found)) found += ' '
      place += glyph.key.length
      // Letters set apart by the pen in a loose line are no more words than the text layer's.
      found += glyph.out === '\u2003' && loose && typed ? '' : glyph.out
    }
    return `${/^\s*/u.exec(text)[0]}${found.replace(/\s+/gu, ' ')}${/\s*$/u.exec(text)[0]}`
  }
}

export async function pageGlyphRuns(page) {
  const viewport = page.getViewport({ scale: 1 })
  // Font names are only known once the page's operators have been read.
  // They also say where the pictures are, so that words printed on a picture are not read as text.
  let images = []
  let operators
  try { operators = await page.getOperatorList(); images = imageBoxes(operators, viewport.height) } catch { /* sizes and places still tell most roles apart */ }
  const content = await page.getTextContent()
  const names = new Map()
  const fontName = (id) => {
    if (!names.has(id)) {
      let name = ''
      try { name = String(page.commonObjs.get(id)?.name ?? '').replace(/^[A-Z]{6}\+/u, '') } catch { /* not loaded */ }
      names.set(id, name)
    }
    return names.get(id)
  }
  const wording = operators ? typedSpaces(operators, fontName) : (text) => text
  const items = content.items.map((item) => {
    const [a, b, c, d, x, y] = item.transform
    return { str: wording(item.str), x, y: viewport.height - y, w: item.width, size: Math.hypot(c, d), font: fontName(item.fontName), rotated: Math.abs(b) > Math.abs(a) * 0.3 + 0.2, eol: Boolean(item.hasEOL) }
  })
  return { items, images, width: viewport.width, height: viewport.height }
}

const ARTICLE_FOCUS = '先从原刊图像建立语境，再在可选中文字中辨认论点、连接词与作者语气。'
const ARTICLE_QUESTION = '作者在这篇文章中提出的核心判断是什么？请用法语摘录一句证据。'

/**
 * An issue cut by its printed contents page (cahiers-toc.mjs, cahiers-segment.mjs). Undefined when the
 * contents page cannot be read from the text layer; the caller then falls back to whole pages.
 * Each article says what it is: kind 'article' (one piece of prose), 'rubrique' (a column of several
 * short pieces), 'list' (rankings, not prose) or 'visual' (pictures with a few words).
 */
async function extractIssueBySommaire(pdf, path, fileName, reading, scanned) {
  const pageCount = pdf.numPages
  const raw = scanned ? new Map([...scanned.pages].map(([number, page]) => [number, { ...page, items: settleScan(page.items) }])) : new Map()
  for (let number = 1; number <= pageCount && !scanned; number += 1) {
    const page = await pdf.getPage(number)
    try { raw.set(number, await pageGlyphRuns(page)) } finally { page.cleanup() }
  }
  let toc = scanned?.toc ?? []
  let tocPage = scanned?.tocPage ?? 0
  for (let number = 2; number <= Math.min(5, pageCount) && !scanned; number += 1) {
    const candidate = parseCahiersToc(raw.get(number).items, { pageCount }).entries
    if (candidate.length > toc.length) { toc = candidate; tocPage = number }
  }
  if (toc.filter((entry) => entry.kind === 'entry').length < 12) return undefined
  const pages = new Map([...raw].map(([number, page]) => [number, readCahiersPage(page.items, { height: page.height, width: page.width, images: page.images })]))
  // Printed page numbers are PDF page numbers unless pages were added or dropped before the contents.
  const shifts = new Map()
  for (const [number, page] of pages) if (page.folio) shifts.set(number - page.folio, (shifts.get(number - page.folio) ?? 0) + 1)
  const offset = [...shifts].sort((left, right) => right[1] - left[1])[0]?.[0] ?? 0
  const { articles: pieces, check } = segmentCahiersIssue({ toc, pages, offset, first: tocPage + 1, pageCount, reading })
  const issueId = documentId(fileName)
  const name = fileName.normalize('NFC')
  const ids = new Set()
  let issueNumber = ''
  for (let number = 1; number <= Math.min(6, pageCount) && !issueNumber; number += 1) issueNumber = raw.get(number).items.map((item) => item.str).join(' ').match(/N[º°]\s*(\d{3})/iu)?.[1] ?? ''
  // Letters a person read differently on the page than the recognition did: { page, from, to }.
  const corrected = (text, number) => (reading?.corrections ?? []).reduce((all, fix) => (fix.page === number && fix.from ? all.replaceAll(fix.from, fix.to) : all), text)
  // The magazine's own paragraphs, one to a line.
  const paragraphs = (text) => text.split(PARAGRAPH).map(scanned ? recognisedText : printedText).filter(Boolean).join('\n')
  const articles = pieces.map((piece, index) => {
    // `text` is the running text alone (with an interview's questions, and the titles inside a column of
    // short pieces); `blocks` keeps every story of the page in reading order with what it is, so the reader
    // can set a standfirst, a lifted quotation, an intertitle, a signature or small print apart from it.
    const withHeadings = piece.kind === 'rubrique'
    const inText = (part) => part.type === 'text' || part.type === 'question' || (withHeadings && part.type === 'heading')
    const parts = new Map(piece.blocks.map((block) => [block.page, block.parts
      .map((part) => ({ type: part.type, text: corrected(paragraphs(part.text), block.page) })).filter((part) => part.text)]))
    if (piece.signature) {
      const last = [...parts.keys()].sort((left, right) => right - left).map((number) => parts.get(number).findLast((part) => part.type === 'text')).find(Boolean)
      if (last) last.text = last.text.replace(new RegExp(`\\s*${escapePattern(piece.signature)}\\s*$`, 'u'), '')
    }
    const spreads = piece.pages.map((number) => {
      const blocks = parts.get(number) ?? []
      const text = blocks.filter(inText).map((part) => part.text).join('\n')
      return { page: number, text, wordCount: text.split(/\s+/u).filter(Boolean).length, ...(blocks.length ? { blocks } : {}), ...(text ? {} : { illustratedOpener: true }) }
    })
    const wordCount = spreads.reduce((sum, spread) => sum + spread.wordCount, 0)
    // The same recipe as the page-range index, so a piece that starts where the contents says keeps its id.
    const digestTitle = (piece.front || (reading && piece.tocPage === undefined)) && index === 0 && /^[ée]ditorial$/iu.test(piece.section) ? 'Éditorial et courrier des lecteurs' : piece.lineTitle ?? piece.title
    let id = `article-${sha1(`${name}|${piece.tocPage !== undefined ? piece.tocPage + offset : piece.startPage}|${digestTitle}`).slice(0, 14)}`
    if (ids.has(id)) id = `article-${sha1(`${name}|${piece.startPage}|${digestTitle}|${index}`).slice(0, 14)}`
    ids.add(id)
    const credits = piece.credits.map((sheet) => printedText(sheet)).filter(Boolean).join(' ')
    return {
      id, issueId, title: piece.title, ...(piece.section ? { section: piece.section } : {}), author: piece.author,
      kind: piece.kind,
      ...(piece.authorSource ? { authorSource: piece.authorSource } : {}),
      ...(piece.group ? { group: piece.group } : {}),
      ...(piece.tag ? { tag: piece.tag } : {}),
      ...(piece.headline ? { headline: piece.headline } : {}),
      ...(piece.tocPage !== undefined ? { tocPage: piece.tocPage } : {}),
      level: wordCount < 900 ? 'B1' : 'B2', pages: piece.pages,
      readMinutes: Math.max(3, Math.ceil(wordCount / 180)),
      cadenceDays: wordCount > 1800 || piece.pages.length > 4 ? 2 : 1, wordCount,
      focusZh: ARTICLE_FOCUS, questionZh: ARTICLE_QUESTION,
      ...(credits ? { credits } : {}),
      ...(piece.edges ? { edges: piece.edges } : {}),
      spreads,
    }
  })
  const lastTextPage = Math.max(0, ...articles.flatMap((article) => article.spreads.filter((spread) => spread.text).map((spread) => spread.page)))
  return {
    id: issueId, title: issueTitle(fileName), number: issueNumber, fileName: name,
    bytes: statSync(path).size, articles, pageCount, indexedThroughPage: lastTextPage || pageCount,
    segmentation: 'sommaire', printedLetters: true, ...(reading ? { readOnPages: true } : {}), ...(scanned ? { textSource: 'ocr' } : {}),
    sommaire: toc.map(({ kind, section, group, page, title, tail, author }) => ({ kind, section, ...(group ? { group } : {}), ...(page !== undefined ? { page } : {}), title, ...(tail ? { tail } : {}), ...(author ? { author } : {}) })),
    check: { tocPage, pageOffset: offset, ...check },
  }
}

export async function extractIssue(path, fileName, options = {}) {
  const data = new Uint8Array(readFileSync(path))
  const task = getDocument({ data, verbosity: 0, isEvalSupported: false, useSystemFonts: false })
  const pdf = await task.promise
  try {
    const pageCount = pdf.numPages
    const page = (number) => pdf.getPage(number)
    let source = { layout: async (number) => layoutText(await page(number)), plain: async (number) => plainText(await page(number)), ocr: false }
    const textLayer = await hasTextLayer(pdf)
    if (textLayer && options.segmentation !== 'pages') {
      const issue = await extractIssueBySommaire(pdf, path, fileName, options.reading)
      if (issue) return issue
    }
    if (!textLayer) {
      // Scanned issues have no text layer: render each page and read it with Vision on this Mac.
      const helper = options.ocrHelper ?? ocrHelperPath()
      if (!helper) throw new Error(`《${fileName}》是扫描版，需要本机文字识别组件。`)
      source = options.scan ?? await ocrPageSource(pdf, fileName, helper, Boolean(options.reading))
    }
    let entries = []
    let contentsPage = 0
    for (let index = 2; index <= Math.min(5, pageCount); index += 1) {
      const candidate = parseToc(await source.layout(index), pageCount)
      if (candidate.length > entries.length) { entries = candidate; contentsPage = index }
    }
    if (entries.length < 12) throw new Error(`无法识别《${fileName}》的目录页。`)
    if (source.ocr && options.reading && options.segmentation !== 'pages') {
      const toc = entries.map(({ page: number, title }) => {
        const signed = /\s+par\s+([^·]{2,90})$/iu.exec(title)
        return { kind: 'entry', section: '', page: number, title: (signed ? title.slice(0, signed.index) : title).trim(), tail: '', author: signed?.[1].trim() ?? '' }
      })
      const issue = await extractIssueBySommaire(pdf, path, fileName, options.reading, { pages: source.items, toc, tocPage: contentsPage })
      if (issue) return issue
    }
    const grouped = new Map()
    for (const entry of entries) grouped.set(entry.page, [...(grouped.get(entry.page) ?? []), entry.title])
    let starts = [...grouped.keys()].sort((a, b) => a - b)
    const editorialInjected = starts[0] > 5
    if (editorialInjected) {
      grouped.set(5, [editorialHeading(await source.layout(5))])
      let active = ''
      for (let number = 6; number < starts[0]; number += 1) {
        const layout = await source.layout(number)
        const section = FRONT_MATTER.find(([, pattern]) => pattern.test(layout))?.[0] ?? ''
        if (!section || section === active) continue
        active = section
        const title = frontPageTitle(layout, section)
        grouped.set(number, [title ? `${section} · ${title}` : section])
      }
      starts = [...grouped.keys()].sort((a, b) => a - b)
    }
    const pages = new Map()
    for (let number = 5; number <= pageCount; number += 1) pages.set(number, pageReadingText(await source.plain(number)))
    const textPages = [...pages].filter(([, text]) => (text.match(/[A-Za-zÀ-ÖØ-öø-ÿŒœÆæ]/gu) ?? []).length >= 40).map(([number]) => number)
    const lastTextPage = textPages.length ? Math.max(...textPages) : starts.at(-1)
    starts = starts.filter((start) => start <= lastTextPage)
    // The cover usually carries « N° 834 »; on scanned issues it can be set vertically, so look at the first pages too.
    let issueNumber = ''
    for (let number = 1; number <= Math.min(6, pageCount) && !issueNumber; number += 1) issueNumber = (await source.plain(number)).match(/N[º°]\s*(\d{3})/iu)?.[1] ?? ''
    const issueId = documentId(fileName)
    const articles = starts.map((start, index) => {
      const end = index + 1 < starts.length ? starts[index + 1] - 1 : lastTextPage
      const range = Array.from({ length: end - start + 1 }, (_, offset) => start + offset)
      let title = [...new Set(grouped.get(start))].join(' · ')
      const authorMatch = title.match(/\s+par\s+([^·]{2,90})$/iu)
      const author = authorMatch ? authorMatch[1].trim() : ''
      if (authorMatch) title = title.slice(0, authorMatch.index).trim()
      const identityTitle = title
      let section
      ;[title, section] = normalizeArticleHeading(title)
      if (editorialInjected && start === 5) section = 'Éditorial'
      const spreads = range.map((number) => ({ page: number, text: pages.get(number), wordCount: pages.get(number).split(/\s+/u).filter(Boolean).length }))
      const wordCount = spreads.reduce((sum, spread) => sum + spread.wordCount, 0)
      const digestTitle = editorialInjected && start === 5 ? 'Éditorial et courrier des lecteurs' : identityTitle
      return {
        id: `article-${sha1(`${fileName.normalize('NFC')}|${start}|${digestTitle}`).slice(0, 14)}`,
        issueId, title, ...(section ? { section } : {}), author,
        level: wordCount < 900 ? 'B1' : 'B2', pages: range,
        readMinutes: Math.max(3, Math.ceil(wordCount / 180)),
        cadenceDays: wordCount > 1800 || range.length > 4 ? 2 : 1, wordCount,
        focusZh: ARTICLE_FOCUS,
        questionZh: ARTICLE_QUESTION,
        spreads,
      }
    })
    return {
      id: issueId, title: issueTitle(fileName), number: issueNumber, fileName: fileName.normalize('NFC'),
      bytes: statSync(path).size, articles, pageCount, indexedThroughPage: lastTextPage,
      // Whole pages between two lines of the contents: what a scanned issue (no text layer) still gets.
      segmentation: 'pages',
      ...(source.ocr ? { textSource: 'ocr' } : {}),
    }
  } finally {
    await task.destroy()
  }
}

const isIssueFile = (name) => name.normalize('NFC').toLowerCase().includes('cahiers') && name.toLowerCase().endsWith('.pdf')

/** Issue PDFs in a folder and, for a synced mirror such as Google Drive, its subfolders. */
function issueFilesIn(root, depth = 4) {
  let entries
  try { entries = readdirSync(root, { withFileTypes: true }) } catch { return [] }
  return entries.flatMap((entry) => {
    if (entry.isDirectory() && depth > 0 && !entry.name.startsWith('.')) return issueFilesIn(join(root, entry.name), depth - 1)
    return entry.isFile() && isIssueFile(entry.name) ? [{ fileName: entry.name.normalize('NFC'), path: join(root, entry.name) }] : []
  })
}

/**
 * Issue PDFs across library folders, newest first. The same issue can sit in
 * Apple Books and in Google Drive under different names
 * (« Cahiers_du_Cinéma_2026_04_fr.pdf », « …_fr..pdf »): the first folder wins.
 */
export function listIssueFiles(roots) {
  const seen = new Set()
  return [roots].flat().filter(Boolean).flatMap((root) => issueFilesIn(root))
    .filter(({ fileName }) => {
      const key = issueSortKey(fileName) || fileName
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((left, right) => issueSortKey(right.fileName) - issueSortKey(left.fileName))
}

/** Where an indexed issue's PDF is now, looking through each library folder. */
export function findIssueFile(roots, fileName) {
  const name = fileName.normalize('NFC')
  for (const root of [roots].flat().filter(Boolean)) {
    if (existsSync(join(root, name))) return join(root, name)
    const nested = issueFilesIn(root).find((file) => file.fileName === name)
    if (nested) return nested.path
  }
  return undefined
}

let refreshing

const FILE_ERROR_CODES = new Set(['ENOENT', 'EACCES', 'EPERM', 'ENOSPC', 'EROFS', 'EISDIR', 'ENOTDIR', 'EEXIST', 'EBUSY'])

/**
 * The message shown in Settings when a refresh fails. File-system errors carry
 * the absolute path of the learner's archive, so they become one plain sentence;
 * any other message keeps its text with absolute paths left out.
 */
export function cahiersRefreshErrorMessage(error) {
  const code = typeof error?.code === 'string' ? error.code : ''
  if (FILE_ERROR_CODES.has(code)) return code === 'ENOSPC'
    ? '电影手册索引没有保存：磁盘空间不足。'
    : '电影手册索引没有保存：无法写入本机档案的资料文件夹。'
  const message = error instanceof Error ? error.message : String(error ?? '')
  const redacted = message.replace(/(?:file:\/\/)?(?:~(?=\/)|\/(?:Users|private|var|tmp|Volumes|home|Library|Applications))(?:\/[^\s'"`，。；：）)》]*)?/gu, '…')
  return redacted.trim() || '电影手册索引更新失败。'
}

/**
 * Adds issues present in the library folder but missing from the index.
 * Existing issues are never re-extracted or changed; the previous index is
 * kept as a dated copy before the first write.
 *
 * `indexPath` is the local (writable) index. `knownIndexPaths` are read-only indexes, such as the
 * bundled content library's articles.json: their issues count as known and are not extracted again,
 * and nothing is ever written to them.
 */
export function refreshCahiersIndex({ root, roots = [root], indexPath, knownIndexPaths = [], now = new Date(), extract = extractIssue } = {}) {
  refreshing ??= (async () => {
    // A fresh archive starts at the schema the reader expects (private-library.mjs checks for 2).
    const index = existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, 'utf8')) : { schemaVersion: 2, issues: [], counts: {} }
    const readOnlyIssues = knownIndexPaths.filter((path) => path && path !== indexPath && existsSync(path)).flatMap((path) => {
      try { const parsed = JSON.parse(readFileSync(path, 'utf8')); return Array.isArray(parsed?.issues) ? parsed.issues : [] } catch { return [] }
    })
    const known = new Set([...index.issues, ...readOnlyIssues].filter((issue) => typeof issue?.fileName === 'string')
      .flatMap((issue) => [issue.fileName.normalize('NFC'), issueSortKey(issue.fileName)]))
    known.delete(0)
    const missing = listIssueFiles(roots).filter(({ fileName }) => !known.has(fileName) && !known.has(issueSortKey(fileName)))
    const added = []
    const failed = []
    for (const { fileName, path } of missing) {
      try {
        added.push(await extract(path, fileName))
      } catch (error) {
        failed.push({ fileName, message: error instanceof Error ? error.message : String(error) })
      }
    }
    if (added.length) {
      const issues = [...index.issues, ...added].sort((left, right) => issueSortKey(right.fileName) - issueSortKey(left.fileName))
      const articles = issues.reduce((sum, issue) => sum + issue.articles.length, 0)
      const readingDays = issues.reduce((sum, issue) => sum + issue.articles.reduce((days, article) => days + article.cadenceDays, 0), 0)
      const next = { ...index, generatedAt: now.toISOString(), issues, counts: { issues: issues.length, articles, readingDays } }
      // A new archive has no private-data folder yet. A link on the way (an old trial profile's private-data)
      // is refused, so the index is never written into another profile. The temporary name is unique, so a
      // second refresh (another worker) cannot write into the same one.
      await refuseLinks(indexPath)
      mkdirSync(dirname(indexPath), { recursive: true })
      await refuseLinks(indexPath)
      if (existsSync(indexPath)) copyFileSync(indexPath, `${indexPath}.before-${now.toISOString().replace(/[:.]/gu, '-')}`)
      const partial = temporaryBeside(indexPath)
      try {
        writeFileSync(partial, JSON.stringify(next, null, 2), { flag: 'wx' })
        renameSync(partial, indexPath)
      } catch (error) { rmSync(partial, { force: true }); throw error }
    }
    return {
      added: added.map((issue) => ({ title: issue.title, articles: issue.articles.length })),
      // Image-only PDFs have no text layer and need OCR before they can be read here.
      failed: failed.map((item) => ({ ...item, title: issueTitle(item.fileName) })),
      known: known.size,
    }
  })().finally(() => { refreshing = undefined })
  return refreshing
}
