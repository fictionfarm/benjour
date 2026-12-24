import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from '@playwright/test'
import base from './playwright.config'

// The one shell test that needs a textbook on the shelf. It gets the authored one: invented pages and a
// generated test tone. Playwright loads this file again in each worker, which inherits the folder made here.
if (!process.env.PARCOURS_CONTENT_DIR) {
  process.env.PARCOURS_CONTENT_DIR = mkdtempSync(join(tmpdir(), 'parcours-textbook-e2e-content-'))
  execFileSync(process.execPath, ['scripts/phase3/create-fixture.mjs', '--to', process.env.PARCOURS_CONTENT_DIR], { stdio: 'inherit' })
}
const server = base.webServer as Exclude<NonNullable<typeof base.webServer>, unknown[]>

export default defineConfig({
  ...base, testMatch: 'v4-shell.spec.ts', grep: /真实夹具音频/u,
  webServer: { ...server, env: { ...server.env, PARCOURS_CONTENT_DIR: process.env.PARCOURS_CONTENT_DIR } },
})
