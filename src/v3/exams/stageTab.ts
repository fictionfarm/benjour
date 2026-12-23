import { useState } from 'react'

export type StageTab = 'own' | 'candidate' | 'rubric'

/** Which side of the left column is open, and at which page of the paper. `own` is the page's own text
    (the conversation, the transcript, the essay); without one the paper opens. */
export function useStageTab(initial: StageTab = 'own') {
  const [at, setAt] = useState<{ tab: StageTab; page: number }>({ tab: initial, page: 0 })
  return { tab: at.tab, page: at.page, show: (tab: StageTab, page = 0) => setAt({ tab, page }) }
}
