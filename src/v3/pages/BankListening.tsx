import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BankPractice } from '../materials/BankPractice'
import { listBankSets, trackOf, type BankKind, type BankSetSummary } from '../materials/bank'
import { PageHead } from '../ui/PageHead'

const KINDS: BankKind[] = ['textbook', 'edito']

/** 听力题库：一条音轨预先出好的题（理解题加听写）。读题和比对都在本机，录音不发给任何模型。 */
export function BankListeningPage() {
  const [params] = useSearchParams()
  const kind = KINDS.find((entry) => entry === params.get('kind')), material = params.get('material') ?? '', track = params.get('track') ?? ''
  const [sets, setSets] = useState<BankSetSummary[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (!kind || !material) return
    const controller = new AbortController()
    listBankSets(kind, material, controller.signal).then((all) => setSets(all.filter((set) => set.modality === 'listening' && trackOf(set) === track)))
      .catch((reason: unknown) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '题库读取失败。') })
    return () => controller.abort()
  }, [kind, material, track])
  const back = <Link className="btn3" to={kind === 'edito' ? '/listening?tab=edito' : '/listening'}>回听力</Link>
  return <div className="page3">
    <PageHead title="题库题" subtitle={sets?.[0]?.material.label} actions={back} />
    {(!kind || !material) && <p role="alert" className="error3">没有指定音轨。</p>}
    {error && <p role="alert" className="error3">{error}</p>}
    {kind && material && !sets && !error && <p role="status">正在读取题库…</p>}
    {sets?.length === 0 && <p>这条音轨还没有预先出好的题。</p>}
    {sets && sets.length > 0 && <BankPractice sets={sets} />}
  </div>
}
