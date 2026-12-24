import { useEffect, useState } from 'react'
import { speechStatus, type SpeechStatus } from '../api'
import { Row } from '../pages/settingsRows'
import { SpeakButton } from './SpeakButton'
/** 设置 › 语音与朗读: the local voice as a settings row: its name and state on one line, 试听 and re-check on the right.
    `quiet` (read-aloud is set to Google): the row is left out while the local voice is ready (it still reads what is read
    without a click). */
export function SpeechSettings({ quiet }: { quiet?: boolean } = {}) {
  const [status, setStatus] = useState<SpeechStatus>(), [error, setError] = useState(''), [retry, setRetry] = useState(0)
  useEffect(() => {
    let alive = true
    void speechStatus().then((value) => { if (alive) { setStatus(value); setError('') } }).catch((reason: unknown) => { if (alive) setError(reason instanceof Error ? reason.message : '无法检查朗读模型。') })
    return () => { alive = false }
  }, [retry])
  if (quiet && !error && status?.available) return null
  const state = status ? status.message || (status.available ? '已准备好' : '暂不可用') : '正在检查…'
  return <Row name="本机朗读模型" note={`${status?.voice.name ?? '本机语音模型'} · ${state}`} error={error || undefined}>
    <span className="rd-settings-actions">
      {status?.available && <SpeakButton text="Bonjour, bienvenue dans Benjour." label="试听" />}
      <button type="button" className="btn3 quiet" aria-label="重新检查朗读模型" onClick={() => setRetry((n) => n + 1)}>重新检查</button>
    </span>
  </Row>
}
