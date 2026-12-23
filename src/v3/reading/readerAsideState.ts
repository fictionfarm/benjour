import { useEffect, useState, type RefObject } from 'react'

/* What the readers' side panel (ReaderAside.tsx) keeps or watches: the type size, the count of looked-up
   words, and whether the text's heading has scrolled away. */

export const READER_SIZES = [15, 17, 19, 21]
const DEFAULT_SIZE = 17
const SIZE_KEY = 'parcours.reader.size'

/** A size from the earlier scale (18–24) is not one of these: the reader starts again at the default. */
function readSize(): number {
  try {
    const stored = Number(localStorage.getItem(SIZE_KEY))
    return READER_SIZES.includes(stored) ? stored : DEFAULT_SIZE
  } catch { return DEFAULT_SIZE }
}

/** The type size of running text, kept across the readers. */
export function useReaderSize() {
  const [size, setSize] = useState(readSize)
  useEffect(() => {
    try { localStorage.setItem(SIZE_KEY, String(size)) } catch { /* a reading convenience only */ }
  }, [size])
  return [size, setSize] as const
}

/** How many words the reading chrome has written into the panel's 查过的词 host, for the tab's count. */
export function useNoteCount(host: RefObject<HTMLElement | null>, active: boolean) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    const node = host.current
    if (!node || !active) return
    const read = () => setCount(node.querySelectorAll('li').length)
    read()
    const observer = new MutationObserver(read)
    observer.observe(node, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [host, active])
  return count
}

/** True once the text's own heading has scrolled out of the reading column: the toolbar names the text then. */
export function useHeadingAway(heading: RefObject<HTMLElement | null>, active: boolean) {
  const [away, setAway] = useState(false)
  useEffect(() => {
    const title = heading.current, root = title?.closest('.reader-main')
    if (!title || !root || !active || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setAway(!entry.isIntersecting), { root })
    observer.observe(title)
    return () => { observer.disconnect(); setAway(false) }
  }, [heading, active])
  return away
}
