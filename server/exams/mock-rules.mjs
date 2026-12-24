import { createHash } from 'node:crypto'

export const SECTIONS = ['co', 'ce', 'pe', 'po']
export const DURATIONS = {
  A1: [20, 30, 30, 10, 7], A2: [25, 30, 45, 10, 8], B1: [25, 35, 45, 10, 15],
  B2: [30, 60, 60, 30, 20], C1: [40, 50, 150, 60, 30],
}
const SECTION_NAMES = { co: '听力', ce: '阅读', pe: '写作', po: '口语' }
/** Why one part of this paper cannot be sat in a mock exam; empty when it can. */
function sectionGaps(manifest, code) {
  const section = manifest.sections[code], name = SECTION_NAMES[code], reasons = []
  if (['co', 'ce'].includes(code) && !section?.practice) reasons.push(`${name}尚不能答题。`)
  if (code === 'co' && !section?.audio?.some((a) => a.path)) reasons.push('听力缺少音频。')
  if (!section?.pages?.length || section.pagesLocated === false) reasons.push(`${name}考生册页码未定位。`)
  return reasons
}
/**
 * Whether this paper can be sat as a mock exam, and with which parts. Until 0.9.4 all four had to be there,
 * which left 21 of 131 papers: most sample papers come without their oral pages, many without the recording.
 * Now the mock holds the parts the paper really has (`sections`, in exam order; two at least), and `missing`
 * says which are left out and why. Only a mock of all four is judged passed or failed (mock-store.mjs).
 * `reasons`: why no mock can be started at all.
 */
export function mockEligibility(manifest) {
  const reasons = []
  if (manifest.category === 'prep-book' || /^(?:abc|entrainez)-delf-b2-/u.test(manifest.id)) reasons.push('备考书只作分项练习，不计入官方成绩。')
  if (!DURATIONS[manifest.level]) reasons.push('A1.1 和 C2 还没有模拟考。')
  const gaps = SECTIONS.map((code) => ({ code, reasons: sectionGaps(manifest, code) }))
  const sections = gaps.filter((gap) => !gap.reasons.length).map((gap) => gap.code), missing = gaps.filter((gap) => gap.reasons.length)
  if (sections.length < 2) reasons.push(...missing.flatMap((gap) => gap.reasons))
  return { eligible: !reasons.length, reasons, sections, missing }
}
/** Whether every part a mock holds is handed in: its answers, self-marks and AI feedback open only then. A mock begun before 0.9.5 lists no parts and holds all four. */
export function mockHandedIn(history, mockId) {
  const held = history.find((e) => e.type === 'mock-started' && e.mockId === mockId)?.sections?.length || SECTIONS.length
  return history.filter((e) => e.mockId === mockId && e.type === 'section-submitted').length >= held
}
export function mockDurations(manifest) {
  const table = DURATIONS[manifest.level]
  if (!table) return null
  const positive = (v, fallback) => Number.isFinite(v) && v > 0 ? v : fallback
  return {
    co: positive(manifest.sections.co.durationMinutes, table[0]),
    ce: positive(manifest.sections.ce.durationMinutes, table[1]),
    pe: positive(manifest.sections.pe.durationMinutes, table[2]),
    po: { preparation: positive(manifest.sections.po.preparationMinutes, table[3]), exam: positive(manifest.sections.po.durationMinutes, table[4]) },
  }
}
// Production exercise weights are used only when the imported totals add up to 25.
// Older 6a manifests have no production exercise structure: one explicit whole-section
// self-assessment is safer than inventing official exercises or their weights.
export function productionItems(manifest, code) {
  const exercises = manifest.sections[code].exercises ?? []
  const verified = exercises.length && new Set(exercises.map((e) => String(e.number))).size === exercises.length && exercises.every((e) => e.total > 0 && Number.isInteger(e.total * 2)) && exercises.reduce((n, e) => n + e.total, 0) === 25
  return (verified ? exercises : [{ number: '整项', total: 25 }]).map((e) => ({
    itemId: `prod-${createHash('sha256').update(`${manifest.id}:${code}:${e.number}`).digest('hex').slice(0, 32)}`,
    number: String(e.number), exercise: String(e.number), type: 'open', points: e.total, auto: false, options: [], answer: null, reference: '',
  }))
}
/** `held`: the parts this mock holds. Fewer than four is never judged: the pass mark is 50 of the full 100. */
export function passResult(scores, complete, held = SECTIONS) {
  const total = SECTIONS.reduce((n, s) => n + (scores[s] ?? 0), 0)
  if (!complete || held.length < SECTIONS.length) return { total, passed: null, deficit: null, belowMinimum: [] }
  const belowMinimum = SECTIONS.filter((s) => scores[s] < 5)
  return { total, passed: total >= 50 && !belowMinimum.length, deficit: Math.max(0, 50 - total), belowMinimum }
}
export function pauseStats(events, mockId, until, section) {
  let opened, count = 0, milliseconds = 0
  for (const event of events) {
    if (event.mockId !== mockId || (section && event.section !== section) || Date.parse(event.at) > until) continue
    if (event.type === 'paused' && opened === undefined) { opened = Date.parse(event.at); count++ }
    if (event.type === 'resumed' && opened !== undefined) { milliseconds += Math.max(0, Date.parse(event.at) - opened); opened = undefined }
  }
  if (opened !== undefined) milliseconds += Math.max(0, until - opened)
  return { count, seconds: Math.floor(milliseconds / 1000), milliseconds, paused: opened !== undefined }
}
