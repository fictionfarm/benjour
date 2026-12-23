#!/usr/bin/env node
// 把出题者写的题目数组和原文拼成题组草稿。只用于原文不需要整理的材料（任务里 clean 为 false）：
// 长文章让模型逐字抄一遍原文既慢又容易抄错，所以 passage 由脚本从 source 填入。不调用模型。
// 用法：node scripts/question-bank/assemble.mjs <批次清单 waveN.author.json> <序号> <出题模型> <核对模型>
// 两个模型名写进 provenance，要写实际跑的模型（opus、sonnet 这类别名会随版本变）。
// 读 <sheetDir>/<set>.questions.json（题目数组，或 { "questions": [...] }），写任务里的 draft。
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const [list, index, author, checker] = process.argv.slice(2)
if (!list || index === undefined || !author || !checker) { console.error('用法：node scripts/question-bank/assemble.mjs <批次清单 waveN.author.json> <序号> <出题模型> <核对模型>'); process.exit(2) }
const job = JSON.parse(await readFile(list, 'utf8'))[Number(index)]
if (!job) { console.error(`清单里没有第 ${index} 项`); process.exit(2) }
if (job.clean) { console.error('这份材料的原文要先整理（clean 为 true），请直接写完整的题组文件'); process.exit(2) }
const written = JSON.parse(await readFile(join(job.sheetDir, `${job.set}.questions.json`), 'utf8'))
const questions = Array.isArray(written) ? written : written.questions
if (!Array.isArray(questions) || !questions.length) { console.error('题目文件里没有 questions 数组'); process.exit(2) }
const set = {
  schemaVersion: 1, id: job.set, level: job.level, modality: job.modality, titleZh: job.titleZh,
  material: { kind: job.kind, id: job.material, label: job.label, ...(job.locator ? { locator: job.locator } : {}) },
  passage: (await readFile(job.source, 'utf8')).trim(),
  provenance: { author: `${author} 出题子代理`, checkedBy: `${checker} 盲做子代理`, createdAt: new Date().toISOString().slice(0, 10) },
  // seed 里留下的题带着 from（出自哪套旧题组），写进草稿前去掉。
  questions: questions.map(({ from, ...question }) => question?.type === 'choice' ? { ...question, review: { answer: 'pending', blind: 'pending' } } : question),
}
await mkdir(dirname(job.draft), { recursive: true })
await writeFile(job.draft, `${JSON.stringify(set, null, 2)}\n`)
console.log(`已写 ${job.draft}（${questions.length} 道题）`)
