import { expect, test } from 'vitest'
import { VIRELANGUES, virelangueOf } from './virelangues'

test('one virelangue a day, the next day another, and « 换一句 » moves on', () => {
  expect(virelangueOf('2026-12-14')).toBe(virelangueOf('2026-12-14'))
  expect(virelangueOf('2026-12-15')).not.toBe(virelangueOf('2026-12-14'))
  expect(virelangueOf('2026-12-14', 1)).toBe(virelangueOf('2026-12-15'))
  expect(virelangueOf('not a day')).toBe(VIRELANGUES[0])
  expect(new Set(VIRELANGUES.map((item) => item.id)).size).toBe(VIRELANGUES.length)
})
