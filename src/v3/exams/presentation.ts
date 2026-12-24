import type { Exam, ExamItem, SectionCode } from './types'
import { sectionNames } from './types'

export const audienceNames: Record<string, string> = { tp: '成人', junior: '青少年', prim: '少儿', pro: '职业' }
export const examNumber = (exam: Exam) => Number(exam.id.match(/-sujet-(\d+)(?:-|$)/u)?.[1] ?? exam.title.match(/样题\s*(\d+)/u)?.[1] ?? NaN)
export const examTitle = (exam: Exam) => exam.category !== 'prep-book' && Number.isFinite(examNumber(exam)) ? `样题 ${examNumber(exam)} · ${audienceNames[exam.audience] ?? exam.audience}` : exam.title
export const examSectionTitle = (exam: Exam, section: SectionCode) => exam.category === 'prep-book' ? exam.title : `${exam.title} · ${sectionNames[section]}`
export const prepItemLabel = (item: Pick<ExamItem, 'exercise' | 'number'>) => item.number === '整组' ? `活动 ${item.exercise} · 整组` : `活动 ${item.exercise} 第 ${item.number} 题`
export const prepSelfLabel = (item: Pick<ExamItem, 'exercise' | 'number'>) => item.number === '整组' ? `活动 ${item.exercise} 整组自评分` : `${prepItemLabel(item)}自评分`

const ALL_PARTS: SectionCode[] = ['co', 'ce', 'pe', 'po']
/** The parts a mock exam of this paper holds; none when it cannot be sat. */
export const mockParts = (exam: Exam): SectionCode[] => exam.mock?.eligible ? exam.mock.sections ?? ALL_PARTS : []
/** What can be done with a paper, as the list says it in a word or two: sit all four parts, sit some, practise single parts, or only page through. */
export function paperReach(exam: Exam) {
  const parts = mockParts(exam)
  if (parts.length === ALL_PARTS.length) return '可模拟考'
  if (parts.length) return `可考 ${parts.length} 项`
  return ALL_PARTS.some((code) => exam.sections[code]?.practice) ? '分项练习' : '只能翻看'
}
/** Why a mock of this paper leaves parts out, in one line; empty when it holds all four or cannot be sat. */
export function mockGapLine(exam: Exam) {
  const missing = exam.mock?.eligible ? exam.mock.missing ?? [] : []
  if (!missing.length) return ''
  return `模拟考只考${mockParts(exam).map((code) => sectionNames[code]).join('、')}：${missing.map(gapWhy).join('，')}。不满四项不判通过。`
}
const gapWhy = ({ code, reasons }: { code: SectionCode; reasons: string[] }) => reasons.some((reason) => reason.includes('音频')) ? `${sectionNames[code]}没有音频`
  : reasons.some((reason) => reason.includes('尚不能答题')) ? `${sectionNames[code]}的题目还不能作答` : `卷子里没有${sectionNames[code]}页`
/** Why no mock of this paper can be started, in one line; empty when one can. A paper with fewer than two parts to sit
    names each missing part once, not the three checks behind it. */
export function mockBlockLine(exam: Exam) {
  const mock = exam.mock
  if (!mock || mock.eligible) return ''
  const missing = mock.missing ?? [], sectional = new Set(missing.flatMap((gap) => gap.reasons))
  const general = mock.reasons.filter((reason) => !sectional.has(reason))
  const short = general.length < mock.reasons.length ? `能考的分项不足两项（${missing.map(gapWhy).join('，')}）。` : ''
  return `不能模拟考：${general.join('')}${short}` + (general.length || short ? '' : '这套还没有导入完整。')
}

const AUDIENCE_ORDER = Object.keys(audienceNames)
const audienceRank = (exam: Exam) => { const rank = AUDIENCE_ORDER.indexOf(exam.audience); return rank < 0 ? AUDIENCE_ORDER.length : rank }
/** Materials never enter the paper list. Papers read in subject order (样题 1, 2, 3 … 17, by the subject
    number, not the CEFR digit), then by audience; papers without a number follow, by id. */
export function examEntries(exams: Exam[], level: string, audience: string, group: string) {
  const number = (exam: Exam) => { const value = examNumber(exam); return Number.isFinite(value) ? value : Infinity }
  return exams.filter((exam) => exam.level === level && (audience === 'all' || exam.audience === audience)
    && (exam.category ?? 'paper') === group)
    .sort((a, b) => (number(a) === number(b) ? 0 : number(a) < number(b) ? -1 : 1)
      || audienceRank(a) - audienceRank(b)
      || a.id.localeCompare(b.id, 'fr', { numeric: true }))
}

/** 6 rows fit in the 1440×900 catalogue after the header and both filter bars. */
export const EXAM_ROW_HEIGHT = 80

// Answer keys cross out unused matching alternatives with a run of x; whole-exercise references keep that text.
export const readableReference = (text: string) => text.replace(/(?<![\p{L}\p{N}])[xX]{3,}(?:[ \t]+[xX]{2,})*(?![\p{L}\p{N}])/gu, '不对应任何情境')

/** How an answer option reads on the card and in the result: true/false are stored values, not words. */
export const optionLabel = (option: string) => ({ none: '不对应任何情境', true: '是 / Vrai', false: '否 / Faux' }[option] ?? option)
/** A submitted answer as the learner chose it; a justified true/false keeps its reason after the choice. */
export const responseLabel = (item: Pick<ExamItem, 'type'>, response: string) => {
  if (item.type !== 'boolean' && item.type !== 'judgement') return response
  const [choice, ...reason] = response.split('\n')
  const text = reason.join('\n').trim()
  return `${optionLabel(choice)}${text ? `；理由：${text}` : ''}`
}
