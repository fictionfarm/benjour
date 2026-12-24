import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from '@playwright/test'
import base from './playwright.config'

// The spec reads what the server's stand-in model (scripts/phase8a/e2e-hook.mjs) writes, so the test
// processes and the server must share these. Playwright loads this file again in each worker: `??=`
// keeps the folders the first load made, which the workers inherit.
process.env.PARCOURS_MATERIAL_FIXTURE = '1'
process.env.PARCOURS_CONTENT_DIR ??= mkdtempSync(join(tmpdir(), 'parcours-material-e2e-content-'))
process.env.PARCOURS_MATERIAL_EVIDENCE ??= mkdtempSync(join(tmpdir(), 'parcours-material-e2e-evidence-'))
const port = Number(process.env.PARCOURS_E2E_PORT ?? 4173)

// The default config's server settings: fresh stand-ins for the learn folder, HOME, caches and private libraries.
const server = base.webServer as Exclude<NonNullable<typeof base.webServer>, unknown[]>

export default defineConfig({
  ...base, testMatch: 'phase8a-material-questions.spec.ts',
  webServer: {
    ...server,
    command: `pnpm exec vite build --config scripts/phase8a/vite-fixture.config.ts && node --import ./scripts/phase8a/e2e-hook.mjs server/index.mjs --host 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}`,
    env: { ...server.env, PARCOURS_MAC_APP: '0', PARCOURS_MATERIAL_FIXTURE: '1',
      PARCOURS_LEARN_DIR: mkdtempSync(join(tmpdir(), 'parcours-material-e2e-learn-')),
      PARCOURS_CONTENT_DIR: process.env.PARCOURS_CONTENT_DIR, PARCOURS_MATERIAL_EVIDENCE: process.env.PARCOURS_MATERIAL_EVIDENCE },
  },
})
