#!/usr/bin/env node
// 校验口语抽题材料（docs/oral-draw.md）。
//
//   node scripts/content/exams/validate-oral-draw.mjs "<内容库>" [--file <草稿.json>]…
//
// 对 <内容库>/exams/*/oral-draw.json（以及 --file 给的草稿，按其中 examId 对照样题）检查：
//  - 结构（server/exams/oral-draw.mjs 的 oralDrawProblems，与 App 读取时的校验相同）；
//  - 每条 instructionFr、title、text、role 都是该样题口语部分已提取文字（考生册 promptText 与
//    评分表 rubricText）里的原文，只把空白当作相同；标了 "verbatim": "image" 的项从页面图片照录，跳过；
//  - pages 指向该样题口语考生册或评分表里真有的页；
//  - 列出口语可练却没有抽题材料的样题。
// 有错误时退出码为 1。
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { oralDrawProblems, quotedTexts, evenSpaces, ORAL_DRAW_FILE } from '../../../server/exams/oral-draw.mjs'
import { canPractice } from '../../../server/exams/content.mjs'

const args = process.argv.slice(2)
const library = args[0]
if (!library || library.startsWith('--')) { console.error('用法：validate-oral-draw.mjs <内容库> [--file 草稿.json]…'); process.exit(2) }
const drafts = args.flatMap((arg, i) => arg === '--file' ? [args[i + 1]] : [])
const examsRoot = join(library, 'exams')

async function manifestOf(id) {
  try { return JSON.parse(await readFile(join(examsRoot, id, 'manifest.json'), 'utf8')) } catch { return null }
}
const pageKey = (p) => `${p.examId ?? ''}|${p.file}|${p.number}`

async function check(path, data, id) {
  const problems = oralDrawProblems(data, id)
  const manifest = await manifestOf(id)
  if (!manifest) return [...problems, '找不到样题 manifest.json']
  const po = manifest.sections?.po
  if (!po) return [...problems, '样题没有口语部分']
  if (problems.length) return problems
  const source = evenSpaces(`${po.promptText ?? ''}\n${po.rubricText ?? ''}`)
  for (const { where, text } of quotedTexts(data)) if (!source.includes(evenSpaces(text))) problems.push(`${where}：不是已提取文字里的原文（${evenSpaces(text).slice(0, 60)}…）`)
  const known = new Set([...(po.pages ?? []), ...(po.rubricPages ?? [])].map((p) => pageKey({ ...p, examId: p.examId === id ? undefined : p.examId })))
  for (const part of data.parts) for (const p of [...(part.pages ?? []), ...(part.pool ?? []).flatMap((item) => item.pages ?? [])]) {
    if (!known.has(pageKey(p))) problems.push(`${part.id}：页 ${p.examId ? `${p.examId}/` : ''}${p.file} 第 ${p.number} 页不在口语考生册或评分表里`)
  }
  if (!canPractice(manifest, 'po')) problems.push('这套口语不可练，抽题材料用不上')
  return problems
}

let errors = 0, files = 0, items = 0
const covered = new Set()
const report = (label, problems) => { if (problems.length) { errors += problems.length; console.log(`✗ ${label}`); for (const p of problems) console.log(`    ${p}`) } }
for (const entry of (await readdir(examsRoot, { withFileTypes: true })).filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
  const path = join(examsRoot, entry.name, ORAL_DRAW_FILE)
  let raw
  try { raw = await readFile(path, 'utf8') } catch (error) { if (error.code === 'ENOENT') continue; throw error }
  let data
  try { data = JSON.parse(raw) } catch { report(entry.name, ['不是合法 JSON']); continue }
  files++; covered.add(entry.name); items += (data.parts ?? []).reduce((n, p) => n + (p.pool?.length ?? 0), 0)
  report(entry.name, await check(path, data, entry.name))
}
for (const path of drafts) {
  let data
  try { data = JSON.parse(await readFile(path, 'utf8')) } catch { report(path, ['读不到或不是合法 JSON']); continue }
  const problems = await check(path, data, data?.examId)
  report(`${path}（${data?.examId}）`, problems)
  if (!problems.length) console.log(`✓ ${path}（${data.examId}）`)
}
const missing = []
for (const entry of (await readdir(examsRoot, { withFileTypes: true })).filter((e) => e.isDirectory())) {
  const manifest = await manifestOf(entry.name)
  if (manifest?.sections?.po && !covered.has(entry.name) && canPractice(manifest, 'po')) missing.push(entry.name)
}
console.log(`抽题材料 ${files} 份，题池 ${items} 项；错误 ${errors} 条。`)
if (missing.length) console.log(`口语可练但没有抽题材料（${missing.length}）：${missing.sort().join('、')}`)
process.exit(errors ? 1 : 0)
