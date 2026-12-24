import { expect, it } from 'vitest'
import { deepSeekModelLabel } from './deepseekModels.mjs'

it('names the version a model name is served by, and leaves an unknown name as it is', () => {
  expect(deepSeekModelLabel('deepseek-flash')).toBe('deepseek-flash · V4.1 Flash 1214')
  expect(deepSeekModelLabel('deepseek-v4-pro')).toBe('deepseek-v4-pro · V4 Pro 0813')
  expect(deepSeekModelLabel('deepseek-next')).toBe('deepseek-next')
})
