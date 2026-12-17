#!/usr/bin/env node
// 批量出题的取材：把固定材料切成「一份材料一个题组」，导出原文和任务清单。只读内容库，不调用模型。
// 用法：node scripts/question-bank/jobs.mjs <内容库> <输出目录> [--only literature,textbook,edito,cahiers] [--issue <期刊 id>] [--wave-size 72] [--skip-covered]
// --skip-covered：<输出目录>/final/questions/<种类>/<材料> 已有定稿的材料不再排进批次（重新切分后对过来的题组，见 realign.mjs）。
// <输出目录>/seeds/<种类>/<材料>.json 存在时，任务里多一个 seed 字段：那篇已有的几道题，出题时在它们基础上补齐。
// 输出：<输出目录>/sources/<种类>/<材料>/<题组>.txt（原文，私有，别放进仓库）、<输出目录>/jobs.json，以及每批的 waveN.author.json / .solve.json / .blind.json。
// 听力材料的 audioSrc 是 App 里这条录音的地址，定稿时写进题组的 audio.src。
// 取材规则写在下面各段的注释里；杂志默认不取，要 --only cahiers。
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cahiersPassage } from './cahiers-passage.mjs'

const args = process.argv.slice(2)
const option = (name) => { const at = args.indexOf(name); return at < 0 ? undefined : args[at + 1] }
const [library, out] = args.filter((arg, index) => !arg.startsWith('--') && !args[index - 1]?.startsWith('--')).map((path) => resolve(path))
if (!library || !out) { console.error('用法：node scripts/question-bank/jobs.mjs <内容库> <输出目录> [--only …] [--issue …]'); process.exit(2) }
const only = new Set((option('--only') ?? 'literature,textbook,edito').split(','))
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const words = (text) => (text.match(/[\p{L}\p{N}]+/gu) ?? []).length
const json = async (path) => JSON.parse(await readFile(path, 'utf8'))
const jobs = []
const skipCovered = args.includes('--skip-covered')
const add = async (job, text) => {
  if (skipCovered && existsSync(join(out, 'final', 'questions', job.kind, job.material))) return
  const seed = join(out, 'seeds', job.kind, `${job.material}.json`)
  if (existsSync(seed)) job = { ...job, seed }
  const source = join(out, 'sources', job.kind, job.material, `${job.set}.txt`)
  await mkdir(dirname(source), { recursive: true })
  await writeFile(source, `${text.trim()}\n`)
  jobs.push({ ...job, words: words(text), source, draft: join(out, 'drafts', 'questions', job.kind, job.material, `${job.set}.json`) })
}

// 内置文学（仓库 content/literature，公版）：按段落切成 450–700 词的节，题组等级取文本自己的等级。
if (only.has('literature')) {
  for (const name of (await readdir(join(repo, 'content/literature'))).filter((file) => file.endsWith('.json')).sort()) {
    const doc = await json(join(repo, 'content/literature', name))
    const chunks = []
    let from = 1, count = 0
    doc.paragraphs.forEach((paragraph, index) => {
      count += words(paragraph)
      if (count >= 450) { chunks.push([from, index + 1]); from = index + 2; count = 0 }
    })
    if (from <= doc.paragraphs.length) { if (count < 250 && chunks.length) chunks.at(-1)[1] = doc.paragraphs.length; else chunks.push([from, doc.paragraphs.length]) }
    for (const [start, end] of chunks) {
      await add({ kind: 'literature', material: doc.id, set: `p${String(start).padStart(3, '0')}-${String(end).padStart(3, '0')}`, level: doc.level, modality: 'reading',
        label: `${doc.title}（${doc.author}）`, titleZh: `第 ${start}–${end} 段`, locator: { unit: 'paragraph', from: start, to: end }, clean: false },
      doc.paragraphs.slice(start - 1, end).join('\n\n'))
    }
  }
}

// L'atelier 音轨文稿：只取音频；A1、A2 是扫描识别，只取和录音双重核对过的（ocr-verified）；
// 词数下限 A1/A2 60 词、B1/B2 100 词（再短撑不起一套题，多是语音和句型操练）。
if (only.has('textbook')) {
  for (const [book, level, minimum] of [['latelier-a1', 'A1', 60], ['latelier-a2', 'A2', 60], ['latelier-b1', 'B1', 100], ['latelier-b2', 'B2', 100]]) {
    const tracks = await json(join(library, 'textbooks', book, 'transcripts.json'))
    for (const track of tracks) {
      if (track.kind !== 'audio' || !Number.isInteger(track.piste) || words(track.text ?? '') < minimum) continue
      if (['A1', 'A2'].includes(level) && track.accuracy !== 'ocr-verified') continue
      await add({ kind: 'textbook', material: book, set: `piste-${String(track.piste).padStart(3, '0')}`, level, modality: 'listening',
        ...(track.mediaFile ? { audioSrc: `/api/textbooks/${book}/media/${encodeURIComponent(track.mediaFile)}` } : {}),
        label: `L'atelier ${level} · piste ${track.piste}（p. ${track.page}）`, titleZh: `第 ${track.piste} 号音轨`, locator: { unit: 'track', track: String(track.piste) },
        // 扫描识别的文稿有断行和个别错字，出题时先整理；电子版只需去掉断行。
        clean: true }, track.text)
    }
  }
}

// Édito B2 学生用书音轨：100 词以上。
if (only.has('edito')) {
  for (const track of (await json(join(library, 'edito', 'student-transcripts.json'))).tracks) {
    if (words(track.transcript ?? '') < 100) continue
    await add({ kind: 'edito', material: 'edito-b2', set: `piste-${String(track.trackNumber).padStart(3, '0')}`, level: 'B2', modality: 'listening',
      audioSrc: `/api/listening/edito/audio?collection=student&track=${track.trackNumber}`,
      label: `Édito B2 · piste ${track.trackNumber}（p. ${track.page}）`, titleZh: `第 ${track.trackNumber} 号音轨 · ${track.title}`.slice(0, 190), locator: { unit: 'track', track: String(track.trackNumber) }, clean: false },
    track.transcript)
  }
}

// 《电影手册》：一篇一个题组，400 词以上，全文含导语和注释（见 cahiers-passage.mjs）；索引里的等级只有 B1、B2，1000 词以上的长文按 C1 出。--issue 只取一期。
if (only.has('cahiers')) {
  const issue = option('--issue')
  for (const entry of (await json(join(library, 'magazines', 'cahiers', 'articles.json'))).issues) {
    if (issue && entry.id !== issue) continue
    for (const article of entry.articles) {
      if (article.wordCount < 400) continue
      // 按目录切分的索引会标出榜单、片单和图片页：不是连续文章，不出题。
      if (['list', 'visual'].includes(article.kind)) continue
      const level = article.wordCount >= 1000 ? 'C1' : article.level
      await add({ kind: 'cahiers', material: article.id, set: `${level.toLowerCase()}-lecture`, level, modality: 'reading', issue: entry.id,
        label: `${article.title}（${entry.title}）`.slice(0, 290), titleZh: `全文 · ${level}`, clean: false },
      cahiersPassage(article))
    }
  }
}

await writeFile(join(out, 'jobs.json'), `${JSON.stringify(jobs, null, 1)}\n`)
// 分批：每批三份分开的清单，出题者、盲做者、盲猜者各看各的（盲做和盲猜的清单里没有草稿路径）。
const size = Number(option('--wave-size') ?? 72)
for (let wave = 0; wave * size < jobs.length; wave++) {
  const batch = jobs.slice(wave * size, (wave + 1) * size)
  const sheets = (job) => join(out, 'sheets', job.kind, job.material)
  const lists = {
    author: batch.map((job) => ({ ...job, sheetDir: sheets(job), skip: job.draft.replace(/\.json$/u, '.skip.txt') })),
    solve: batch.map((job) => ({ solve: join(sheets(job), `${job.set}.solve.json`), answers: join(sheets(job), `${job.set}.answers.json`) })),
    blind: batch.map((job) => ({ blind: join(sheets(job), `${job.set}.blind.json`), guesses: join(sheets(job), `${job.set}.guesses.json`) })),
  }
  for (const [name, list] of Object.entries(lists)) await writeFile(join(out, `wave${wave + 1}.${name}.json`), `${JSON.stringify(list, null, 1)}\n`)
}
const tally = {}
for (const job of jobs) tally[`${job.kind} ${job.level}`] = (tally[`${job.kind} ${job.level}`] ?? 0) + 1
console.log(`共 ${jobs.length} 份材料：${Object.entries(tally).map(([key, count]) => `${key} ${count}`).join(' · ')}`)
