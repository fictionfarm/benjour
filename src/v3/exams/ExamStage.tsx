import type { ReactNode } from 'react'
import { FilterTabs } from '../ui/FilterTabs'
import type { StageTab } from './stageTab'
import '../live/live9.css'

/**
 * The left column of an exam's writing or speaking page, in the same two columns as 口语答辩 (../live/LiveStage):
 * what was drawn stays fixed on top (`subject`); under it one switch between the page's own text and the paper
 * (考生册 / 评分表). The right column is the caller's: the clock while speaking, the marks afterwards.
 */
export function ExamLeft({ id, subject, own, tab, onTab, paper, label = '题目与材料' }: {
  /** Prefix of the tabs' ids; one stage a page. */
  id: string
  subject?: ReactNode
  own?: { label: string; node: ReactNode }
  tab: StageTab
  onTab: (tab: StageTab) => void
  /** The paper's pages for 考生册 or 评分表; without it there is no switch (the result shown alone). */
  paper?: (tab: 'candidate' | 'rubric') => ReactNode
  label?: string
}) {
  const shown: StageTab = tab === 'own' && !own ? 'candidate' : tab !== 'own' && !paper ? 'own' : tab
  const panel = `${id}-panel`
  return <section className="live9-left exam9-left" aria-label={label}>
    {subject && <header className="live9-subject">{subject}</header>}
    {paper && <div className="exam9-tabs"><FilterTabs label="查看材料" value={shown} onChange={(value) => onTab(value as StageTab)} items={[
      ...(own ? [{ value: 'own', label: own.label, id: `${id}-own`, panelId: panel }] : []),
      { value: 'candidate', label: '考生册', id: `${id}-candidate`, panelId: panel },
      { value: 'rubric', label: '评分表', id: `${id}-rubric`, panelId: panel },
    ]} /></div>}
    <div className="exam9-body" id={panel} {...(paper ? { role: 'tabpanel', 'aria-labelledby': `${id}-${shown}` } : {})} data-tab={shown}>
      {shown === 'own' ? own?.node : paper?.(shown)}
    </div>
  </section>
}

/** The right column: one panel that scrolls, the page's actions fixed under it. */
export function ExamRight({ label, children, actions }: { label: string; children: ReactNode; actions?: ReactNode }) {
  return <section className="live9-right exam9-right" aria-label={label}>
    <div className="live9-panel">{children}</div>
    {actions && <div className="live9-actions">{actions}</div>}
  </section>
}
