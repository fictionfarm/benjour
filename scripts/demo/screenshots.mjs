// The README's screenshots, taken from the demo page: authored placeholder content only, never the
// learner's own records, textbooks or magazines. Start `pnpm dev:demo` first, then run this file.
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../docs/screenshots')
// [file, page, a text that is on screen once the page has loaded]
const pages = [
  ['today', '#/', '顺手练变位'],
  ['reader', '#/library/cahiers/article-aaaaaaaaaaaaaa', 'La fenêtre du jardin'],
  ['practice', '#/practice', '正确率最低的语法点'],
  ['progress', '#/me', '里程碑'],
]
// The Mac app's default window size (macos/Sources/Parcours/App/ParcoursApp.swift).
const size = [1280, 820]

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1440, height: 1120 }, deviceScaleFactor: 1.5, reducedMotion: 'reduce', locale: 'zh-CN', colorScheme: 'light' })
await context.addInitScript(([width, height]) => {
  try { localStorage.setItem('benjour.demo.onboarding.seen', '1'); localStorage.setItem('parcours.demo.window', `${width}x${height}`) } catch { /* The preview works without storage. */ }
}, size)
const page = await context.newPage()
await page.goto('http://127.0.0.1:5195/desktop')
// The preview's own menu bar and dock are not part of the app.
await page.addStyleTag({ content: '.menubar, .dock { visibility: hidden !important; }' })
const app = page.frameLocator('#demo-app')
await app.getByRole('navigation', { name: '主导航' }).waitFor()
for (const [name, hash, text] of pages) {
  await page.frame({ url: /frame=mac/u }).evaluate((value) => { window.location.hash = value }, hash)
  await app.getByText(text).first().waitFor()
  await page.waitForTimeout(1500)
  const box = await page.locator('#window').boundingBox()
  // Room around the window for its shadow.
  await page.screenshot({ path: join(out, `${name}.png`), clip: { x: box.x - 56, y: box.y - 44, width: box.width + 112, height: box.height + 128 } })
}
await browser.close()
