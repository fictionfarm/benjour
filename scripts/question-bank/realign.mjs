#!/usr/bin/env node
// 《电影手册》重新切分后，把旧批次已出的题对到新文章上。只读旧批次和内容库，只写新批次目录，不调用模型。
// 用法：node scripts/question-bank/realign.mjs <旧批次目录> <新批次目录> <内容库>
// 读旧批次 final/ 的定稿和 working/ 里待补题的题组（finalize-report.json 的 needsFix）。每道题按引句（evidence、justifications）
// 在同一期的新正文里找所在文章：先比原文，再忽略大小写、重音和标点，最后再忽略 f、i、l
// （旧文字层丢了 fi、fl、ff 连字）。找到后把引句换成新正文里逐字的那一段，passage 换成新正文（cahiers-passage.mjs，和 jobs.mjs 取法相同）。
// - 一套题全落在一篇可出题的文章上，且按原等级配比校验通过：写进新批次 final/（题组编号和等级不变）。
// - 落到多篇，或去掉对不上的题后不够配比：按篇存成 seeds/cahiers/<文章>.json，交给出题轮在新正文上补齐。
// - 落到不出题的文章（榜单、图片页、不到 400 词）、或那篇已经有定稿的题，不再用；引句在新正文里找不到的题去掉。
// 这些都记在新批次的 realign-report.json。之后用 jobs.mjs --skip-covered 给没有定稿的文章排批次。
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { validateBankSet } from '../../server/questionBank.mjs'
import { cahiersPassage } from './cahiers-passage.mjs'

const [oldBank, newBank, library] = process.argv.slice(2).map((path) => path && resolve(path))
if (!oldBank || !newBank || !library) { console.error('用法：node scripts/question-bank/realign.mjs <旧批次目录> <新批次目录> <内容库>'); process.exit(2) }
const json = async (path) => JSON.parse(await readFile(path, 'utf8'))
const write = async (path, value) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path, `${JSON.stringify(value, null, 2)}\n`) }

// 新索引：每篇的正文、出题等级、能不能出题。
const articles = new Map(), issues = new Map()
for (const entry of (await json(join(library, 'magazines', 'cahiers', 'articles.json'))).issues) {
  issues.set(entry.id, entry.articles.map((article) => article.id))
  for (const article of entry.articles) {
    articles.set(article.id, {
      text: cahiersPassage(article),
      level: article.wordCount >= 1000 ? 'C1' : article.level,
      eligible: article.wordCount >= 400 && !['list', 'visual'].includes(article.kind),
      kind: article.kind, words: article.wordCount, title: article.title,
      label: `${article.title}（${entry.title}）`.slice(0, 290),
    })
  }
}

// 三档比对用的字符串：每个保留下来的字符记着它在原文里的位置，找到后能取回原文那一段。
const keyed = (text, dropFil) => {
  const chars = [], at = []
  for (let index = 0; index < text.length; index++) {
    for (const char of text[index].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace('œ', 'oe').replace('æ', 'ae')) {
      if (!/[\p{L}\p{N}]/u.test(char) || dropFil && 'fil'.includes(char)) continue
      chars.push(char); at.push(index)
    }
  }
  return { key: chars.join(''), at }
}
const cache = new Map()
const forms = (id) => {
  if (!cache.has(id)) { const text = articles.get(id).text; cache.set(id, { text, loose: keyed(text, false), looser: keyed(text, true) }) }
  return cache.get(id)
}
// 在一篇里找一条引句，返回新正文里逐字的那一段；找不到返回 undefined。
const quoteKeys = new Map()
const keysOf = (quote) => {
  if (!quoteKeys.has(quote)) quoteKeys.set(quote, { loose: keyed(quote, false).key, looser: keyed(quote, true).key })
  return quoteKeys.get(quote)
}
const locate = (quote, id) => {
  const form = forms(id), keys = keysOf(quote)
  if (form.text.includes(quote.trim())) return { quote: quote.trim(), tier: 0 }
  const loose = keys.loose
  if (loose.length < 4) return undefined
  let at = form.loose.key.indexOf(loose)
  if (at >= 0) return { quote: form.text.slice(form.loose.at[at], form.loose.at[at + loose.length - 1] + 1), tier: 1 }
  const looser = keys.looser
  if (looser.length < 12) return undefined
  at = form.looser.key.indexOf(looser)
  if (at < 0) return undefined
  // 引句头尾若是 f、i、l（如 « il faut »），上一步被略掉了：在新正文里按字母往外补回来。
  let start = form.looser.at[at], end = form.looser.at[at + looser.length - 1]
  const lead = loose.match(/^[fil]*/u)[0], trail = loose.match(/[fil]*$/u)[0]
  const first = form.loose.at.indexOf(start), last = form.loose.at.lastIndexOf(end)
  if (lead && first >= lead.length && form.loose.key.slice(first - lead.length, first) === lead) start = form.loose.at[first - lead.length]
  if (trail && last >= 0 && form.loose.key.slice(last + 1, last + 1 + trail.length) === trail) end = form.loose.at[last + trail.length]
  return { quote: form.text.slice(start, end + 1), tier: 2 }
}
const quoteFields = (question) => question.type === 'trueFalse' ? ['justifications'] : question.type === 'dictation' ? [] : ['evidence']

// 旧批次：定稿的题组，加上待补题的（working 里已去掉没通过的题）。
const oldJobs = new Map((await json(join(oldBank, 'jobs.json'))).map((job) => [job.material, job]))
const oldReport = await json(join(oldBank, 'finalize-report.json'))
const sources = []
const finalRoot = join(oldBank, 'final', 'questions', 'cahiers')
for (const material of (await readdir(finalRoot)).sort()) for (const name of (await readdir(join(finalRoot, material))).filter((file) => file.endsWith('.json')).sort()) {
  sources.push({ path: join(finalRoot, material, name), status: 'final' })
}
for (const entry of oldReport.needsFix) {
  const [kind, material, set] = entry.set.split('/')
  sources.push({ path: join(oldBank, 'working', kind, material, `${set}.json`), status: 'needsFix' })
}

const report = { oldSets: 0, oldQuestions: 0, kept: [], moved: [], split: [], toSeeds: [], dropped: [], retiredSets: [], quotes: { exact: 0, loose: 0, ligature: 0, trimmed: 0 } }
const fullSets = new Map() // 文章 → [题组]
const seeds = new Map() // 文章 → { from: [], questions: [] }
const addSeed = (id, from, questions) => {
  if (!seeds.has(id)) seeds.set(id, { from: [], questions: [] })
  seeds.get(id).from.push(from); seeds.get(id).questions.push(...questions.map((question) => ({ ...question, from })))
}
const valid = (set) => { try { return validateBankSet(set).warnings.length === 0 } catch { return false } }

for (const source of sources) {
  const set = await json(source.path), where = `cahiers/${set.material.id}/${set.id}`
  report.oldSets++; report.oldQuestions += set.questions.length
  const issue = oldJobs.get(set.material.id)?.issue
  const candidates = [...new Set([set.material.id, ...(issues.get(issue) ?? [])])].filter((id) => articles.has(id) && (issues.get(issue) ?? []).includes(id))
  // 每道题：哪些新文章装得下它的全部引句（引句找不到的先去掉，只要还剩一条）。
  const placed = set.questions.map((question) => {
    const fields = quoteFields(question)
    const tryIn = (id) => {
      const found = {}, missing = []
      for (const field of fields) {
        found[field] = []
        for (const quote of question[field]) { const hit = locate(quote, id); if (hit) found[field].push(hit); else missing.push(quote) }
      }
      return fields.every((field) => found[field].length) ? { id, found, missing } : undefined
    }
    // 引句在原编号那篇里全对上就不再往别处找。
    const home = candidates.includes(set.material.id) ? tryIn(set.material.id) : undefined
    if (home && !home.missing.length) return { question, options: [home] }
    return { question, options: candidates.map(tryIn).filter(Boolean) }
  })
  const votes = new Map()
  for (const { options } of placed) for (const option of options.filter((option) => !option.missing.length)) votes.set(option.id, (votes.get(option.id) ?? 0) + 1)
  const groups = new Map()
  for (const { question, options } of placed) {
    // 先要引句全对上的，再看这套题多数落在哪篇，最后才要删掉几条引句的。
    const ranked = [...options].sort((a, b) => a.missing.length - b.missing.length || (votes.get(b.id) ?? 0) - (votes.get(a.id) ?? 0))
    const best = ranked[0]
    if (!best) { report.dropped.push({ set: where, question: question.id, reason: '引句在新正文里找不到' }); continue }
    const fixed = { ...question }
    for (const [field, hits] of Object.entries(best.found)) {
      fixed[field] = [...new Set(hits.map((hit) => hit.quote.replace(/\s+/gu, ' ')))]
      for (const hit of hits) report.quotes[['exact', 'loose', 'ligature'][hit.tier]]++
    }
    if (best.missing.length) report.quotes.trimmed += best.missing.length
    if (!groups.has(best.id)) groups.set(best.id, [])
    groups.get(best.id).push(fixed)
  }
  const entries = [...groups.entries()]
  const record = { set: where, status: source.status, to: entries.map(([id, questions]) => `${id}:${questions.length}`) }
  if (entries.length === 1 && entries[0][0] === set.material.id) report.kept.push(record)
  else if (entries.length === 1) report.moved.push(record)
  else if (entries.length > 1) report.split.push(record)
  for (const [id, questions] of entries) {
    const target = articles.get(id)
    if (!target.eligible) { for (const question of questions) report.dropped.push({ set: where, question: question.id, reason: `落到不出题的文章 ${id}（${target.kind}，${target.words} 词）` }); continue }
    const next = { ...set, material: { kind: 'cahiers', id, label: target.label }, passage: target.text, questions }
    if (valid(next)) { if (!fullSets.has(id)) fullSets.set(id, []); fullSets.get(id).push({ set: next, from: where }) }
    else { addSeed(id, where, questions); report.toSeeds.push({ set: where, article: id, questions: questions.length }) }
  }
}

// 一篇只留一套定稿：优先等级和新索引一致的，再看题多的；其余的不再用。
let written = 0
for (const [id, list] of fullSets) {
  list.sort((a, b) => (b.set.level === articles.get(id).level) - (a.set.level === articles.get(id).level) || b.set.questions.length - a.set.questions.length)
  const [keep, ...rest] = list
  for (const other of rest) report.retiredSets.push({ set: other.from, article: id, reason: `这篇已有 ${keep.from} 对过来的定稿` })
  await write(join(newBank, 'final', 'questions', 'cahiers', id, `${keep.set.id}.json`), keep.set)
  written++
}
let seeded = 0, seedQuestions = 0
for (const [id, seed] of seeds) {
  if (fullSets.has(id)) { for (const from of seed.from) report.retiredSets.push({ set: from, article: id, reason: '剩下的几道题落到已有定稿的文章，不再用' }); continue }
  const target = articles.get(id)
  await write(join(newBank, 'seeds', 'cahiers', `${id}.json`), { material: id, level: target.level, from: seed.from, questions: seed.questions })
  seeded++; seedQuestions += seed.questions.length
}
report.summary = {
  旧题组: report.oldSets, 旧题目: report.oldQuestions, 新定稿: written, 种子文章: seeded, 种子题: seedQuestions,
  原编号: report.kept.length, 整套改挂: report.moved.length, 拆到多篇: report.split.length, 去掉的题: report.dropped.length, 不再用的题组: report.retiredSets.length,
  引句: report.quotes,
}
await write(join(newBank, 'realign-report.json'), report)
console.log(JSON.stringify(report.summary))
