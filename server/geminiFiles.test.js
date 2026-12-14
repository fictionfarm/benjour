// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { deleteGeminiFile, GeminiFileError, uploadGeminiFile } from './geminiFiles.mjs'

// An invented key and bytes; `fetch` is a stand-in and nothing goes on the network.
const KEY = 'test-key-not-real-0123456789'
const ORIGIN = 'https://generativelanguage.googleapis.com'
const audio = Buffer.from('RIFF invented bytes')
const json = (body, init = {}) => new Response(JSON.stringify(body), { status: 200, ...init })
const started = (url = `${ORIGIN}/upload/v1beta/files?upload_id=invented`) => new Response('{}', { status: 200, headers: { 'x-goog-upload-url': url } })
const file = (state = 'ACTIVE') => ({ name: 'files/abc-123', uri: `${ORIGIN}/v1beta/files/abc-123`, state })
const queue = (...replies) => { const list = [...replies]; return vi.fn(async () => { const next = list.shift(); if (next instanceof Error) throw next; return next }) }

describe('a recording uploaded through Google’s Files API', () => {
  it('starts a resumable upload with the key in a header, sends the bytes to the address Google gave without the key, and answers the file', async () => {
    const fetch = queue(started(), json({ file: file() }))
    await expect(uploadGeminiFile(KEY, audio, {}, { fetch })).resolves.toEqual({ name: 'files/abc-123', uri: `${ORIGIN}/v1beta/files/abc-123`, mimeType: 'audio/wav' })
    const [first, second] = fetch.mock.calls
    expect(first[0]).toBe(`${ORIGIN}/upload/v1beta/files`)
    expect(first[1].headers).toMatchObject({ 'x-goog-api-key': KEY, 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start', 'X-Goog-Upload-Header-Content-Length': String(audio.length), 'X-Goog-Upload-Header-Content-Type': 'audio/wav' })
    // Nothing of the learner in the file's name, and the key is never in an address.
    expect(first[1].body).toBe('{"file":{"display_name":"oral"}}')
    expect(second[0]).toBe(`${ORIGIN}/upload/v1beta/files?upload_id=invented`)
    expect(second[1].body).toBe(audio)
    expect(second[1].headers).toEqual({ 'Content-Length': String(audio.length), 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' })
    for (const [url, init] of fetch.mock.calls) { expect(url).not.toContain(KEY); expect(init.redirect).toBe('error') }
  })
  it('waits while Google is processing the file', async () => {
    const fetch = queue(started(), json({ file: file('PROCESSING') }), json(file('PROCESSING')), json(file('ACTIVE'))), wait = vi.fn(async () => {})
    await expect(uploadGeminiFile(KEY, audio, {}, { fetch, wait })).resolves.toMatchObject({ name: 'files/abc-123' })
    expect(wait).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[2]).toMatchObject([`${ORIGIN}/v1beta/files/abc-123`, { method: 'GET', headers: { 'x-goog-api-key': KEY } }])
  })
  it('a file that never becomes usable is deleted before the failure', async () => {
    const fetch = queue(started(), json({ file: file('PROCESSING') }), json(file('FAILED')), json({}))
    await expect(uploadGeminiFile(KEY, audio, {}, { fetch, wait: async () => {} })).rejects.toMatchObject({ code: 'failed', message: '录音没有传到 Google，请稍后重试。' })
    expect(fetch.mock.calls[3]).toMatchObject([`${ORIGIN}/v1beta/files/abc-123`, { method: 'DELETE' }])
  })
  it('never sends the recording to another host, whatever the answer says', async () => {
    for (const url of ['https://example.invalid/upload', 'http://generativelanguage.googleapis.com/upload', '']) {
      const fetch = queue(started(url))
      await expect(uploadGeminiFile(KEY, audio, {}, { fetch })).rejects.toBeInstanceOf(GeminiFileError)
      expect(fetch).toHaveBeenCalledOnce()
    }
    // Nor does it take a file whose address is elsewhere.
    await expect(uploadGeminiFile(KEY, audio, {}, { fetch: queue(started(), json({ file: { ...file(), uri: 'https://example.invalid/f' } })) })).rejects.toBeInstanceOf(GeminiFileError)
  })
  it('gives fixed reasons, never Google’s own text or the key', async () => {
    const secret = `raw google text ${KEY}`
    const cases = [[new Response(secret, { status: 403 }), 'auth', 401], [new Response(secret, { status: 429 }), 'quota', 429], [new Response(secret, { status: 413 }), 'size', 413],
      [new Response(secret, { status: 500 }), 'failed', 502], [new Error(secret), 'network', 502]]
    for (const [answer, code, statusCode] of cases) {
      const error = await uploadGeminiFile(KEY, audio, {}, { fetch: queue(answer) }).catch((reason) => reason)
      expect(error).toMatchObject({ code, statusCode }); expect(error.message).not.toContain('raw'); expect(error.message).not.toContain(KEY)
    }
    await expect(uploadGeminiFile(KEY, Buffer.alloc(0), {}, { fetch: queue() })).rejects.toBeInstanceOf(GeminiFileError)
  })
  it('stops when the request is cancelled', async () => {
    const controller = new AbortController(); controller.abort()
    const fetch = queue(started())
    await expect(uploadGeminiFile(KEY, audio, { signal: controller.signal }, { fetch })).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetch).not.toHaveBeenCalled()
  })
  it('deletes a file by its name and never throws', async () => {
    const fetch = queue(json({}), new Response('no', { status: 404 }), new Error('down'))
    expect(await deleteGeminiFile(KEY, 'files/abc-123', { fetch })).toBe(true)
    expect(fetch.mock.calls[0]).toMatchObject([`${ORIGIN}/v1beta/files/abc-123`, { method: 'DELETE', headers: { 'x-goog-api-key': KEY } }])
    expect(await deleteGeminiFile(KEY, 'files/abc-123', { fetch })).toBe(false)
    expect(await deleteGeminiFile(KEY, 'files/abc-123', { fetch })).toBe(false)
    // A name that is not a file's is not asked for.
    expect(await deleteGeminiFile(KEY, '../models/x', { fetch })).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(3)
  })
})
