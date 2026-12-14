// A recording too long for one inline request, handed to Gemini through Google's Files API (用户 2026-12-14 定：考官
// 评分直接带音频，用 Files API). Reference: https://ai.google.dev/gemini-api/docs/files (resumable upload, files.get,
// files.delete). Google keeps an uploaded file for 48 hours; the caller deletes it as soon as the request that used it
// is over (deleteGeminiFile), and the 48 hours are only what remains when that deletion fails.
// The key goes only in the `x-goog-api-key` header of requests to generativelanguage.googleapis.com. The upload itself
// goes to the address Google answers with, which must be on that same host, and carries no key (its address is the
// credential). Google's own error text is never passed on: every failure is one of the fixed reasons below.
const ORIGIN = 'https://generativelanguage.googleapis.com'
const FILE_NAME = /^files\/[a-z0-9-]{1,60}$/u
export const FILE_UPLOAD_TIMEOUT_MS = 5 * 60_000
export const FILE_READY_TIMEOUT_MS = 90_000

export class GeminiFileError extends Error {
  /** `code`: network | timeout | auth | quota | size | failed. */
  constructor(message, statusCode = 502, code = 'failed') { super(message); this.name = 'GeminiFileError'; this.statusCode = statusCode; this.code = code }
}
const MESSAGES = {
  network: '录音没有传到 Google：无法连接，请检查网络后重试。',
  timeout: '录音没有传到 Google：连接超时，请稍后重试。',
  auth: 'Gemini 密钥无效或没有使用权限，请在「设置 › AI 服务」移除后重新粘贴。',
  quota: 'Gemini 账户额度或文件存储空间不足，请在 Google AI Studio 检查后重试。',
  size: '录音超出 Google 文件接口的大小上限，没有上传。',
  failed: '录音没有传到 Google，请稍后重试。',
}
const fail = (code) => new GeminiFileError(MESSAGES[code], code === 'auth' ? 401 : code === 'quota' ? 429 : code === 'timeout' ? 504 : code === 'size' ? 413 : 502, code)
const codeOf = (status) => status === 401 || status === 403 ? 'auth' : status === 429 ? 'quota' : status === 413 ? 'size' : status === 408 || status === 504 ? 'timeout' : 'failed'

async function send(url, init, { signal, timeoutMs, fetch: doFetch = fetch }) {
  signal?.throwIfAborted()
  const deadline = AbortSignal.timeout(timeoutMs)
  let response, text
  try {
    response = await doFetch(url, { ...init, redirect: 'error', signal: signal ? AbortSignal.any([signal, deadline]) : deadline })
    text = await response.text()
  } catch {
    signal?.throwIfAborted()
    throw fail(deadline.aborted ? 'timeout' : 'network')
  }
  if (!response.ok) throw fail(codeOf(response.status))
  let body
  try { body = text ? JSON.parse(text) : {} } catch { body = undefined }
  return { response, body }
}
const fileOf = (value) => value && typeof value === 'object' && FILE_NAME.test(String(value.name ?? '')) && typeof value.uri === 'string' && value.uri.startsWith(`${ORIGIN}/`)
  ? { name: value.name, uri: value.uri, state: typeof value.state === 'string' ? value.state : 'ACTIVE' } : undefined

/**
 * One audio buffer → `{ name, uri, mimeType }`, usable in a generateContent `fileData` part. Waits until Google has
 * finished processing the file. `deps`: { fetch, wait } for tests. A file that was created but never became usable is
 * deleted before the failure is thrown.
 */
export async function uploadGeminiFile(key, buffer, { mimeType = 'audio/wav', signal, timeoutMs = FILE_UPLOAD_TIMEOUT_MS, readyTimeoutMs = FILE_READY_TIMEOUT_MS } = {}, deps = {}) {
  if (!key || !Buffer.isBuffer(buffer) || !buffer.length) throw fail('failed')
  const options = { signal, timeoutMs, fetch: deps.fetch }
  const started = await send(`${ORIGIN}/upload/v1beta/files`, { method: 'POST', body: JSON.stringify({ file: { display_name: 'oral' } }), headers: {
    'x-goog-api-key': key, 'Content-Type': 'application/json', 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start',
    'X-Goog-Upload-Header-Content-Length': String(buffer.length), 'X-Goog-Upload-Header-Content-Type': mimeType } }, options)
  let target
  try { target = new URL(started.response.headers.get('x-goog-upload-url') ?? '') } catch { throw fail('failed') }
  // The recording goes only to Google's own host, whatever the answer says.
  if (target.origin !== ORIGIN) throw fail('failed')
  const uploaded = await send(target.href, { method: 'POST', body: buffer, headers: { 'Content-Length': String(buffer.length), 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' } }, options)
  let file = fileOf(uploaded.body?.file)
  if (!file) throw fail('failed')
  try {
    const wait = deps.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
    for (const until = Date.now() + readyTimeoutMs; file.state === 'PROCESSING';) {
      if (Date.now() >= until) throw fail('timeout')
      await wait(1500)
      file = fileOf((await send(`${ORIGIN}/v1beta/${file.name}`, { method: 'GET', headers: { 'x-goog-api-key': key } }, { ...options, timeoutMs: 30_000 })).body) ?? { ...file, state: 'FAILED' }
    }
    if (file.state !== 'ACTIVE') throw fail('failed')
  } catch (error) {
    await deleteGeminiFile(key, file.name, deps)
    throw error
  }
  return { name: file.name, uri: file.uri, mimeType }
}

/** Removes an uploaded file. Never throws: → true when Google confirmed it; false leaves it to Google's 48 hours. */
export async function deleteGeminiFile(key, name, deps = {}) {
  if (!key || !FILE_NAME.test(String(name ?? ''))) return false
  try { await send(`${ORIGIN}/v1beta/${name}`, { method: 'DELETE', headers: { 'x-goog-api-key': key } }, { timeoutMs: 20_000, fetch: deps.fetch }); return true } catch { return false }
}
