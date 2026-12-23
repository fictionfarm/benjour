#!/usr/bin/env node
// 批量定稿：对 <批次目录>/drafts 里每个已有盲做答案和盲猜结果的题组运行 review.mjs finalize，
// 通过的复制到 <批次目录>/final/questions，没通过的列出来等补题。不调用模型。
// 用法：node scripts/question-bank/finalize-batch.mjs <批次目录>
// 目录约定（jobs.mjs 和批量编排用的同一套）：drafts/questions/<种类>/<材料>/<题组>.json，
// sheets/<种类>/<材料>/<题组>.answers.json 与 .guesses.json。已定稿的题组不重复处理。
import { execFile } from 'node:child_process'
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const bank = resolve(process.argv[2] ?? '')
if (!process.argv[2]) { console.error('用法：node scripts/question-bank/finalize-batch.mjs <批次目录>'); process.exit(2) }
const review = join(dirname(fileURLToPath(import.meta.url)), 'review.mjs')
const run = promisify(execFile)
const report = { ok: [], needsFix: [], waiting: [], skipped: [] }
const audio = new Map((JSON.parse(await readFile(join(bank, 'jobs.json'), 'utf8').catch(() => '[]'))).flatMap((job) => job.audioSrc ? [[`${job.kind}/${job.material}/${job.set}`, job.audioSrc]] : []))
const root = join(bank, 'drafts', 'questions')
for (const kind of await readdir(root).catch(() => [])) for (const material of await readdir(join(root, kind)).catch(() => [])) {
  for (const name of (await readdir(join(root, kind, material))).sort()) {
    const id = name.replace(/\.(json|skip\.txt)$/u, ''), where = `${kind}/${material}/${id}`
    if (name.endsWith('.skip.txt')) { report.skipped.push({ set: where, reason: (await readFile(join(root, kind, material, name), 'utf8')).trim() }); continue }
    if (!name.endsWith('.json')) continue
    const target = join(bank, 'final', 'questions', kind, material, name)
    if (existsSync(target)) { report.ok.push({ set: where }); continue }
    const answers = join(bank, 'sheets', kind, material, `${id}.answers.json`), guesses = join(bank, 'sheets', kind, material, `${id}.guesses.json`)
    if (!existsSync(answers) || !existsSync(guesses)) { report.waiting.push({ set: where }); continue }
    // 在副本上定稿，草稿保留原样，方便补题后重来。
    const working = join(bank, 'working', kind, material, name)
    await mkdir(dirname(working), { recursive: true })
    const draft = JSON.parse(await readFile(join(root, kind, material, name), 'utf8'))
    if (audio.has(where)) draft.audio = { src: audio.get(where) }
    await writeFile(working, `${JSON.stringify(draft, null, 2)}\n`)
    const output = await run(process.execPath, [review, 'finalize', working, answers, guesses]).then((result) => result.stdout, (error) => error.stdout ?? '')
    let result
    try { result = JSON.parse(output.trim().split('\n').at(-1)) } catch { result = { ok: false, warnings: ['定稿脚本没有给出结果'] } }
    if (result.ok) { await mkdir(dirname(target), { recursive: true }); await copyFile(working, target); report.ok.push({ set: where, kept: result.kept, dropped: result.dropped }) }
    else report.needsFix.push({ set: where, dropped: result.dropped, warnings: result.warnings })
  }
}
await writeFile(join(bank, 'finalize-report.json'), `${JSON.stringify(report, null, 1)}\n`)
console.log(`定稿 ${report.ok.length} · 待补题 ${report.needsFix.length} · 还没核对完 ${report.waiting.length} · 跳过 ${report.skipped.length}`)
for (const entry of report.needsFix) console.log(`待补题 ${entry.set}：${entry.warnings.join('；')}`)
