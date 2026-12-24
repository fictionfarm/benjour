import { describe, expect, it } from 'vitest'
import { cellKey, seededRandom } from '@/v3/learn/fluency'
import type { ConjugationRecord } from '@/v3/learn/types'
import { drawSheet, sheetSize } from '@/v3/learn/quickSheet'

describe('顺手练变位', () => {
  it('the room decides how many lines: none, one, then more, two columns when wide', () => {
    expect(sheetSize(500, 90).count).toBe(0)
    expect(sheetSize(500, 110)).toEqual({ count: 1, columns: 1, accents: false })
    expect(sheetSize(500, 190)).toEqual({ count: 2, columns: 1, accents: true })
    expect(sheetSize(1100, 260)).toEqual({ count: 6, columns: 2, accents: true })
    expect(sheetSize(1100, 900).count).toBe(16)
  })

  it('draws without repeats, the cells last answered wrong first, and keeps the lines already on the sheet', () => {
    const missed: ConjugationRecord = { kind: 'conjugation', verb: 'aller', tense: 'présent', person: 'nous', answer: 'nous allon', correct: false, ms: 900, sessionId: 's', at: '2026-01-01T10:00:00.000Z' }
    const sheet = drawSheet(6, ['présent'], [missed], seededRandom(7))
    expect(sheet).toHaveLength(6)
    expect(cellKey(sheet[0])).toBe('aller|présent|nous')
    expect(new Set(sheet.map(cellKey)).size).toBe(6)
    const grown = drawSheet(8, ['présent'], [missed], seededRandom(9), sheet)
    expect(grown.slice(0, 6)).toEqual(sheet)
    expect(new Set(grown.map(cellKey)).size).toBe(8)
  })

  it('keeps to the verbs it is given', () => {
    const sheet = drawSheet(8, ['présent'], [], seededRandom(3), [], ["s'appeler"])
    expect(sheet).toHaveLength(6)
    expect(new Set(sheet.map((cell) => cell.verb))).toEqual(new Set(["s'appeler"]))
  })
})
