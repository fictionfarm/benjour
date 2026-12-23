import type { ReactNode } from 'react'

/** 设置's plain headings and rows: a name (and a one-line note) on the left, its control on the right. */
export function Group({ name, children }: { name: string; children: ReactNode }) {
  return <section className="rd-settings-group" aria-label={name}><h2>{name}</h2><div className="rd-settings-rows">{children}</div></section>
}
/** `error` takes the note's place, read out when it appears. `warn` is a standing caution about the row: it stays under either.
    `stacked`: the control is too wide to sit beside the name, so it takes its own line under it. */
export function Row({ name, note, error, warn, stacked, children }: { name: string; note?: string; error?: string; warn?: string; stacked?: boolean; children?: ReactNode }) {
  return <div className={`rd-settings-row${stacked ? ' is-stacked' : ''}`}><div><span>{name}</span>{error ? <small className="error3" role="alert">{error}</small> : note && <small>{note}</small>}
    {warn && <small className="rd-settings-warn" role="status">{warn}</small>}</div>{children}</div>
}
/** One entry of 发送给谁: the feature and who receives what on one line; opening it gives the detail.
    `local`: nothing leaves this Mac as things are set, so the line is drawn quiet. */
export function Send({ name, to, local, children }: { name: string; to: string; local?: boolean; children: ReactNode }) {
  return <details className="rd-sends-item"><summary><span>{name}</span><span className="rd-sends-to" data-local={local || undefined}>{to}</span></summary><div className="rd-sends-detail">{children}</div></details>
}
