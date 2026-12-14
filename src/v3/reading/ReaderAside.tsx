import type { ReactNode, RefObject } from 'react'
import { READER_SIZES } from './readerAsideState'

/* The readers' side panel (2026-12-14), first drawn for 电影手册's article page (pages/Reader.tsx) and
   shared since by the literature reader, the imported magazine's article and the imported textbook's
   pages: tabs at the top, one panel shown at a time, and at the foot the settings of the text itself.
   Styles: pages/cahiers8.css (the page's root carries `.cahiers8`). */

export function ReaderSize({ size, onChange }: { size: number; onChange: (size: number) => void }) {
  return <div className="reader-size" role="group" aria-label="字号">
    {READER_SIZES.map((value, index) => (
      <button key={value} type="button" aria-label={`字号 ${value}`} aria-pressed={size === value} onClick={() => onChange(value)} style={{ fontSize: `${11 + index * 2}px` }}>A</button>
    ))}
  </div>
}

export interface AsideTab<T extends string> { id: T; label: string; count?: number; disabled?: boolean }

/** The panel's frame. With one tab the tab row is left out: the panel's own heading names it. */
export function ReaderAside<T extends string>({ label, tabs, shown, onChoose, tabRef, children, foot }: {
  label: string; tabs: readonly AsideTab<T>[]; shown: T; onChoose: (id: T) => void
  tabRef?: (id: T, element: HTMLButtonElement | null) => void; children: ReactNode; foot?: ReactNode
}) {
  return <aside className="cahiers8-aside" aria-label={label}>
    {tabs.length > 1 && <div className="cahiers8-tabs" role="group" aria-label="辅助栏内容">
      {tabs.map((tab) => <button key={tab.id} type="button" aria-pressed={shown === tab.id} disabled={tab.disabled}
        ref={(element) => tabRef?.(tab.id, element)} onClick={() => onChoose(tab.id)}>
        {tab.label}{tab.count ? <span className="cahiers8-count" aria-label={`${tab.count} 个`}>{tab.count}</span> : null}
      </button>)}
    </div>}
    {tabs.length === 1 && <h3 className="cahiers8-solo">{tabs[0].label}</h3>}
    {children}
    {foot && <footer className="cahiers8-foot">{foot}</footer>}
  </aside>
}

/** 查过的词: ReadingChrome writes the words looked up in this text here (data-rd-notes), in paragraph order. */
export function ReaderNotes({ host, count, hidden }: { host: RefObject<HTMLDivElement | null>; count: number; hidden: boolean }) {
  return <div className="cahiers8-panel cahiers8-notes" hidden={hidden}>
    <div ref={host} className="rd-margin" data-rd-notes="" role="region" aria-label="这一页查过的词" />
    {count === 0 && <p className="note3">还没有查过的词</p>}
  </div>
}
