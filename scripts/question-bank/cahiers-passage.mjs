// 《电影手册》一篇文章出题用的全文：按页、按块的先后拼起来，和 App 阅读页显示的一致。
// 新索引每页有 blocks（正文、导语、引文、小标题、署名、注释等），spread.text 只有正文和访谈的提问；
// 导语和注释学习者在阅读页上看得到，题目也可能问到，所以都放进来。没有 blocks 的页用 standfirst 加 text。
export const cahiersPassage = (article) => article.spreads.map((spread) => (spread.blocks?.length
  ? spread.blocks.map((block) => block.text.trim())
  : [spread.standfirst?.trim(), spread.text.trim()]).filter(Boolean).join('\n')).filter(Boolean).join('\n\n').trim()
