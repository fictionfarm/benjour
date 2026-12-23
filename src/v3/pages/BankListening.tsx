import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BankPractice } from '../materials/BankPractice'
import { listBankSets, trackOf, type BankKind, type BankSetSummary } from '../materials/bank'
import { ToolbarLead } from '../shell/toolbarSlots'
import '../listening/listening8.css'

const KINDS: BankKind[] = ['textbook', 'edito']

/** 听力题库：一条音轨预先出好的题（理解题加听写）。读题和比对都在本机，录音不发给任何模型。
    The toolbar's way back (‹ 盲听) is the only way out; beside it the track's own name. */
export function BankListeningPage() {
  const [params] = useSearchParams()
  const kind = KINDS.find((entry) => entry === params.get('kind')), material = params.get('material') ?? '', track = params.get('track') ?? ''
  const [loaded, setLoaded] = useState<{ attempt: number; sets?: BankSetSummary[]; error?: string }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!kind || !material) return
    const controller = new AbortController()
    listBankSets(kind, material, controller.signal).then((all) => setLoaded({ attempt, sets: all.filter((set) => set.modality === 'listening' && trackOf(set) === track) }))
      .catch((reason: unknown) => { if (!controller.signal.aborted) setLoaded({ attempt, error: reason instanceof Error ? reason.message : '题库读取失败。' }) })
    return () => controller.abort()
  }, [kind, material, track, attempt])
  const current = loaded?.attempt === attempt ? loaded : undefined
  const sets = current?.sets, label = sets?.[0]?.material.label
  return <div className="page3 page5-fixed v8-page v8-bank">
    <h1 className="sr-only">题库题</h1>
    {label && <ToolbarLead><span className="v8-toolbar-title" lang="fr">{label}</span></ToolbarLead>}
    {!kind || !material ? <p role="alert" className="v8-bank-state error3">没有指定音轨。</p>
      : current?.error ? <div role="alert" className="v8-bank-state"><p className="error3">{current.error}</p><button type="button" className="btn3" onClick={() => setAttempt((count) => count + 1)}>重试</button></div>
      : !sets ? <p role="status" className="v8-loading">正在读取题库…</p>
      : sets.length === 0 ? <p className="v8-bank-state">这条音轨还没有题。</p>
      : <section className="v8-bank-sheet" aria-label="题库题"><BankPractice sets={sets} /></section>}
  </div>
}
