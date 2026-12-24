import { describe, expect, it } from 'vitest'
import { countedAsActivity, createWriteActivity, readsLearnFolder, refusedDuringMaintenance, settlesWithin, writesLearnFolder } from './writeActivity.mjs'

const at = (path) => new URL(path, 'http://127.0.0.1')

describe('learn-folder writes during a restore', () => {
  it('counts the GETs that write learn/ alongside /api/learn/* and every non-GET', () => {
    for (const path of ['/api/listening/next', '/api/listening/next?activity=a', '/api/library/cahiers/daily?date=2026-12-03', '/api/library/cahiers/article?id=x',
      '/api/library/imported/magazines/daily', '/api/library/imported/magazines/article?id=book-0123456789abcdef-a1', '/api/learn/records']) {
      expect(writesLearnFolder('GET', at(path))).toBe(true)
    }
    expect(writesLearnFolder('POST', at('/api/writing/correct'))).toBe(true)
  })
  it('leaves read-only GETs and cover previews alone', () => {
    for (const path of ['/api/health', '/api/listening/catalogue', '/api/library/cahiers/index', '/api/library/cahiers/daily?preview=1',
      '/api/library/imported/magazines/daily?preview=1', '/api/library/imported/literature']) {
      expect(writesLearnFolder('GET', at(path))).toBe(false)
    }
  })
  it('waits for a tracked write before reporting idle', async () => {
    const activity = createWriteActivity()
    let finish
    activity.track(new Promise((resolve) => { finish = resolve }))
    expect(await activity.idle(20)).toBe(false)
    finish()
    expect(await activity.idle(1_000)).toBe(true)
  })
})

describe('an export or a restore under way', () => {
  it('refuses writes, lets HEAD and the plain reads under /api/learn/ through', () => {
    expect(writesLearnFolder('HEAD', at('/api/learn/exams/recordings/a.m4a'))).toBe(false)
    expect(refusedDuringMaintenance('HEAD', at('/api/library/books/x/file'))).toBe(false)
    for (const path of ['/api/learn/records', '/api/learn/pruning', '/api/learn/examples', '/api/learn/edito/transcript?collection=a&track=1', '/api/learn/exams/result?activity=x', '/api/learn/exams/recordings/a.m4a',
      '/api/learn/words', '/api/learn/mainline/catalogue', '/api/learn/textbook/progress', '/api/learn/exams/mock?mock=m1']) {
      expect(refusedDuringMaintenance('GET', at(path))).toBe(false)
    }
    expect(refusedDuringMaintenance('GET', at('/api/learn/tasks'))).toBe(true) // settles exam tasks: it writes
    expect(refusedDuringMaintenance('GET', at('/api/listening/next'))).toBe(true)
    expect(refusedDuringMaintenance('POST', at('/api/learn/attempts'))).toBe(true)
    expect(refusedDuringMaintenance('POST', at('/api/learn/words'))).toBe(true)
    expect(refusedDuringMaintenance('GET', at('/api/learn/mainline/today'))).toBe(true) // not checked: stays refused
  })
  it('waits for the GETs outside /api/learn/ that read the learn folder, without refusing them', () => {
    for (const path of ['/api/listening/catalogue', '/api/listening/material?textbook=x', '/api/library/cahiers/daily?preview=1', '/api/library/imported/magazines/daily?preview=1', '/api/ai/chats', '/api/ai/chats/c1']) {
      expect(readsLearnFolder('GET', at(path))).toBe(true)
      expect(refusedDuringMaintenance('GET', at(path))).toBe(false)
    }
    expect(readsLearnFolder('GET', at('/api/listening/edito/audio'))).toBe(false) // a stream that reads no learning record
    expect(readsLearnFolder('HEAD', at('/api/listening/catalogue'))).toBe(false)
  })
  // 0.9.4: /api/learn/reset was counted, so 从零开始 waited for itself and was refused after thirty seconds.
  it('does not count its own requests among the work it waits for', () => {
    for (const path of ['/api/learn/restore', '/api/learn/restore/confirm', '/api/learn/restore/cancel', '/api/learn/reset', '/api/learn/backup']) {
      expect(countedAsActivity('POST', at(path))).toBe(false)
    }
    for (const [method, path] of [['POST', '/api/learn/attempts'], ['GET', '/api/learn/records'], ['GET', '/api/listening/next'], ['GET', '/api/listening/catalogue'],
      ['GET', '/api/library/books'], ['GET', '/api/library/catalog/items'], ['POST', '/api/writing/correct']]) {
      expect(countedAsActivity(method, at(path))).toBe(true)
    }
    expect(countedAsActivity('GET', at('/api/health'))).toBe(false)
    expect(countedAsActivity('HEAD', at('/api/learn/exams/recordings/a.m4a'))).toBe(false)
  })
  it('settlesWithin answers false when work runs past the limit', async () => {
    expect(await settlesWithin([Promise.resolve()], 50)).toBe(true)
    expect(await settlesWithin([new Promise(() => undefined)], 5)).toBe(false)
  })
})
