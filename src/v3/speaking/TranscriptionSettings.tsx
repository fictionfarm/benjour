import { useEffect, useState } from 'react'
import { speakingApi, type TranscriptionStatus } from '../api'
import { Row } from '../pages/settingsRows'

/** 设置 › 语音与朗读: the local transcription model as a settings row: its name and state on one line, download or re-check on the right.
    `quiet` (transcription is set to Google): the row is left out once the model is installed. */
export function TranscriptionSettings({ quiet }: { quiet?: boolean } = {}) {
  const [status, setStatus] = useState<TranscriptionStatus>()
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)
  const [generation, setGeneration] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let timer: number | undefined
    const refresh = async () => {
      try {
        const value = await speakingApi.status(controller.signal)
        if (!controller.signal.aborted) {
          setStatus(value); setError(undefined)
          if (value.download && ['downloading', 'verifying'].includes(value.download.state)) timer = window.setTimeout(() => void refresh(), 1000)
        }
      } catch (reason) { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '转写状态读取失败。') }
    }
    void refresh()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [generation])
  const action = async (id?: string) => {
    setPending(true); setError(undefined)
    try { if (id) await speakingApi.download(id); else await speakingApi.cancelDownload(); setGeneration((value) => value + 1) }
    catch (reason) { setError(reason instanceof Error ? reason.message : '模型下载失败。') }
    finally { setPending(false) }
  }
  const downloading = Boolean(status?.download && ['downloading', 'verifying'].includes(status.download.state))
  const recheck = <button type="button" className="btn3 quiet" aria-label="重新检查转写模型" disabled={pending} onClick={() => setGeneration((value) => value + 1)}>重新检查</button>
  const failed = error ?? (status && !status.engine.available ? status.engine.message ?? '本机转写引擎不可用，请检查应用安装。' : undefined)
    ?? (status?.download?.state === 'failed' ? status.download.error ?? '模型下载失败，请重试。' : undefined)
  // With Google chosen the model is still what transcribes the textbooks' own audio, so the row stays until it is installed.
  if (quiet && !failed && status && status.models.length > 0 && status.models.every((model) => model.installed)) return null
  if (!status || status.models.length === 0) return <Row name="本机转写模型" note={status ? '没有可用的模型' : '正在检查…'} error={failed}>{(failed || status) && recheck}</Row>
  return <>{status.models.map((model) => {
    const mine = downloading && status.download?.modelId === model.id
    const progress = mine ? status.download?.state === 'verifying' ? '正在核验…' : `已下载 ${Math.round((status.download?.receivedBytes ?? 0) / 1_000_000)} MB` : undefined
    return <Row key={model.id} name="本机转写模型" error={failed}
      note={progress ? `${model.label} · ${progress}` : `${model.label} · ${model.installed ? '已安装' : `约 ${Math.round(model.expectedBytes / 1_000_000)} MB`}`}>
      <span className="rd-settings-actions">
        {mine ? <button type="button" className="btn3 quiet" disabled={pending} onClick={() => void action()}>取消下载</button>
          : !model.installed ? <button type="button" className="btn3" data-motion-busy={pending} disabled={pending || downloading} onClick={() => void action(model.id)}>下载模型</button> : null}
        {!mine && recheck}
      </span>
    </Row>
  })}</>
}
