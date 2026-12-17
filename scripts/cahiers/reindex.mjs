// 按每期原刊的目录页重新切分《电影手册》，结果写到指定的输出目录（不写内容库，也不写 App 档案）。
//
// 用法：node scripts/cahiers/reindex.mjs --out <仓库外的输出目录> <原刊 PDF 或放 PDF 的文件夹>…
//      [--previous <旧的 articles.json>]…   与旧索引对比（编号是否保留、篇数变化）
//      [--reading <目录>]                   每期的看图记录 <刊号>.json：有记录的期以它为准，目录只用来保留编号
//
// 输出：
//   articles.json          新索引（schemaVersion 2，和 App 读的格式相同，多了 kind、sommaire、check 等字段）
//   check/<刊号>.md         每期核对表：目录条目数、切出的篇数、对不上的条目、覆盖不到的页
//   check/summary.md       各期汇总
// 核对表只写标题、页码和统计，不写正文。
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { extractIssue, issueSortKey } from '../../server/cahiersIndex.mjs'
import { keepNumbers } from '../../server/cahiers-reading.mjs'

const args = process.argv.slice(2)
const values = (flag) => args.flatMap((value, index) => (value === flag ? [args[index + 1]] : []))
const out = values('--out')[0]
const inputs = args.filter((value, index) => !value.startsWith('--') && !args[index - 1]?.startsWith('--'))
if (!out || !inputs.length) {
  console.error('用法：node scripts/cahiers/reindex.mjs --out <输出目录> <PDF 或文件夹>… [--previous <旧 articles.json>]…')
  process.exit(2)
}

const readings = new Map()
for (const folder of values('--reading')) {
  for (const name of await readdir(folder)) if (/^\d{3}\.json$/u.test(name)) readings.set(name.slice(0, 3), JSON.parse(await readFile(join(folder, name), 'utf8')))
}

const files = []
for (const input of inputs) {
  if ((await stat(input)).isDirectory()) {
    for (const name of await readdir(input)) if (name.toLowerCase().endsWith('.pdf')) files.push(join(input, name))
  } else files.push(input)
}
files.sort((left, right) => issueSortKey(basename(right)) - issueSortKey(basename(left)))

const previous = new Map()
for (const path of values('--previous')) {
  for (const issue of JSON.parse(await readFile(path, 'utf8')).issues ?? []) if (!previous.has(issue.id)) previous.set(issue.id, issue)
}

const cell = (value) => String(value ?? '').replace(/\|/gu, '/').replace(/\s+/gu, ' ').trim()
const KIND = { article: '文章', rubrique: '多篇短文的栏目', list: '榜单/片单', visual: '图片为主' }
const PART = { standfirst: '导语', quote: '引句', heading: '小标题', question: '提问', signature: '署名', note: '小字备注' }
const SOURCE = { sommaire: '目录', page: '页面署名行', signature: '文末署名', entretien: '访谈落款' }

function quality(issue) {
  const articles = issue.articles
  const texts = (article) => article.spreads.map((spread) => spread.text).join(' ')
  return {
    articles: articles.length,
    prose: articles.filter((article) => (article.kind ?? 'article') === 'article').length,
    withAuthor: articles.filter((article) => article.author).length,
    withSection: articles.filter((article) => article.section).length,
    creditLine: articles.filter((article) => /©|\bCOURTESY\b|\bCOLL\. /u.test(texts(article))).length,
    runningHead: articles.filter((article) => /^\s*(?:\d{1,3}\s+\p{Lu}{4,}|\p{Lu}{4,}[\p{Lu} ]*\s\d{1,3}\s|CAHIERS DU CINÉMA)/u.test(article.spreads.find((spread) => spread.text)?.text ?? '')).length,
    short: articles.filter((article) => (article.kind ?? 'article') === 'article' && article.wordCount < 80).length,
    capsTitle: articles.filter((article) => /©/u.test(article.title) || (article.title.length > 12 && !/\p{Ll}/u.test(article.title))).length,
  }
}

function checkTable(issue, old) {
  const lines = [`# ${issue.title}（n° ${issue.number || '?'}）核对表`, '', `原刊：${issue.fileName}，${issue.pageCount} 页。`, '']
  if (issue.segmentation !== 'sommaire') {
    lines.push('**这一期没有按目录切分**：' + (issue.textSource === 'ocr' ? 'PDF 是扫描版，没有文字层，读不出目录页各行的位置和字体；仍是旧办法（两条目录页码之间的整页文字）。' : '目录页读不出足够的条目；仍是旧办法。'), '')
    lines.push(`旧办法切出 ${issue.articles.length} 篇。这一期的文章边界、标题、作者都不可信，需要人工对目录。`, '')
    return lines.join('\n')
  }
  const { check } = issue
  const now = quality(issue)
  lines.push('## 总数', '', '| 项目 | 数量 |', '| --- | --- |',
    `| 目录页（PDF 第几页） | ${check.tocPage} |`,
    `| 目录条目（含只有栏目名的条目） | ${check.tocEntries} |`,
    `| 在页面上找到标题的条目 | ${check.located} |`,
    `| 按该页唯一的栏目标签起头的条目 | ${check.byTag.length} |`,
    `| 本身没有标题、按目录页码从页首起的栏目 | ${check.pageTop.length} |`,
    `| 对不上的条目（标题没找到） | ${check.notLocated.length} |`,
    `| 目录没列、按页眉切出的（社论、来信） | ${check.frontMatter.length} |`,
    `| 切出的篇数 | ${issue.articles.length} |`,
    `| 其中：文章 / 栏目 / 榜单 / 图片为主 | ${['article', 'rubrique', 'list', 'visual'].map((kind) => issue.articles.filter((article) => article.kind === kind).length).join(' / ')} |`,
    `| 有作者的篇数 | ${now.withAuthor} |`,
    `| 没有任何一篇覆盖的页 | ${check.uncovered.length} |`,
    `| 开头和结尾都干净的文章（只查 150 词以上的文章，不查栏目和榜单） | ${check.cleanEdges} |`,
    `| 开头或结尾不干净的文章 | ${check.roughEdges.length} |`,
    `| 有文字印在图片上、没算进正文的页 | ${check.pictureText.length} |`, '')
  lines.push('「干净」是程序查的：第一段从句首（或首字下沉）开始，最后一段停在句末或结束符 ■，结束符后面没有别的正文。它查不出读起来通不通，抽查时仍要对照原刊页面。', '')
  if (check.pageOffset) lines.push(`印刷页码和 PDF 页码差 ${check.pageOffset}（PDF 页码 = 印刷页码 + ${check.pageOffset}）；下面都写印刷页码。`, '')
  const section = (title, rows, header, map, empty = '无。') => {
    lines.push(`## ${title}`, '')
    if (!rows.length) { lines.push(empty, ''); return }
    lines.push(`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`, ...rows.map((row) => `| ${map(row).map(cell).join(' | ')} |`), '')
  }
  if (issue.readOnPages) {
    lines.push('## 看图记录', '', `这一期每一页都看过原刊图像，每篇的页、标题、作者、类型、首尾词以看图记录为准；目录只用来保留旧编号。${issue.textSource === 'ocr' ? 'PDF 是扫描版，正文由本机文字识别得到，会有个别错字。' : ''}`, '')
    section('首尾和看图记录对不上，或有较多文字没算进正文', check.againstReading ?? [], ['标题', '起点页', '开头', '结尾', '正文之外的词数'], (row) => [row.title, row.page, row.opening ? '对上' : '没对上', row.closing ? '对上' : '没对上', row.apart])
    section('页面上有、目录没列的', check.unlisted ?? [], ['标题', '起点页'], (row) => [row.title, row.page])
    section('正文比记录多延伸一页的', check.extended ?? [], ['标题', '补上的页'], (row) => [row.title, row.page])
  }
  section('对不上的条目：页面上没找到标题', check.notLocated, ['目录标题', '目录页码', '处理'], (row) => [row.title, row.tocPage ?? '（无）', row.reason])
  section('按栏目标签起头的条目（页面标题和目录写法不同，该页只有一个栏目标签）', check.byTag, ['目录标题', '目录页码', '页面上的标签'], (row) => [row.title, row.tocPage, row.tag])
  section('没有自己标题的栏目（按目录页码从页首起）', check.pageTop, ['栏目', '目录页码'], (row) => [row.title, row.tocPage])
  section('对不上的条目：标题所在页和目录页码不同', check.pageDiffers, ['目录标题', '目录页码', '标题实际所在页'], (row) => [row.title, row.tocPage, row.foundPage])
  section('对不上的条目：目录有、切不出正文', check.withoutText, ['目录标题', '目录页码', '起点页'], (row) => [row.title, row.tocPage ?? '（无）', row.page])
  section('目录作者和页面署名不一致', check.authorDiffers, ['标题', '目录', '页面'], (row) => [row.title, row.toc, row.page])
  section('开头或结尾不干净的文章', check.roughEdges, ['标题', '起点页', '开头', '结尾'], (row) => [row.title, row.page, row.start || '干净', row.end || '干净'])
  section('没找到结束符 ■ 的文章（结尾可能不完整，或下一篇的开头混进来）', check.withoutEndMark, ['标题', '起点页'], (row) => [row.title, row.page])
  section('覆盖不到的页', check.uncovered, ['页', '页上未归属的词数', '情况'], (row) => [row.page, row.words, row.reason])
  section('有文字印在图片上的页（海报、广告、剧照上的字，没算进任何一篇的正文）', check.pictureText, ['页', '词数'], (row) => [row.page, row.words])
  const blocksOf = (article) => article.spreads.flatMap((spread) => spread.blocks ?? [])
  const apart = (article) => Object.entries(PART).map(([type, label]) => [label, blocksOf(article).filter((block) => block.type === type).length]).filter(([, count]) => count).map(([label, count]) => `${label} ${count}`).join('，')
  section('切出的各篇', issue.articles, ['页', '目录页码', '类型', '栏目', '标题', '作者', '作者来源', '词数', '开头/结尾', '正文之外另存的文字块'],
    (article) => [article.pages.length > 1 ? `${article.pages[0] - check.pageOffset}–${article.pages.at(-1) - check.pageOffset}` : article.pages[0] - check.pageOffset, article.tocPage ?? '—', KIND[article.kind] ?? article.kind, article.section, article.title, article.author, SOURCE[article.authorSource] ?? '', article.wordCount,
      article.edges ? [article.edges.start, article.edges.end].filter(Boolean).join('；') || '干净' : '—', apart(article)])
  if (old) {
    const before = quality(old)
    const kept = issue.articles.filter((article) => old.articles.some((candidate) => candidate.id === article.id)).length
    lines.push('## 和旧索引对比', '', '| 项目 | 旧 | 新 |', '| --- | --- | --- |',
      `| 篇数 | ${before.articles} | ${now.articles} |`,
      `| 有作者 | ${before.withAuthor} | ${now.withAuthor} |`,
      `| 有栏目 | ${before.withSection} | ${now.withSection} |`,
      `| 正文里有图片版权行（©、COURTESY） | ${before.creditLine} | ${now.creditLine} |`,
      `| 正文以页码或页眉开头 | ${before.runningHead} | ${now.runningHead} |`,
      `| 当作文章但不足 80 词 | ${before.short} | ${now.short} |`,
      `| 标题是版权行或全大写 | ${before.capsTitle} | ${now.capsTitle} |`, '',
      `编号沿用旧索引的有 ${kept} 篇；旧索引里另外 ${old.articles.length - kept} 个编号在新索引里没有了（边界或标题变了）。`, '')
  }
  return lines.join('\n')
}

await mkdir(join(out, 'check'), { recursive: true })
const issues = []
const summary = ['# 《电影手册》按目录重新切分：各期汇总', '', '| 期 | 刊号 | 切分办法 | 目录条目 | 找到标题 | 按标签或页首起 | 切出篇数 | 没找到标题 | 页码不同 | 切不出正文 | 缺结束符 | 和看图记录对不上 | 开头结尾干净 | 开头或结尾不干净 | 覆盖不到的页 | 有作者 | 旧篇数 |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |']
for (const file of files) {
  const name = basename(file)
  let issue
  try {
    // Which issue a file is: its earlier index says, or failing that its own cover, read in a first pass.
    const known = [...previous.values()].find((candidate) => candidate.fileName === name.normalize('NFC'))?.number
    const reading = readings.size ? readings.get(known || (await extractIssue(file, name)).number) : undefined
    if (readings.size && !reading) console.error(`${name}：没有看图记录，仍按目录切。`)
    issue = await extractIssue(file, name, { reading })
  } catch (error) {
    summary.push(`| ${cell(name)} | ? | 失败：${cell(error.message)} | | | | | | | | | | | | | |`)
    console.error(`${name}：${error.message}`)
    continue
  }
  issues.push(issue)
  const old = previous.get(issue.id)
  if (old) keepNumbers(issue.articles, old.articles)
  await writeFile(join(out, 'check', `${issue.number || issue.id}.md`), `${checkTable(issue, old)}\n`)
  const check = issue.check
  summary.push(issue.segmentation === 'sommaire'
    ? `| ${cell(issue.title.replace('Cahiers du cinéma · ', ''))} | ${issue.number} | ${issue.readOnPages ? '看图' : '目录'} | ${check.tocEntries} | ${check.located} | ${check.byTag.length + check.pageTop.length} | ${issue.articles.length} | ${check.notLocated.length} | ${check.pageDiffers.length} | ${check.withoutText.length} | ${check.withoutEndMark.length} | ${issue.readOnPages ? (check.againstReading ?? []).length : '—'} | ${check.cleanEdges} | ${check.roughEdges.length} | ${check.uncovered.length} | ${issue.articles.filter((article) => article.author).length} | ${old?.articles.length ?? '—'} |`
    : `| ${cell(issue.title.replace('Cahiers du cinéma · ', ''))} | ${issue.number} | 旧办法（${issue.textSource === 'ocr' ? '扫描版' : '目录读不出'}） | — | — | — | ${issue.articles.length} | — | — | — | — | — | — | ${issue.articles.filter((article) => article.author).length} | ${old?.articles.length ?? '—'} |`)
  console.log(`${issue.number || '???'} ${issue.title}：${issue.segmentation === 'sommaire' ? `目录 ${check.tocEntries} 条，切出 ${issue.articles.length} 篇，没找到标题 ${check.notLocated.length}，覆盖不到 ${check.uncovered.length} 页` : `旧办法 ${issue.articles.length} 篇`}`)
}
const articles = issues.reduce((sum, issue) => sum + issue.articles.length, 0)
const readingDays = issues.reduce((sum, issue) => sum + issue.articles.reduce((days, article) => days + article.cadenceDays, 0), 0)
await writeFile(join(out, 'articles.json'), `${JSON.stringify({ schemaVersion: 2, generatedAt: new Date().toISOString(), issues, counts: { issues: issues.length, articles, readingDays } })}\n`)
await writeFile(join(out, 'check', 'summary.md'), `${summary.join('\n')}\n`)
console.log(`写入 ${join(out, 'articles.json')}：${issues.length} 期，${articles} 篇。核对表在 ${join(out, 'check')}`)
