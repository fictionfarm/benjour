/* How 我的 (进步 and 档案) writes a day and tags a day line. */

/** « 12 月 13 日 », with the year in front only when it is not this one: the one way 我的 writes a day. */
export const monthDay = (day: string) => `${day.slice(0, 4) === String(new Date().getFullYear()) ? '' : `${Number(day.slice(0, 4))} 年 `}${Number(day.slice(5, 7))} 月 ${Number(day.slice(8, 10))} 日`
/** A day line's tag in 我的: the four skills are named as 档案's own tabs name them. */
const SKILL_TAGS: Partial<Record<string, string>> = { 盲听: '听', 口语: '说', 阅读: '读', 写作: '写' }
export const dayTag = (kind: string) => SKILL_TAGS[kind] ?? kind
