#!/usr/bin/env node
// 题组核对的两步（流程见 docs/question-bank.md）。只读写给定的文件，不调用模型。
//
//   node scripts/question-bank/review.mjs sheet <题组.json> <输出目录>
//     生成两份卷子：<id>.solve.json（原文 + 不带答案的全部题目，给核对者做）
//                  <id>.blind.json（只有理解选择题的题干和选项，没有原文和篇名，给盲猜用）
//
//   node scripts/question-bank/review.mjs apply <题组.json> <核对者答案.json> [盲猜答案.json]
//     核对者答案：{ "answers": { "<题号>": 选项下标 | { "verdict": true/false, "quote": "…" } | "开放题或听写的回答" } }
//     盲猜答案：  { "answers": { "<题号>": 选项下标 } }
//     比对后把结果回填到题组的 review，并打印报告。有问题的题不会自动删除，退出码为 1。
//
//   node scripts/question-bank/review.mjs finalize <题组.json> <核对者答案.json> <盲猜答案.json>
//     同 apply，但把没通过的选择题和判断题删掉，选择题超过等级上限时去掉多出的备用题，再按配比严格校验。
//     最后一行输出 JSON：{ ok, kept, dropped, warnings }。ok 为 false 时要补题重做。
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { BANK_BLUEPRINT, blindPolicy, matchJustification, validateBankSet } from '../../server/questionBank.mjs'

const [command, setPath, second, third] = process.argv.slice(2)
if (!['sheet', 'apply', 'finalize'].includes(command) || !setPath || !second) { console.error('用法见文件开头的说明。'); process.exit(2) }
const set = JSON.parse(await readFile(setPath, 'utf8'))

if (command === 'sheet') {
  await mkdir(second, { recursive: true })
  const visible = (question) => ({ id: question.id, type: question.type, points: question.points, promptFr: question.promptFr,
    ...(question.type === 'choice' ? { options: question.options } : {}), ...(question.type === 'open' ? { length: question.length } : {}) })
  await writeFile(join(second, `${set.id}.solve.json`), JSON.stringify({ level: set.level, modality: set.modality, passage: set.passage,
    questions: set.questions.filter((question) => question.type !== 'dictation').map(visible) }, null, 2))
  await writeFile(join(second, `${set.id}.blind.json`), JSON.stringify({ level: set.level,
    questions: set.questions.filter((question) => blindPolicy(question) === 'required').map((question) => ({ id: question.id, promptFr: question.promptFr, options: question.options })) }, null, 2))
  console.log(`已写 ${set.id}.solve.json 和 ${set.id}.blind.json`)
  process.exit(0)
}

const solved = JSON.parse(await readFile(second, 'utf8')).answers ?? {}
const blind = third ? JSON.parse(await readFile(third, 'utf8')).answers ?? {} : undefined
const policyOk = (question) => blindPolicy(question) === 'required' ? 'passed' : 'skipped'
const problems = [], dropped = []
for (const question of set.questions) {
  const given = solved[question.id]
  if (question.type === 'choice') {
    const agreed = given === question.answer
    const policy = blindPolicy(question)
    const guessed = policy === 'required' ? blind?.[question.id] : undefined
    question.review = { answer: agreed ? 'passed' : 'rejected', blind: policy === 'skipped' ? 'skipped' : guessed === undefined ? 'pending' : guessed === question.answer ? 'rejected' : 'passed' }
    if (!agreed || question.review.blind !== policyOk(question)) dropped.push(question.id)
    if (!agreed) problems.push(`${question.id} 选择：核对者选 ${given}，答案是 ${question.answer}`)
    if (question.review.blind === 'rejected') problems.push(`${question.id} 选择：不看原文也猜中了`)
    if (question.review.blind === 'pending') problems.push(`${question.id} 选择：还没有盲猜结果`)
  } else if (question.type === 'trueFalse') {
    const verdict = given?.verdict === question.answer
    const quote = matchJustification(given?.quote, question.justifications)
    if (!verdict || !quote.matched) dropped.push(question.id)
    if (!verdict) problems.push(`${question.id} 判断：核对者判 ${given?.verdict}，答案是 ${question.answer}`)
    if (!quote.matched) problems.push(`${question.id} 判断：核对者抄的原句对不上（「${String(given?.quote).slice(0, 60)}」；标准「${question.justifications[0].slice(0, 60)}」）`)
  } else if (question.type === 'open') {
    console.log(`\n── ${question.id} 开放题（${question.length}，${question.points} 分）${question.promptFr}`)
    console.log(`   要点：${question.keyPoints.map((point, index) => `(${index + 1}) ${point}`).join(' ')}`)
    console.log(`   核对者：${typeof given === 'string' ? given : '（没有作答）'}`)
    if (typeof given !== 'string' || !given.trim()) problems.push(`${question.id} 开放题：核对者没有作答`)
  }
}
if (command === 'finalize') {
  set.questions = set.questions.filter((question) => !dropped.includes(question.id))
  const most = BANK_BLUEPRINT[set.level].choice[1]
  // 多出的备用选择题从后往前去掉，先去理解题。
  for (const skill of ['comprehension', 'vocabulary']) {
    while (set.questions.filter((question) => question.type === 'choice').length > most) {
      const index = set.questions.findLastIndex((question) => question.type === 'choice' && question.skill === skill)
      if (index < 0) break
      dropped.push(`${set.questions[index].id}（备用）`); set.questions.splice(index, 1)
    }
  }
  // 总题量仍超上限时再去掉选择题（先理解后词义），直到够数或选择题到下限。
  const plan = BANK_BLUEPRINT[set.level], graded = () => set.questions.filter((question) => question.type !== 'dictation').length
  for (const skill of ['comprehension', 'vocabulary']) {
    while (graded() > plan.total[1] && set.questions.filter((question) => question.type === 'choice').length > plan.choice[0]) {
      const index = set.questions.findLastIndex((question) => question.type === 'choice' && question.skill === skill)
      if (index < 0) break
      dropped.push(`${set.questions[index].id}（超量）`); set.questions.splice(index, 1)
    }
  }
  await writeFile(setPath, `${JSON.stringify(set, null, 2)}\n`)
  let warnings
  try { warnings = validateBankSet(set).warnings } catch (error) { warnings = error.issues ?? [error.message] }
  console.log(`\n${JSON.stringify({ ok: warnings.length === 0, set: `${set.material.kind}/${set.material.id}/${set.id}`, kept: set.questions.length, dropped, warnings })}`)
  process.exit(warnings.length ? 1 : 0)
}
await writeFile(setPath, `${JSON.stringify(set, null, 2)}\n`)
console.log(`\n已回填 ${setPath}`)
if (problems.length) { console.error(`\n${problems.length} 处要处理：`); for (const problem of problems) console.error(`- ${problem}`); process.exit(1) }
console.log('选择和判断全部一致。开放题请对照要点看核对者的回答能否拿满分。')
