#!/usr/bin/env node
// 校验一个题库目录（<根>/questions/<材料种类>/<材料编号>/<题组>.json）并统计题量。
// 用法：node scripts/question-bank/validate.mjs <内容根或 questions 目录> [--strict]
// --strict：题量和等级配比不符也算失败（批量出题用）。只读，不调用模型。
// --draft：出题者自查用。核对结果还没回填，review 一律当作已通过；备用的选择题多出来也不算问题。
import { readdir, readFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { BANK_MATERIAL_KINDS, BANK_TYPES, blindPolicy, validateBankSet } from '../../server/questionBank.mjs'

const args = process.argv.slice(2)
const strict = args.includes('--strict'), draft = args.includes('--draft')
const given = args.find((arg) => !arg.startsWith('--'))
if (!given) { console.error('用法：node scripts/question-bank/validate.mjs <内容根或 questions 目录> [--strict]'); process.exit(2) }
const root = basename(resolve(given)) === 'questions' ? resolve(given) : join(resolve(given), 'questions')

const totals = { sets: 0, materials: new Set(), questions: 0, byType: Object.fromEntries(BANK_TYPES.map((type) => [type, 0])), byLevel: {} }
const problems = []
for (const kind of BANK_MATERIAL_KINDS) {
  for (const material of await readdir(join(root, kind)).catch(() => [])) {
    if (material.startsWith('.')) continue
    for (const name of (await readdir(join(root, kind, material)).catch(() => [])).filter((file) => file.endsWith('.json'))) {
      const where = `${kind}/${material}/${name}`
      try {
        const raw = JSON.parse(await readFile(join(root, kind, material, name), 'utf8'))
        if (draft) for (const question of raw.questions ?? []) if (question?.type === 'choice') question.review = { answer: 'passed', blind: blindPolicy(question) === 'required' ? 'passed' : 'skipped' }
        const checked = validateBankSet(raw)
        const set = checked.set, warnings = draft ? checked.warnings.filter((warning) => !/^(选择题|题量)/u.test(warning)) : checked.warnings
        if (`${set.id}.json` !== name || set.material.kind !== kind || set.material.id !== material) problems.push(`${where}：文件位置和题组里的编号对不上`)
        if (!set.passage) problems.push(`${where}：缺 passage，无法核对摘录是否为原文`)
        for (const warning of warnings) if (strict) problems.push(`${where}：${warning}`); else console.warn('提醒', `${where}：${warning}`)
        totals.sets++; totals.materials.add(`${kind}/${material}`); totals.questions += set.questions.length
        totals.byLevel[set.level] = (totals.byLevel[set.level] ?? 0) + 1
        for (const question of set.questions) totals.byType[question.type]++
      } catch (error) {
        for (const issue of error.issues ?? [error.message]) problems.push(`${where}：${issue}`)
      }
    }
  }
}
console.log(`材料 ${totals.materials.size} 份 · 题组 ${totals.sets} 组 · 题目 ${totals.questions} 道`)
console.log(`题型：选择 ${totals.byType.choice} · 判断并抄原句 ${totals.byType.trueFalse} · 开放 ${totals.byType.open} · 听写 ${totals.byType.dictation}`)
console.log(`等级：${Object.entries(totals.byLevel).sort().map(([level, count]) => `${level} ${count} 组`).join(' · ') || '无'}`)
if (problems.length) { console.error(`\n${problems.length} 处问题：`); for (const problem of problems) console.error(`- ${problem}`); process.exit(1) }
console.log('全部通过。')
