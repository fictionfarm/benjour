import { describe, expect, it } from 'vitest'
import { CLOSE_NUMBERS, drawNumber, NUMBER_KINDS, numberWords, sameNumber } from './frenchNumbers'
import { seededRandom } from './fluency'

describe('numberWords', () => {
  it.each([[0, 'zéro'], [21, 'vingt et un'], [70, 'soixante-dix'], [71, 'soixante et onze'], [77, 'soixante-dix-sept'], [80, 'quatre-vingts'], [81, 'quatre-vingt-un'], [91, 'quatre-vingt-onze'], [99, 'quatre-vingt-dix-neuf'],
    [100, 'cent'], [200, 'deux cents'], [201, 'deux cent un'], [280, 'deux cent quatre-vingts'], [1000, 'mille'], [1040, 'mille quarante'], [1789, 'mille sept cent quatre-vingt-neuf'], [1980, 'mille neuf cent quatre-vingts'], [2000, 'deux mille'], [2026, 'deux mille vingt-six']])('%i', (value, words) => expect(numberWords(value)).toBe(words))
  it('writes every number it can be asked for, each one differently', () => {
    expect(new Set(Array.from({ length: 10000 }, (_, value) => numberWords(value))).size).toBe(10000)
  })
})

describe('听数字', () => {
  it('reads its own answer back for every kind, and does not repeat the last one', () => {
    const random = seededRandom(7)
    for (const [kind] of NUMBER_KINDS) {
      let last: string | undefined
      for (let index = 0; index < 200; index++) {
        const item = drawNumber(kind, random, last)
        expect(item.shown).not.toBe(last)
        expect(sameNumber(item, item.shown)).toBe(true)
        last = item.shown
      }
    }
  })
  it('takes the ways one writes a price, a time and a phone number', () => {
    const price = { kind: 'price' as const, spoken: '', shown: '12,50' }
    for (const answer of ['12,50', '12.5', '12€50', '1250']) expect(sameNumber(price, answer)).toBe(true)
    for (const answer of ['', '12', '12,05', '125']) expect(sameNumber(price, answer)).toBe(false)
    expect(sameNumber({ kind: 'time', spoken: '', shown: '9:05' }, '09h05')).toBe(true)
    expect(sameNumber({ kind: 'phone', spoken: '', shown: '06 12 34 56 78' }, '0612345678')).toBe(true)
    expect(sameNumber({ kind: 'phone', spoken: '', shown: '06 12 34 56 78' }, '612345678')).toBe(false)
  })
  it('makes heures and minutes feminine', () => {
    const spoken = new Set<string>(), random = seededRandom(3)
    for (let index = 0; index < 4000; index++) { const item = drawNumber('time', random); if (item.shown === '21:21' || item.shown === '1:11' || item.shown === '2:01') spoken.add(item.spoken) }
    expect([...spoken].every((text) => ['vingt et une heures vingt et une', 'une heure onze', 'deux heures une'].includes(text))).toBe(true)
    expect(spoken.size).toBeGreaterThan(0)
  })
  it('lists only numbers it can say', () => { for (const pair of CLOSE_NUMBERS) for (const value of pair) expect(numberWords(value)).toBeTruthy() })
})
