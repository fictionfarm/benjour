import { describe, expect, it } from 'vitest'
import { examEntries, examNumber, examTitle, examSectionTitle, mockBlockLine, prepItemLabel, prepSelfLabel } from './presentation'
import type { Exam } from './types'

function paper(number: number, autoPoints = 20, changes: Partial<Exam> = {}): Exam {
  return { id: `delf-a1-sujet-${number}-tp`, title: `原编号 ${number}`, level: 'A1', audience: 'tp', category: 'paper',
    sections: { co: { practice: autoPoints > 0, autoPoints }, ce: { practice: true, autoPoints } }, ...changes } as Exam
}
describe('exam list presentation', () => {
  it('备考书标题自带分项，“我的”和播放器沿用同一标题，整组标签自然', () => {
    const prep = paper(1, 1, { category: 'prep-book', title: '自编书 · 听力 · 第一部分' })
    expect(examTitle(prep)).toBe(prep.title)
    expect(examSectionTitle(prep, 'co')).toBe(prep.title)
    expect(examSectionTitle(paper(1), 'co')).toBe('原编号 1 · 听力')
    expect(prepItemLabel({ exercise: '18', number: '整组' })).toBe('活动 18 · 整组')
    expect(prepSelfLabel({ exercise: '18', number: '整组' })).toBe('活动 18 整组自评分')
    expect(prepSelfLabel({ exercise: '18', number: 'b' })).toBe('活动 18 第 b 题自评分')
  })
  it('lists papers in subject order 1, 2, 3, 10, whatever their automatic coverage', () => {
    const data = [paper(10), paper(2), paper(1), paper(3, 25), paper(4, 0)]
    expect(examEntries(data, 'A1', 'all', 'paper').map(examNumber)).toEqual([1, 2, 3, 4, 10])
    // The same subject for two audiences: 成人 first, as the audience menu lists them.
    expect(examEntries([paper(2, 20, { id: 'delf-a1-sujet-2-junior', audience: 'junior' }), paper(17), paper(2)], 'A1', 'all', 'paper').map((exam) => exam.id))
      .toEqual(['delf-a1-sujet-2-tp', 'delf-a1-sujet-2-junior', 'delf-a1-sujet-17-tp'])
    expect(data.map(examNumber)).toEqual([10, 2, 1, 3, 4])
    expect(examTitle(paper(10))).toBe('样题 10 · 成人')
  })
  it('separates materials from both playable and browse-only papers, filters audience and level', () => {
    const data = [paper(1), paper(2, 0), paper(3, 0, { category: 'materials' }), paper(4, 20, { audience: 'prim' }), paper(5, 20, { level: 'A2' })]
    expect(examEntries(data, 'A1', 'all', 'paper').map(examNumber)).toEqual([1, 2, 4])
    expect(examEntries(data, 'A1', 'all', 'materials').map(examNumber)).toEqual([3])
    expect(examEntries(data, 'A1', 'prim', 'paper').map(examNumber)).toEqual([4])
    expect(examEntries(data, 'A2', 'all', 'paper').map(examNumber)).toEqual([5])
  })
  it('does not confuse the level digit with a subject number or invent a number for materials', () => {
    expect(examNumber(paper(9, 20, { id: 'delf-a1-1-sujet-9-prim' }))).toBe(9)
    const material = paper(1, 0, { id: 'delf-a1-grilles-fixture', title: '评分表', category: 'materials' })
    expect(examNumber(material)).toBeNaN()
    expect(examTitle(material)).toBe('评分表')
  })
})

describe('why a paper cannot be sat as a mock exam', () => {
  const paper = (mock: Omit<NonNullable<Exam['mock']>, 'durations'>) => ({ id: 'x', level: 'A1', audience: 'tp', category: 'paper', sections: {}, mock: { ...mock, durations: null } }) as unknown as Exam
  it('names each missing part once when fewer than two can be sat, instead of every check behind it', () => {
    const exam = paper({ eligible: false, sections: ['pe'], reasons: ['听力尚不能答题。', '听力缺少音频。', '听力考生册页码未定位。', '阅读尚不能答题。', '口语考生册页码未定位。'],
      missing: [{ code: 'co', reasons: ['听力尚不能答题。', '听力缺少音频。', '听力考生册页码未定位。'] }, { code: 'ce', reasons: ['阅读尚不能答题。'] }, { code: 'po', reasons: ['口语考生册页码未定位。'] }] })
    expect(mockBlockLine(exam)).toBe('不能模拟考：能考的分项不足两项（听力没有音频，阅读的题目还不能作答，卷子里没有口语页）。')
  })
  it('keeps a reason that is about the whole paper, and the reasons of a server that names no parts', () => {
    expect(mockBlockLine(paper({ eligible: false, sections: ['co', 'ce', 'pe', 'po'], missing: [], reasons: ['A1.1 和 C2 还没有模拟考。'] }))).toBe('不能模拟考：A1.1 和 C2 还没有模拟考。')
    expect(mockBlockLine(paper({ eligible: false, reasons: ['听力缺少音频。', '阅读尚不能答题。'] }))).toBe('不能模拟考：听力缺少音频。阅读尚不能答题。')
    expect(mockBlockLine(paper({ eligible: false, reasons: [] }))).toBe('不能模拟考：这套还没有导入完整。')
    expect(mockBlockLine(paper({ eligible: true, sections: ['co', 'ce'], reasons: [] }))).toBe('')
  })
})
