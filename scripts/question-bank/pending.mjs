#!/usr/bin/env node
// 一批跑到一半断了（用量限额、子代理失败）之后，列出这批还差什么。只读，不调用模型。
// 用法：node scripts/question-bank/pending.mjs <批次目录> <批次名，如 wave3>
// 输出一行 JSON：{ items: 还要出题的序号, reviewOnly: 草稿和卷子都有、只差盲做或盲猜的序号 }，
// 原样作为 batch-workflow.js 的 args.items 和 args.reviewOnly。两个都空就是这批齐了。
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const [bank, wave] = process.argv.slice(2)
if (!bank || !wave) { console.error('用法：node scripts/question-bank/pending.mjs <批次目录> <批次名>'); process.exit(2) }
const list = (kind) => JSON.parse(readFileSync(join(resolve(bank), `${wave}.${kind}.json`), 'utf8'))
const author = list('author'), solve = list('solve'), blind = list('blind')
const items = [], reviewOnly = []
author.forEach((job, index) => {
  if (existsSync(job.skip)) return
  if (!existsSync(job.draft) || !existsSync(solve[index].solve) || !existsSync(blind[index].blind)) items.push(index)
  else if (!existsSync(solve[index].answers) || !existsSync(blind[index].guesses)) reviewOnly.push(index)
})
console.log(JSON.stringify({ items, reviewOnly }))
