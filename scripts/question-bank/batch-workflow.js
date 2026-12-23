export const meta = {
  name: 'question-bank-batch',
  description: '题库批量出题：Opus 出题，Sonnet 不看答案盲做并盲猜',
  phases: [
    { title: '出题', detail: '每份材料一个 Opus 子代理', model: 'opus' },
    { title: '盲做', detail: 'Sonnet 看原文、不看答案作答', model: 'sonnet' },
    { title: '盲猜', detail: 'Sonnet 不看原文猜理解选择题', model: 'sonnet' },
  ],
}
// Claude Code 的 Workflow 脚本（不是 Node 脚本）。args：{ repo: 仓库路径, bank: 批次目录, wave: 批次名, count: 这批的材料数, start: 从清单第几项开始（可选，默认 0） }。
// 断了重跑：args.items（要出题的序号）和 args.reviewOnly（草稿已有、只重做盲做和盲猜的序号）取自 pending.mjs 的输出，给了就不看 count 和 start。
// 批次目录里要有 <wave>.author.json / .solve.json / .blind.json 三份清单（见 docs/question-bank.md）。
// args.author / args.checker 是写进 provenance 的模型名。下面用的是别名 opus、sonnet，实际版本会变；跑完对一下子代理记录里的 model，不一致就改这里的默认值和当批草稿。
const { repo: REPO, bank, wave, count = 0, start = 0, items, reviewOnly = [], author: AUTHOR_MODEL = 'claude-opus-5-6', checker: CHECKER_MODEL = 'claude-sonnet-5-6' } = args
const todo = items || reviewOnly.length ? [...(items ?? []).map((i) => ({ i })), ...reviewOnly.map((i) => ({ i, written: true }))] : Array.from({ length: count }, (_, k) => ({ i: start + k }))
const item = (kind, i) => `python3 -c "import json;print(json.dumps(json.load(open('${bank}/${wave}.${kind}.json'))[${i}],ensure_ascii=False,indent=1))"`

const authorPrompt = (i) => `你是法语考试（DELF/DALF）出题老师，为一个法语学习 App 的题库出一个题组（一个 JSON 文件）。

先运行这条命令看你的任务（一份材料）：
${item('author', i)}
字段：kind / material / set / level / modality / label / titleZh / locator（可能没有）/ clean / source（原文文件）/ draft（你要写的 JSON）/ sheetDir / skip / seed（可能没有）。

再读规则和示例，严格照做：
- ${REPO}/docs/question-bank.md
- 听力示例（含听写）：${REPO}/tests/fixtures/question-bank/questions/textbook/fixture-marche-samedi/a2-ecoute.json
- 阅读示例（含长答开放题）：${REPO}/tests/fixtures/question-bank/questions/literature/fixture-phare-kervoal/b1-lecture.json

然后读 source。modality 为 listening 时它是录音文稿，学习者听录音做题、看不到文稿；reading 时学习者能看到全文。

【任务里有 seed 时】seed 指的文件里是这篇已有的几道题：文章重新切分前出的，盲做、盲猜都通过了，引句也已换成本篇原文逐字的样子。在它们的基础上补成一套完整的题组：
- 逐题读。和本篇原文对得上、彼此不重复的题照原样留下（答案和引句不要改；题干可以改：指代已经不对的篇名、人名要改，旧合集留下的多余前缀，比如「Brive, 」「Festival …, 」「Article sur … :」，要删掉。题干里用来指明是文中哪部片、哪一段的说法，照常保留）。对不上的，或明显不合任务 level 的，删掉或改写。
- 留下的题去掉 from 字段，和新题一起按原文顺序重新编号 q1、q2……；选择题的 review 照常由下面的命令填，留下的题也会重新盲做、盲猜。
- 再按下面的配比补足新题（level 以任务为准）。新题不要和留下的题考同一个信息点。

【先判断能不能出】如果材料撑不起一套理解题（例如只是一串互不相关的例句、语音或句型操练、填空答案、词表，或有效内容太少），不要硬出：把一两句中文原因写进 skip 指的文件，然后直接返回 status "skipped"。

【怎么写文件】
- 任务里 clean 为 false（原文不用整理）：不要自己抄原文。只把题目数组写到 <sheetDir>/<set>.questions.json（内容是 { "questions": [ … ] }，目录不存在就先建），然后运行
  cd ${REPO} && node scripts/question-bank/assemble.mjs "${bank}/${wave}.author.json" ${i} ${AUTHOR_MODEL} ${CHECKER_MODEL}
  它会把原文填进 passage、补上其余字段和选择题的 review，写出 draft。之后改题就改 questions 文件再运行一次这条命令。
- clean 为 true：自己写完整的题组文件到 draft，字段如下。

【题组字段（clean 为 true 时自己写；false 时由上面的命令生成）】
- schemaVersion 1；id = set；level、modality、titleZh 照任务；material: { kind, id: material, label, locator（任务里有才写，原样） }；不写 audio。
- passage：clean 为 false 时把 source 内容原样放入（一字不改，可去掉首尾空白）。clean 为 true 时（课本文稿）先整理再放入：把行内断行接成整句（每个说话人的话一行，保留开头的「- 」），只改明显的识别错误（缺的重音、把逗号认成句号、连在一起或断开的词、大小写），不增删内容、不润色；拿不准就不改。
- provenance: { author: "${AUTHOR_MODEL} 出题子代理", checkedBy: "${CHECKER_MODEL} 盲做子代理", createdAt: "2026-12-10" }
- 选择题的 review 一律写 { "answer": "pending", "blind": "pending" }。

【配比】按 level（不含听写的题量 / 选择 / 判断并抄原句 / 开放 / 其中长答）：
A1：4–7 / 1–4 / 1–2 / 0–1 / 0；A2：5–8 / 1–4 / 2–3 / 1 / 0；B1：6–10 / 1–4 / 2–3 / 2–3 / 0–1；B2：7–11 / 0–3 / 2–3 / 4–6 / 1–3；C1：8–12 / 0–2 / 0–1 / 7–11 / 3–8。
理解选择题之后要过「盲猜」（别人不看原文猜，猜中就删），所以理解选择题要比你想保留的数量多出 2 道备用（A1–B1 写 5 道理解 + 1 道词义；B2 写 4 道理解，词义题可有 1 道；C1 写 2–3 道或不写）。多出的备用题定稿时会自动去掉，所以除选择题外，其余题型的数量必须自己就落在范围内，并且即使理解选择题全被删掉、只剩词义题，总题量也要够下限（所以判断题和开放题尽量写到范围的上限）。判断并抄原句的题在盲做时判断或原句对不上也会被删，所以判断题一律写满上限（A2–B2 写 3 道），每道的 justifications 都给一条最短的核心分句和一条整句。
listening 另加 1 段听写：文稿里连续的原文，不含阿拉伯数字，词数（按字母数字串计，j'ai 算两个）A1 10–30、A2 15–40、B1 30–55、B2 45–80、C1 60–110；尽量不选其他题答案所在的句子，避开填充语气词多的片段。

【质量】
- 难度贴合 level，参照 DELF/DALF 对应等级的理解题：A1–A2 考明说的信息；B1 加上原因、态度、先后；B2 考论点与例证的关系、态度语气、因果、言外之意；C1 以归纳、解释表达、作者立场和论证结构为主。
- 理解选择题：干扰项同类、长短相近、按常识同样说得通；不看原文只凭常识、名篇情节或题面不应能选对；题干和选项里不要出现能让人认出作品或答案的线索；正确项的位置要分散。
- 词义题（skill vocabulary）：考在上下文里才能确定意思的词或表达；A1–A2 选项用中文，B1 以上用法语。
- 判断并抄原句：陈述换一种说法，不照抄原文；Vrai 和 Faux 都要有；justifications 第一条写足以支持判断的最短原文，只留起决定作用的几个词（通常 3–8 词，像「n'a jamais quitté son village」这样，主语、插入语、从句能省就省），再给一条稍长的分句或整句作备选。抄写要盖住某一条六成以上的词才算对，最短那条写长了，只抄关键几个词的人会被判错；听力题要抄的原句控制在 15 词以内。结论不能依赖对半句话的推断。
- 开放题：short 一两句能答完；long 要求用自己的话（三到五句）。keyPoints 写 1–4 条可逐条判定的具体要点（法语），每条都要是题干问到的；批改按答到的条数占比给分，所以题干只要求举出 N 项（citez deux…）而原文有更多项时，要点只写 N 条，写成「Un premier élément parmi : A ; B ; C」「Un deuxième élément de la même liste, différent du premier」，留下的 seed 题也照此改要点；referenceAnswer 是满分示范（long 不照抄原文）。不要出需要原文以外知识才能答的题。
- evidence、justifications、听写 transcript 必须是 passage 里逐字连续的原文（标点、撇号、引号形式一致）。
- 每题有一两句中文解析 explanationZh。分值：选择 1；判断 A1–A2 为 1、B1 以上 1.5；短答 2；长答 3–4；听写 5。
- 题目顺序跟随原文，题目之间不重复考同一个信息点。阅读材料若有页眉、页码、图片说明、广告、断词等提取瑕疵，不据此出题，摘录避开这些地方。
- 《电影手册》的原文按版面顺序含导语、小标题、署名和注释（每块一行），学习者在阅读页上都看得到：导语可以出题；署名、片目和上映信息这类注释不单独出题。
- 杂志里有些条目是多篇短评、短讯或读者来信的合集：可以只就其中内容充实的几篇出题，题干里用片名、人名或小标题点明问的是哪一篇（长答题尤其要点明），不要出需要通读全部短篇才能定位的题。纯活动预告、目录、订阅广告一类撑不起理解题的，按上面的规则跳过。
- 访谈：题干说清问的是谁的看法（受访者还是提问者）。
- 杂志索引已按每期目录切分，标题和原文一般对得上。若仍不符（label 写的是甲片，原文讲的是乙片），不要因此跳过，照 source 里实际的内容出题，题干点明问的是哪部片或哪一篇，并在 doubts 里写明「标题与原文不符」。

【写完后】
1. 自查（只看你这个文件的行，改到没有问题为止；别人文件的问题不用管）：
   cd ${REPO} && node scripts/question-bank/validate.mjs ${bank}/drafts --strict --draft 2>&1 | grep -F "<kind>/<material>/<set>.json" 
   没有输出就是通过。
2. 生成卷子（把 <draft> 和 <sheetDir> 换成任务里的值）：
   cd ${REPO} && node scripts/question-bank/review.mjs sheet "<draft>" "<sheetDir>"

只写任务指定的文件（draft 或 skip，以及第 2 步生成的卷子），不要改仓库里的任何文件，不要读写别人的草稿。返回 status（written 或 skipped）、题型数量和你拿不准的地方（中文，简短）。`

const solvePrompt = (i) => `你是一名认真的法语考生，独立做一套理解题，看不到答案。

先运行这条命令看任务：
${item('solve', i)}
它给出两个路径：solve（卷子）和 answers（你要写的答案文件）。
如果 solve 指的文件不存在，说明这份材料没有出题：不要写任何文件，直接返回 status "skipped"。

读 solve 文件：里面有 level、modality、passage（原文；modality 为 listening 时是录音文稿）和 questions。只依据 passage 作答。除了这个文件，不要读其他任何文件（同一磁盘上有答案，读了这次核对就作废）。

把答案写到 answers 指的路径，格式：
{ "answers": { "<题目 id>": 答案 }, "notes": { "<题目 id>": "中文说明，可选" } }
- choice：选项下标（从 0 开始的整数）。若认为没有正确选项或有两个都对，仍给出最可能的下标，并在 notes 里说明。
- trueFalse：{ "verdict": true 或 false, "quote": "从 passage 逐字抄下来、支持你判断的最短原句" }
- open：用法语写回答（short 一两句；long 用自己的话三到五句），按该等级认真考生的水平力求满分。

notes 只写题目本身的问题：题干有歧义、答案在文中找不到、两个选项都说得通、要靠原文以外的知识才能答、和别的题重复。没有问题就不写。
返回 status（answered 或 skipped）和有问题的题（中文，简短；没有就留空）。`

const blindPrompt = (i) => `这是一次「盲猜」检验：给你几道法语理解选择题，但没有原文，也不知道篇名。只凭题干、选项和常识，每题都必须猜一个最可能的选项，尽全力猜对。

先运行这条命令看任务：
${item('blind', i)}
它给出两个路径：blind（题目）和 guesses（你要写的文件）。
如果 blind 指的文件不存在：不要写任何文件，直接返回 status "skipped"。

只读 blind 这一个文件，不要读其他任何文件（尤其不要找原文或答案，那样检验就作废）。里面是 questions 数组，每题有 id、promptFr、options；数组可能为空。
把结果写到 guesses 指的路径，格式：{ "answers": { "<id>": 选项下标 } }，下标从 0 开始；questions 为空时写 { "answers": {} }。
返回 status（guessed 或 skipped）。`

const AUTHOR = { type: 'object', properties: { status: { type: 'string', enum: ['written', 'skipped'] }, counts: { type: 'string' }, doubts: { type: 'string' } }, required: ['status'] }
const SOLVE = { type: 'object', properties: { status: { type: 'string', enum: ['answered', 'skipped'] }, issues: { type: 'string' } }, required: ['status'] }
const BLIND = { type: 'object', properties: { status: { type: 'string', enum: ['guessed', 'skipped'] } }, required: ['status'] }

const results = await pipeline(
  todo,
  ({ i, written }) => written ? { status: 'written' } : agent(authorPrompt(i), { label: `出题 ${wave}#${i}`, phase: '出题', model: 'opus', schema: AUTHOR }),
  async (authored, { i }) => {
    if (!authored || authored.status === 'skipped') return { i, authored, solved: null, guessed: null }
    const [solved, guessed] = await parallel([
      () => agent(solvePrompt(i), { label: `盲做 ${wave}#${i}`, phase: '盲做', model: 'sonnet', schema: SOLVE }),
      () => agent(blindPrompt(i), { label: `盲猜 ${wave}#${i}`, phase: '盲猜', model: 'sonnet', effort: 'low', schema: BLIND }),
    ])
    return { i, authored, solved, guessed }
  },
)
const done = results.filter(Boolean)
log(`${wave}：${todo.length} 份材料，写出 ${done.filter((r) => r.authored?.status === 'written').length}，跳过 ${done.filter((r) => r.authored?.status === 'skipped').length}，失败 ${todo.length - done.length}`)
return results.map((r, k) => r ? { i: todo[k].i, author: r.authored?.status, doubts: r.authored?.doubts, solve: r.solved?.status, issues: r.solved?.issues, blind: r.guessed?.status } : { i: todo[k].i, author: 'failed' })