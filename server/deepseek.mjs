import { recordDeepSeekFailure, recordDeepSeekSuccess } from './deepseekHealth.mjs'
import { createProfileKeychain, realKeychainBlocked, runSecurity, SECURITY_TIMEOUT_MS } from './profileKeychain.mjs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as abortableDelay } from 'node:timers/promises'

const execFileAsync = promisify(execFile)
const KEYCHAIN_SERVICE = 'Parcours DeepSeek API'
const DEEPSEEK_BASE_URL = 'https://api.deepseek.com'
const DEEPSEEK_RETRY_DELAYS_MS = [750, 2_000]
const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504])

function retryDelay(response, retryIndex) {
  const retryAfter = response.headers.get('retry-after')
  if (retryAfter) {
    const seconds = Number(retryAfter)
    const milliseconds = Number.isFinite(seconds)
      ? seconds * 1_000
      : Date.parse(retryAfter) - Date.now()
    if (Number.isFinite(milliseconds)) return Math.min(5_000, Math.max(0, milliseconds))
  }
  return DEEPSEEK_RETRY_DELAYS_MS[retryIndex] ?? DEEPSEEK_RETRY_DELAYS_MS.at(-1)
}

function retrySuffix(attempt) {
  return attempt > 0 ? `，已重试 ${attempt} 次` : ''
}

function cleanKey(value) {
  const key = typeof value === 'string' ? value.trim() : ''
  if (!key || key.length < 20) throw new Error('API Key 格式不完整。')
  return key
}

/**
 * One Keychain item per profile (profileKeychain.mjs): this profile's item first, then the one saved before
 * (account « local-user », shared by every profile; also looked up in the default search list, as before).
 * Saving and removing touch only this profile's item (设置 › AI 服务 and the guide paste it: deepseekKey.mjs).
 */
const deepSeekKeychain = createProfileKeychain({
  service: KEYCHAIN_SERVICE, pattern: /^[A-Za-z0-9_.-]{20,512}$/u, fallbackDefaultSearch: true,
  // Lookups go through execFile as before (tests replace it); saving reads the key from stdin. Under the
  // test runner nothing is ever saved to or deleted from a real Keychain.
  run: async (args, input) => {
    if (process.env.VITEST && (args[0] !== 'find-generic-password' || realKeychainBlocked(execFileAsync))) return { code: 1, stdout: '' }
    if (args[0] === '-i') return runSecurity(args, input)
    try { return { code: 0, stdout: (await execFileAsync('/usr/bin/security', args, { timeout: SECURITY_TIMEOUT_MS })).stdout } } catch { return { code: 1, stdout: '' } }
  },
})

/** `{ profile, shared }` for this profile's own item and the shared one; never the key. */
export const deepSeekKeyPresence = () => deepSeekKeychain.presence()
export const deepSeekProfileLabel = deepSeekKeychain.label
/** The key pasted for this profile in 设置 (never the shared one); it comes before every other source. */
export async function getProfileDeepSeekCredential() {
  const key = await deepSeekKeychain.readOwn()
  return key ? { key, source: 'profile-keychain' } : null
}
async function readKeychainKey() {
  return (await deepSeekKeychain.read())?.key ?? null
}

export async function getDeepSeekCredential() {
  const environmentKey = process.env.DEEPSEEK_API_KEY?.trim()
  if (environmentKey) return { key: environmentKey, source: 'environment' }
  const keychainKey = await readKeychainKey()
  return keychainKey ? { key: keychainKey, source: 'keychain' } : null
}

export async function saveDeepSeekKey(rawKey) {
  const key = cleanKey(rawKey)
  if (process.platform !== 'darwin') {
    throw new Error('当前系统不支持 macOS 钥匙串；请改用 DEEPSEEK_API_KEY 环境变量。')
  }
  await deepSeekKeychain.save(key)
  return { source: 'keychain', profile: deepSeekKeychain.label }
}

/** This profile's item only; a shared key saved before stays. */
export async function deleteDeepSeekKey() {
  if (process.platform !== 'darwin') return
  await deepSeekKeychain.remove()
}

/** One DeepSeek call may take this long, from sending to the end of the reply body, unless the caller gives its own budget. */
export const DEEPSEEK_DEFAULT_TIMEOUT_MS = 90_000

/** Waiting ran out (before the headers or while the reply body was still coming): never reported as invalid JSON. */
export function deepSeekTimeoutError(timeoutMs) {
  const seconds = Math.round(timeoutMs / 1000)
  const waited = seconds >= 120 && seconds % 60 === 0 ? `${seconds / 60} 分钟` : `${seconds} 秒`
  return Object.assign(new Error(`DeepSeek 等了 ${waited}还没返回完，本次已停止。可以重试，或换一份更短的内容。`), { code: 'DEEPSEEK_TIMEOUT', statusCode: 504, timeoutMs })
}

/**
 * `init.timeoutMs` (default 90 s) bounds the whole call, reading the reply body included: DeepSeek answers the
 * headers first and keeps the connection open while it thinks. Read the body with readDeepSeekJson so that a
 * timeout there is reported as a timeout. `init.signal` (the learner's cancel) still stops it at any time.
 */
export async function deepSeekFetch(path, credential, init = {}) {
  try {
    return await sendDeepSeek(path, credential, init)
  } catch (error) {
    // The learner's cancel says nothing about the connection.
    if (!init.signal?.aborted) recordDeepSeekFailure(error)
    throw error
  }
}

async function sendDeepSeek(path, credential, init) {
  // `retries: false` sends once: a failure is shown as it is (AI 对话 never sends a message again on its own).
  const { timeoutMs = DEEPSEEK_DEFAULT_TIMEOUT_MS, retries = true, ...request } = init
  const lastAttempt = retries ? DEEPSEEK_RETRY_DELAYS_MS.length : 0
  request.signal?.throwIfAborted()
  for (let attempt = 0; attempt <= lastAttempt; attempt += 1) {
    let response
    const timeout = AbortSignal.timeout(timeoutMs)
    try {
      response = await fetch(`${DEEPSEEK_BASE_URL}${path}`, {
        ...request,
        headers: {
          Authorization: `Bearer ${credential.key}`,
          'Content-Type': 'application/json',
          ...request.headers,
        },
        signal: request.signal ? AbortSignal.any([request.signal, timeout]) : timeout,
      })
    } catch (error) {
      request.signal?.throwIfAborted()
      if (timeout.aborted) throw deepSeekTimeoutError(timeoutMs)
      const retryable = error instanceof TypeError
      if (!retryable || attempt === lastAttempt) {
        const detail = error instanceof Error ? error.message : '未知网络错误'
        throw Object.assign(new Error(`DeepSeek 网络请求失败（${detail}${retrySuffix(attempt)}）。`), { code: 'DEEPSEEK_NETWORK' })
      }
      await abortableDelay(DEEPSEEK_RETRY_DELAYS_MS[attempt], undefined, { signal: request.signal })
      continue
    }
    if (response.ok) {
      Object.defineProperty(response, 'deepSeekTimeout', { value: { signal: timeout, timeoutMs } })
      return response
    }

    const body = await response.text()
    const detail = body.slice(0, 320).replaceAll(credential.key, '[REDACTED]')
    const retryable = RETRYABLE_HTTP_STATUSES.has(response.status)
    if (!retryable || attempt === lastAttempt) {
      throw Object.assign(new Error(`DeepSeek 请求失败（${response.status}${retrySuffix(attempt)}）：${detail || response.statusText}`), { statusCode: response.status })
    }
    await abortableDelay(retryDelay(response, attempt), undefined, { signal: request.signal })
  }
  throw new Error('DeepSeek 请求重试未能完成。')
}

/**
 * The reply body as JSON. Errors carry `code`: DEEPSEEK_TIMEOUT (the call's time budget ran out while the body was
 * still coming), DEEPSEEK_NETWORK (the connection broke mid-body) or DEEPSEEK_INVALID_JSON (the whole body arrived
 * and is not JSON). A cancel by `signal` is rethrown as the abort it is.
 */
export async function readDeepSeekJson(response, signal) {
  let value
  try {
    value = await response.json()
  } catch (error) {
    signal?.throwIfAborted()
    const budget = response?.deepSeekTimeout
    const failure = budget?.signal.aborted ? deepSeekTimeoutError(budget.timeoutMs)
      : error instanceof SyntaxError ? Object.assign(new Error('DeepSeek 返回的内容不是有效 JSON。'), { code: 'DEEPSEEK_INVALID_JSON' })
        : Object.assign(new Error('DeepSeek 的回复没有收完，连接中断了。'), { code: 'DEEPSEEK_NETWORK' })
    recordDeepSeekFailure(failure)
    throw failure
  }
  recordDeepSeekSuccess()
  return value
}

export async function listDeepSeekModels(credential, signal) {
  const response = await deepSeekFetch('/models', credential, { method: 'GET', signal, headers: { 'Content-Type': undefined } })
  const payload = await readDeepSeekJson(response, signal)
  return Array.isArray(payload?.data)
    ? payload.data.map((item) => item?.id).filter((id) => typeof id === 'string')
    : []
}
