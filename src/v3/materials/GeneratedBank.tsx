import { useEffect, useRef, useState } from 'react'
import { CodexRetired } from '../ai/CodexRetired'
import { generationServiceName, useGenerationService } from '../learn/generationService'
import { BankPractice } from './BankPractice'
import { listBankSets, type BankSetSummary } from './bank'
import { requestMaterialResult } from './questionsStream'
import type { MaterialStage } from './types'

const stages: Record<MaterialStage, string> = { preparing: '准备原文', drafting: '出题', checking: '核对', filtering: '盲猜过滤', saving: '保存题组' }
interface Generated { status: 'ready' | 'insufficient' | 'empty'; kind: 'rfi'; material: string; set?: string; message?: string }

/**
 * 每日更新的 RFI：按题库的题型和配比临时出一组题（选择、判断并抄原句、开放题）。
 * 出题是 AI 功能，点了才把这一期的文稿发给设置里选的服务；出好后的读题、作答和批改与题库相同。
 */
export function GeneratedBank({ pageUrl }: { pageUrl: string }) {
  const service = useGenerationService(), retired = service === 'codex'
  const [sets, setSets] = useState<BankSetSummary[]>()
  const [looking, setLooking] = useState(true)
  const [stage, setStage] = useState<MaterialStage>()
  const [error, setError] = useState('')
  const [round, setRound] = useState(0)
  const running = useRef<AbortController | undefined>(undefined)
  const show = async (result: Generated, signal: AbortSignal) => {
    if (result.status === 'insufficient') { setError(result.message ?? '这次没出成，可以重试。'); return }
    if (result.status !== 'ready' || !result.set) return
    const found = (await listBankSets('rfi', result.material, signal)).filter((set) => set.id === result.set)
    if (!signal.aborted && found.length) { setSets(found); setRound((count) => count + 1) }
  }
  useEffect(() => {
    const controller = new AbortController()
    void requestMaterialResult<Generated>('/api/question-bank/generate', { kind: 'rfi', pageUrl }, true, controller.signal).then((result) => show(result, controller.signal))
      .catch(() => undefined).finally(() => { if (!controller.signal.aborted) setLooking(false) })
    return () => { controller.abort(); running.current?.abort() }
  }, [pageUrl])
  const generate = async (refresh: boolean) => {
    if (running.current || retired) return
    const controller = new AbortController()
    running.current = controller
    setError(''); setStage('preparing')
    try {
      await show(await requestMaterialResult<Generated>('/api/question-bank/generate', { kind: 'rfi', pageUrl, ...(refresh ? { refresh: true } : {}) }, false, controller.signal,
        (progress) => setStage(progress.stage)), controller.signal)
    } catch (reason) { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '出题失败，请重试。') }
    finally { if (running.current === controller) { running.current = undefined; setStage(undefined) } }
  }
  if (looking) return <p role="status">正在查看有没有出好的题…</p>
  return <div>
    {!sets && !stage && <>
      <p>按 DELF/DALF 的题型出一组题：选择、判断并抄原句、开放题。</p>
      {retired ? <CodexRetired then="可以出题" /> : <p className="note3">点「出题」后，这一期的文稿会发给 {generationServiceName(service)} 出题和核对。</p>}
      <button type="button" className="btn3 primary" disabled={retired} onClick={() => void generate(false)}>出题</button>
    </>}
    {stage && <p role="status">正在{stages[stage]}… <button type="button" className="btn3 small" onClick={() => running.current?.abort()}>取消</button></p>}
    {error && <p role="alert" className="error3">{error}</p>}
    {sets && <>
      <BankPractice key={round} sets={sets} />
      {!stage && <p><button type="button" className="btn3 quiet" disabled={retired} onClick={() => void generate(true)}>换一组题</button></p>}
    </>}
  </div>
}
