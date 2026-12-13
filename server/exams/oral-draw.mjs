import { readFile } from 'node:fs/promises'
import { createHash, randomInt } from 'node:crypto'
import { safePath } from '../textbooks/paths.mjs'
import { contentItemRoot } from '../contentLibrary.mjs'
import { ExamError, EXAM_ID } from './content.mjs'

/*
 * 口语抽题材料（docs/oral-draw.md）：每套口语可练的样题一份 `exams/<id>/oral-draw.json`，
 * 从考官材料（评分表栏）里预先整理好的题池和抽法。抽题在这里做，抽到的题号记进 exams.jsonl
 * （`oral-drawn`，二选一的选择是 `oral-chosen`），同一次练习重进页面看到的是同一组题。
 * 题池不发给页面，只发抽到的那几张。口语考官选了 Google 时，这次练习抽到并选定的题写进考官指令发给 Google
 * （oralScene，用户 2026-12-13 定）；题池里没抽到的题不发。
 */
export const ORAL_DRAW_FILE = 'oral-draw.json'
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/u
const KINDS = new Set(['interview', 'cards', 'situations', 'topics', 'documents'])
const DATE = /^\d{4}-\d{2}-\d{2}$/u
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max && value === value.trim()
const optional = (value, max) => value === undefined || text(value, max)
const page = (value) => value && typeof value === 'object' && !Array.isArray(value) && text(value.file, 300) && Number.isSafeInteger(value.number) && value.number > 0
  && (value.examId === undefined || EXAM_ID.test(value.examId)) && Object.keys(value).every((key) => ['file', 'number', 'examId'].includes(key))

/** Every problem in one file, in reading order; an empty list means the file is valid. */
export function oralDrawProblems(data, examId) {
  const problems = []
  const fail = (where, message) => problems.push(`${where}：${message}`)
  if (!data || typeof data !== 'object' || Array.isArray(data)) return ['文件不是 JSON 对象']
  if (data.schemaVersion !== 1) fail('schemaVersion', '须为 1')
  if (data.examId !== examId) fail('examId', `须为 ${examId}`)
  for (const key of Object.keys(data)) if (!['schemaVersion', 'examId', 'parts', 'provenance'].includes(key)) fail(key, '未知字段')
  const p = data.provenance
  if (!p || typeof p !== 'object' || !text(p.transcribedBy, 80) || !optional(p.checkedBy, 80) || !DATE.test(p.createdAt ?? '') || !text(p.source, 400)) fail('provenance', '须有 transcribedBy、createdAt（YYYY-MM-DD）、source，可选 checkedBy')
  if (!Array.isArray(data.parts) || !data.parts.length || data.parts.length > 4) { fail('parts', '须为 1–4 个部分'); return problems }
  const partIds = new Set()
  data.parts.forEach((part, index) => {
    const where = `parts[${index}]`
    if (!part || typeof part !== 'object') { fail(where, '不是对象'); return }
    for (const key of Object.keys(part)) if (!['id', 'number', 'titleFr', 'kind', 'instructionFr', 'note', 'draw', 'pages', 'pool'].includes(key)) fail(`${where}.${key}`, '未知字段')
    if (!ID.test(part.id ?? '') || partIds.has(part.id)) fail(`${where}.id`, '须为不重复的小写字母、数字和连字符')
    partIds.add(part.id)
    if (part.number !== index + 1) fail(`${where}.number`, `须为 ${index + 1}`)
    if (!text(part.titleFr, 120)) fail(`${where}.titleFr`, '不能为空')
    if (!KINDS.has(part.kind)) fail(`${where}.kind`, `须为 ${[...KINDS].join('、')} 之一`)
    if (!optional(part.instructionFr, 600)) fail(`${where}.instructionFr`, '须为非空字符串')
    if (!optional(part.note, 300)) fail(`${where}.note`, '须为非空字符串')
    if (part.pages !== undefined && (!Array.isArray(part.pages) || !part.pages.every(page))) fail(`${where}.pages`, '须为 { file, number, examId? } 列表')
    if (part.draw === null) {
      if (part.pool !== undefined) fail(`${where}.pool`, '不抽题的部分不放题池')
      return
    }
    const draw = part.draw
    if (!draw || typeof draw !== 'object' || !Number.isSafeInteger(draw.count) || draw.count < 1 || !Number.isSafeInteger(draw.choose) || draw.choose < 1 || draw.choose > draw.count || Object.keys(draw).some((key) => !['count', 'choose'].includes(key))) {
      fail(`${where}.draw`, '须为 null 或 { count, choose }，1 ≤ choose ≤ count'); return
    }
    if (draw.choose !== 1 && draw.choose !== draw.count) fail(`${where}.draw.choose`, '只能是 1（抽几个选一个）或等于 count（抽到的都用）')
    if (part.kind === 'interview') fail(`${where}.kind`, '抽题的部分不能是 interview')
    if (!Array.isArray(part.pool) || part.pool.length < draw.count || part.pool.length > 80) { fail(`${where}.pool`, `至少 ${draw.count} 项，最多 80 项`); return }
    const itemIds = new Set()
    part.pool.forEach((item, i) => {
      const at = `${where}.pool[${i}]`
      if (!item || typeof item !== 'object') { fail(at, '不是对象'); return }
      for (const key of Object.keys(item)) if (!['id', 'title', 'text', 'role', 'pages', 'verbatim'].includes(key)) fail(`${at}.${key}`, '未知字段')
      if (!ID.test(item.id ?? '') || itemIds.has(item.id)) fail(`${at}.id`, '须为不重复的小写字母、数字和连字符')
      itemIds.add(item.id)
      if (!optional(item.title, 200) || !optional(item.text, 6000) || !optional(item.role, 400)) fail(at, 'title、text、role 须为非空字符串')
      if (item.title === undefined && item.text === undefined) fail(at, '至少有 title 或 text')
      if (item.pages !== undefined && (!Array.isArray(item.pages) || !item.pages.length || !item.pages.every(page))) fail(`${at}.pages`, '须为 { file, number, examId? } 列表')
      if (item.verbatim !== undefined && item.verbatim !== 'image') fail(`${at}.verbatim`, '只能是 "image"（从页面图片照录、已提取文字里没有）')
    })
  })
  if (!data.parts.some((part) => part.draw)) fail('parts', '至少有一个部分抽题')
  return problems
}

/** The texts a file must quote word for word: every title, text and role, unless taken from a page image. */
export function quotedTexts(data) {
  return data.parts.flatMap((part) => [
    ...(part.instructionFr ? [{ where: `${part.id}.instructionFr`, text: part.instructionFr }] : []),
    ...(part.pool ?? []).filter((item) => item.verbatim !== 'image').flatMap((item) => ['title', 'text', 'role']
      .filter((key) => item[key] !== undefined).map((key) => ({ where: `${part.id}.${item.id}.${key}`, text: item[key] }))),
  ])
}
/** Only whitespace is evened out: line breaks of the extracted text are not part of the wording. */
export const evenSpaces = (value) => value.replace(/\s+/gu, ' ').trim()

/** The paper's draw material, or null when it has none. A file that does not validate is an error, never a silent "none". */
export async function readOralDraw(content, examId) {
  if (!EXAM_ID.test(examId)) throw new ExamError('样题编号无效。')
  let raw
  try { raw = await readFile(await safePath(contentItemRoot(content, 'exams', examId), `${examId}/${ORAL_DRAW_FILE}`), 'utf8') }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
  let data
  try { data = JSON.parse(raw) } catch { throw new ExamError('口语抽题材料无法读取。', 500) }
  if (oralDrawProblems(data, examId).length) throw new ExamError('口语抽题材料格式不对。', 500)
  return { data, fingerprint: createHash('sha256').update(raw).digest('hex') }
}

/** `count` distinct items of a pool, in drawn order (a uniform shuffle). `random(n)` returns 0 ≤ k < n. */
export function drawItems(pool, count, random = randomInt) {
  const items = [...pool]
  for (let i = items.length - 1; i > 0; i--) { const j = random(i + 1); [items[i], items[j]] = [items[j], items[i]] }
  return items.slice(0, count).map((item) => item.id)
}

const outline = (part) => ({ id: part.id, number: part.number, titleFr: part.titleFr, kind: part.kind, draw: part.draw,
  ...(part.instructionFr ? { instructionFr: part.instructionFr } : {}), ...(part.note ? { note: part.note } : {}) })
const shown = (item) => ({ id: item.id, ...(item.title ? { title: item.title } : {}), ...(item.text ? { text: item.text } : {}), ...(item.role ? { role: item.role } : {}), ...(item.pages ? { pages: item.pages } : {}) })

/**
 * What the page may see of one oral activity: the parts and how each is drawn; once drawn, the drawn
 * items and the candidate's choice. Never the rest of the pool.
 */
export function oralDrawState(material, history, activityId, { submitted, examStarted }) {
  if (!material) return { available: false, drawn: null }
  const drawn = history.find((e) => e.type === 'oral-drawn' && e.activityId === activityId)
  const parts = material.data.parts
  const base = { available: true, parts: parts.map(outline), locked: submitted, choiceLocked: submitted || examStarted }
  if (!drawn) return { ...base, drawn: null }
  const result = []
  for (const entry of drawn.parts) {
    const part = parts.find((p) => p.id === entry.partId)
    const items = entry.items.map((id) => part?.pool?.find((item) => item.id === id))
    // Material corrected after the draw: the ids no longer name the same pool, so nothing is guessed.
    if (!part || items.some((item) => !item)) return { ...base, drawn: null, stale: true }
    const chosen = history.findLast((e) => e.type === 'oral-chosen' && e.activityId === activityId && e.partId === part.id)?.itemId ?? null
    result.push({ partId: part.id, items: items.map(shown), chosen: part.draw.choose < part.draw.count ? chosen : null })
  }
  return { ...base, drawn: { at: drawn.at, parts: result } }
}

/**
 * What the live examiner is told of one oral activity (server/liveExaminer.mjs, examInstruction; 用户 2026-12-13 定):
 * every part of the oral and, for the parts that draw, the items this practice drew and the candidate's choice
 * (`chosen`: an index into `items`, or null while a choice is still to be made). Null when there is no material,
 * nothing was drawn yet, or the material changed after the draw: the examiner then asks the candidate.
 */
export function oralScene(material, history, activityId) {
  const state = oralDrawState(material, history, activityId, { submitted: false, examStarted: false })
  if (!state.available || !state.drawn) return null
  return material.data.parts.map((part) => {
    const drawn = state.drawn.parts.find((entry) => entry.partId === part.id)
    const base = { number: part.number, titleFr: part.titleFr, kind: part.kind, ...(part.instructionFr ? { instructionFr: part.instructionFr } : {}) }
    if (!drawn) return base
    const index = drawn.items.findIndex((item) => item.id === drawn.chosen)
    return { ...base, choose: part.draw.choose, chosen: index >= 0 ? index : null,
      items: drawn.items.map((item) => ({ ...(item.title ? { title: item.title } : {}), ...(item.text ? { text: item.text } : {}), ...(item.role ? { role: item.role } : {}) })) }
  })
}

/** Store actions; `context`, `save`, `serial` and `base` are the exam store's own. */
export function createOralDrawActions({ content, context, save, serial, base, random = randomInt }) {
  async function oral(activityId) {
    const ctx = await context(activityId)
    if (ctx.started.section !== 'po') throw new ExamError('只有口语分项可以抽题。')
    const own = ctx.history.filter((e) => e.activityId === activityId)
    const submitted = own.some((e) => e.type === 'section-submitted'), examStarted = own.some((e) => e.type === 'oral-exam-started')
    let paused = false
    if (ctx.started.mockId) {
      const marks = ctx.history.filter((e) => e.mockId === ctx.started.mockId && ['paused', 'resumed'].includes(e.type))
      paused = marks.at(-1)?.type === 'paused'
    }
    const material = await readOralDraw(content, ctx.manifest.id)
    return { ...ctx, material, submitted, examStarted, paused }
  }
  const state = (ctx, history = ctx.history) => oralDrawState(ctx.material, history, ctx.started.activityId, ctx)
  return {
    oralDrawState: async (activityId) => state(await oral(activityId)),
    // No redraw, in a practice or a mock: the real exam has none. A new practice draws again.
    oralDraw: (input) => serial(async () => {
      const ctx = await oral(input?.activityId)
      const existing = state(ctx)
      if (!existing.available) throw new ExamError('这套样题没有整理好的抽题材料。', 404)
      if (existing.drawn || existing.stale) return existing
      if (ctx.submitted) throw new ExamError('本项已交卷，不能再抽题。', 409)
      if (ctx.paused) throw new ExamError('请先继续模拟考。', 409)
      const event = { ...base(ctx.started), type: 'oral-drawn', drawFingerprint: ctx.material.fingerprint,
        parts: ctx.material.data.parts.filter((part) => part.draw).map((part) => ({ partId: part.id, items: drawItems(part.pool, part.draw.count, random) })) }
      await save(event)
      return state(ctx, [...ctx.history, event])
    }),
    // A choice can change while preparing; once the exam has begun the first choice stands.
    oralChoose: (input) => serial(async () => {
      const ctx = await oral(input?.activityId), current = state(ctx)
      const part = current.drawn?.parts.find((p) => p.partId === input.partId)
      const rule = ctx.material?.data.parts.find((p) => p.id === input.partId)?.draw
      if (!part || !rule || rule.choose >= rule.count || !part.items.some((item) => item.id === input.itemId)) throw new ExamError('只能在抽到的题里选。')
      if (part.chosen === input.itemId) return current
      if (ctx.submitted) throw new ExamError('本项已交卷，不能再改选。', 409)
      if (part.chosen && ctx.examStarted) throw new ExamError('考试已经开始，不能再换题。', 409)
      if (ctx.paused) throw new ExamError('请先继续模拟考。', 409)
      const event = { ...base(ctx.started), type: 'oral-chosen', partId: part.partId, itemId: input.itemId }
      await save(event)
      return state(ctx, [...ctx.history, event])
    }),
  }
}
