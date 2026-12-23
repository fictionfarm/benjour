// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Readable, Writable } from 'node:stream'
import { createExamStore } from './store.mjs'
import { createExamRoutes } from './index.mjs'
import { drawItems, oralDrawProblems, quotedTexts } from './oral-draw.mjs'
import { mockFixtureManifest } from '../../scripts/content/exams/mock-fixture.mjs'

// 自编的卡片和情景，不是样题原文。
const cards = ['Couleur ?', 'Jardin ?', 'Vélo ?', 'Musique ?', 'Cuisine ?', 'Voyage ?', 'Chat ?', 'Marché ?']
export function inventedDraw(id) {
  return { schemaVersion: 1, examId: id, provenance: { transcribedBy: '测试', createdAt: '2026-12-13', source: '自编夹具' }, parts: [
    { id: 'entretien', number: 1, titleFr: 'Entretien inventé', kind: 'interview', draw: null },
    { id: 'echange', number: 2, titleFr: 'Cartes inventées', kind: 'cards', draw: { count: 6, choose: 6 }, pool: cards.map((text, i) => ({ id: `c${i + 1}`, text })) },
    { id: 'dialogue', number: 3, titleFr: 'Scènes inventées', kind: 'situations', draw: { count: 2, choose: 1 }, pool: [
      { id: 's1', title: 'À la fromagerie imaginaire', text: 'Vous achetez trois fromages inventés.', role: 'L’examinateur joue le fromager.' },
      { id: 's2', title: 'Au bureau des nuages', text: 'Vous réservez un nuage pour samedi.', role: 'L’examinateur joue l’employé.' },
      { id: 's3', title: 'Chez le fleuriste lunaire', text: 'Vous choisissez un bouquet de lune.' },
    ] },
  ] }
}

let root, content, directory, manifest, store, clock
const write = (data) => writeFile(join(content, 'exams', manifest.id, 'oral-draw.json'), JSON.stringify(data))
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'exam-oral-draw-')); content = join(root, 'content'); directory = join(root, 'learn')
  manifest = mockFixtureManifest()
  await mkdir(join(content, 'exams', manifest.id), { recursive: true })
  await writeFile(join(content, 'exams', manifest.id, 'manifest.json'), JSON.stringify(manifest))
  clock = Date.parse('2026-12-13T08:00:00.000Z')
  store = createExamStore({ content, directory, now: () => new Date(clock) })
})
afterEach(async () => { await rm(root, { recursive: true, force: true }) })
const startOral = (activityId = 'oral-one') => store.start({ activityId, sessionId: activityId, section: 'po', sourceRef: manifest.sourceRef, timed: false })

describe('抽题材料格式', () => {
  it('自编夹具合格；逐项报出错误', () => {
    expect(oralDrawProblems(inventedDraw('x'), 'x')).toEqual([])
    const bad = inventedDraw('x')
    bad.parts[1].draw = { count: 9, choose: 6 }; bad.parts[2].draw = { count: 3, choose: 2 }; bad.parts[2].pool[0].id = 's2'; delete bad.provenance.source
    const problems = oralDrawProblems(bad, 'y')
    expect(problems.join('\n')).toMatch(/examId/u)
    expect(problems.join('\n')).toMatch(/provenance/u)
    expect(problems.join('\n')).toMatch(/parts\[1\]\.pool：至少 9 项/u)
    expect(problems.join('\n')).toMatch(/choose：只能是 1/u)
    expect(problems.join('\n')).toMatch(/pool\[1\]\.id/u)
    expect(oralDrawProblems({ ...inventedDraw('x'), parts: [{ id: 'a', number: 1, titleFr: 'A', kind: 'interview', draw: null }] }, 'x')).toContain('parts：至少有一个部分抽题')
  })
  it('原文核对只跳过从图片照录的项', () => {
    const data = inventedDraw('x'); data.parts[2].pool[2].verbatim = 'image'
    const quoted = quotedTexts(data).map((q) => q.where)
    expect(quoted).toContain('dialogue.s1.role'); expect(quoted).not.toContain('dialogue.s3.title')
  })
  it('均匀洗牌，抽到的互不重复', () => {
    const pool = cards.map((text, i) => ({ id: `c${i}` }))
    expect(drawItems(pool, 6, (n) => n - 1)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'c5'])
    expect(new Set(drawItems(pool, 6)).size).toBe(6)
  })
})

describe('分项练习抽题', () => {
  it('没有材料时说明不可抽，不假装；格式不对时报错', async () => {
    await startOral()
    expect(await store.oralDrawState('oral-one')).toEqual({ available: false, drawn: null })
    await expect(store.oralDraw({ activityId: 'oral-one' })).rejects.toThrow('没有整理好的抽题材料')
    await write({ ...inventedDraw(manifest.id), schemaVersion: 2 })
    await expect(store.oralDrawState('oral-one')).rejects.toThrow('格式不对')
  })
  it('抽一次记进 exams.jsonl，重进看到同一组题，不发题池', async () => {
    await write(inventedDraw(manifest.id)); await startOral()
    const before = await store.oralDrawState('oral-one')
    expect(before).toMatchObject({ available: true, drawn: null, parts: [{ id: 'entretien', draw: null }, { id: 'echange', draw: { count: 6, choose: 6 } }, { id: 'dialogue' }] })
    expect(JSON.stringify(before)).not.toContain('Couleur')
    const drawn = await store.oralDraw({ activityId: 'oral-one' })
    expect(drawn.drawn.parts.map((p) => [p.partId, p.items.length, p.chosen])).toEqual([['echange', 6, null], ['dialogue', 2, null]])
    expect(JSON.stringify(drawn).match(/"text":"[^"]+ \?"/gu)).toHaveLength(6)
    expect(await store.oralDraw({ activityId: 'oral-one' })).toEqual(drawn)
    const reopened = createExamStore({ content, directory })
    expect(await reopened.oralDrawState('oral-one')).toEqual(drawn)
    const events = (await readFile(join(directory, 'exams.jsonl'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
    expect(events.filter((e) => e.type === 'oral-drawn')).toHaveLength(1)
    expect(events.at(-1)).toMatchObject({ type: 'oral-drawn', activityId: 'oral-one', section: 'po', drawFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/u) })
    expect(events.at(-1)).not.toHaveProperty('pool')
  })
  it('二选一：准备时可改选，考试开始后定下，交卷后不能再抽', async () => {
    await write(inventedDraw(manifest.id)); await startOral()
    const store2 = createExamStore({ content, directory, now: () => new Date(clock), random: () => 0 })
    const drawn = await store2.oralDraw({ activityId: 'oral-one' })
    const [first, second] = drawn.drawn.parts[1].items.map((item) => item.id)
    await expect(store.oralChoose({ activityId: 'oral-one', partId: 'dialogue', itemId: 's9' })).rejects.toThrow('抽到的题')
    await expect(store.oralChoose({ activityId: 'oral-one', partId: 'echange', itemId: drawn.drawn.parts[0].items[0].id })).rejects.toThrow('抽到的题')
    expect((await store.oralChoose({ activityId: 'oral-one', partId: 'dialogue', itemId: first })).drawn.parts[1].chosen).toBe(first)
    expect((await store.oralChoose({ activityId: 'oral-one', partId: 'dialogue', itemId: second })).drawn.parts[1].chosen).toBe(second)
    await store.oralExam({ activityId: 'oral-one' })
    expect(await store.oralDrawState('oral-one')).toMatchObject({ choiceLocked: true, locked: false })
    await expect(store.oralChoose({ activityId: 'oral-one', partId: 'dialogue', itemId: first })).rejects.toThrow('不能再换题')
    await store.submit({ activityId: 'oral-one', answers: {} })
    expect(await store.oralDrawState('oral-one')).toMatchObject({ locked: true, drawn: { parts: [{}, { chosen: second }] } })
  })
  it('考试开始后才抽也可以，交卷后不能抽', async () => {
    await write(inventedDraw(manifest.id)); await startOral(); await store.oralExam({ activityId: 'oral-one' })
    const drawn = await store.oralDraw({ activityId: 'oral-one' })
    const pick = drawn.drawn.parts[1].items[0].id
    expect((await store.oralChoose({ activityId: 'oral-one', partId: 'dialogue', itemId: pick })).drawn.parts[1].chosen).toBe(pick)
    await startOral('oral-two'); await store.oralExam({ activityId: 'oral-two' }); await store.submit({ activityId: 'oral-two', answers: {} })
    await expect(store.oralDraw({ activityId: 'oral-two' })).rejects.toThrow('已交卷')
  })
  it('材料改了、题号对不上时说明已更新，不猜', async () => {
    await write(inventedDraw(manifest.id)); await startOral(); await store.oralDraw({ activityId: 'oral-one' })
    const changed = inventedDraw(manifest.id); changed.parts[1].pool = changed.parts[1].pool.map((item) => ({ ...item, id: `n-${item.id}` }))
    await write(changed)
    expect(await store.oralDrawState('oral-one')).toMatchObject({ available: true, drawn: null, stale: true })
  })
  it('只有口语分项能抽', async () => {
    await write(inventedDraw(manifest.id))
    await store.start({ activityId: 'listen', sessionId: 'listen', section: 'co', sourceRef: manifest.sourceRef, timed: false })
    await expect(store.oralDraw({ activityId: 'listen' })).rejects.toThrow('只有口语')
  })
})

describe('模拟考抽题', () => {
  async function toOral(mockId = 'mock-oral') {
    await store.mockStart({ mockId, sourceRef: manifest.sourceRef })
    for (const code of ['co', 'ce', 'pe']) {
      await store.mockAction({ mockId, action: 'submit', activityId: `${mockId}-${code}`, answers: {} })
      await store.mockAction({ mockId, action: 'next' })
    }
    return `${mockId}-po`
  }
  it('准备段抽题，暂停时不能抽，重进同一组', async () => {
    await write(inventedDraw(manifest.id))
    const activity = await toOral()
    await store.mockAction({ mockId: 'mock-oral', action: 'pause', activityId: activity })
    await expect(store.oralDraw({ activityId: activity })).rejects.toThrow('继续模拟考')
    await store.mockAction({ mockId: 'mock-oral', action: 'resume', activityId: activity })
    const drawn = await store.oralDraw({ activityId: activity })
    expect(drawn.drawn.parts).toHaveLength(2)
    expect(await createExamStore({ content, directory, now: () => new Date(clock) }).oralDrawState(activity)).toEqual(drawn)
    const state = await store.mockState('mock-oral')
    expect(state.current).toMatchObject({ section: 'po', phase: 'preparation' })
  })
})

describe('接口', () => {
  async function call(method, url, body) {
    const routes = createExamRoutes({ content, directory, store })
    const request = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []); request.method = method; request.url = url
    let status, data = ''
    const response = new Writable({ write(chunk, _e, done) { data += chunk; done() } })
    response.writeHead = (code) => { status = code }; response.end = (chunk) => { if (chunk) data += chunk }
    await routes(request, new URL(url, 'http://localhost'), response)
    return { status, body: JSON.parse(data) }
  }
  it('GET 读状态，POST 抽题和选择', async () => {
    await write(inventedDraw(manifest.id)); await startOral()
    expect((await call('GET', '/api/learn/exams/oral-draw?activity=oral-one')).body).toMatchObject({ available: true, drawn: null })
    const drawn = await call('POST', '/api/learn/exams/oral-draw', { activityId: 'oral-one' })
    expect(drawn.status).toBe(200)
    const itemId = drawn.body.drawn.parts[1].items[1].id
    expect((await call('POST', '/api/learn/exams/oral-choose', { activityId: 'oral-one', partId: 'dialogue', itemId })).body.drawn.parts[1].chosen).toBe(itemId)
    expect((await call('GET', '/api/learn/exams/oral-draw?activity=absent')).status).toBe(404)
  })
})
