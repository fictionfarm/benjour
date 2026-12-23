import { useState } from 'react'
import { CONFUSABLES } from '@/v3/learn/confusables'

/* 语法与错题, at the foot of the panel: words one Chinese word covers (savoir / connaître). The level is the one
   chosen for the list on the left; a row opens on when each is used, one at a time. Only to read: nothing is saved. */
export function PracticeConfusables({ level }: { level: string }) {
  const list = CONFUSABLES.filter((item) => item.level === level)
  const [chosen, setChosen] = useState<string | null>()
  // The first is open until one is chosen; another level opens on its own first.
  const open = chosen === null ? undefined : list.find((item) => item.id === chosen)?.id ?? list[0]?.id
  if (list.length === 0) return null
  return <section className="v8-confus" aria-label="容易用混的词">
    <h3>容易用混的词</h3>
    <ul className="v8-scroll">{list.map((item) => <li key={item.id} data-open={item.id === open || undefined}>
      <button type="button" aria-expanded={item.id === open} onClick={() => setChosen(item.id === open ? null : item.id)}>
        <span lang="fr">{item.words.map((word) => word.fr).join(' / ')}</span><small>{item.zh}</small>
      </button>
      {item.id === open && <dl>{item.words.map((word) => <div key={word.fr}>
        <dt lang="fr">{word.fr}</dt><dd>{word.use}<span lang="fr">{word.example}</span></dd>
      </div>)}</dl>}
    </li>)}</ul>
  </section>
}
