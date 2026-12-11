# 题库：预先出好的题

用户 2026-12-10 定：固定材料（内置文学、电影手册、L'atelier、Édito、课本音轨）的题全部预先出好，题型和题量参照 DELF/DALF；每日更新的 RFI 才在 App 里临时出题。实现在 `server/questionBank.mjs`，界面在 `src/v3/materials/BankPractice.tsx`。

## 放在哪

`<内容根>/questions/<材料种类>/<材料编号>/<题组编号>.json`

- 内容根按 `contentLayers` 的顺序读：自用版内封的内容库在前，本机 `content` 目录在后；同名题组以前者为准。
- 材料种类：`literature`、`cahiers`、`textbook`、`edito`。三段路径都只用小写字母、数字和连字符。
- 引用了教材、杂志、书籍原文的题组只进私有内容库 `~/Documents/Parcours 内容库/questions/`。本仓库只有自编夹具 `tests/fixtures/question-bank/`。

## 四类题

| type | 说明 | 批改 |
| --- | --- | --- |
| `choice` | 选择题，3–4 个选项。`skill` 为 `comprehension`（理解）或 `vocabulary`（词义） | 本机 |
| `trueFalse` | 判断并抄原句：判 Vrai / Faux，再抄出原文里支持判断的句子，两样都对才得分。这是 DELF 2020 年改版前的题型，现行 DELF 不这样考 | 本机 |
| `open` | 开放题。`length` 为 `short`（短答）或 `long`（长答，要求用自己的话） | 模型 |
| `dictation` | 听写，只在听力题组（`modality: "listening"`）里 | 本机 |

本机比对的规则：

- 抄原句：和任一条 `justifications` 逐词对齐，既要盖住该原句六成以上的词，自己抄的词也要六成以上落在该原句里（整段照抄不算）。不计大小写、标点和重音。出题时 `justifications` 写足以支持判断的最短原句，必要时给整句和核心分句两条。
- 听写：逐词对照，只差重音算半对，漏写和多写都扣。文稿里不要有数字。
- 开放题：提交后把这道题的题干、得分要点、参考答案、原文依据和学习者的回答发给设置里选的服务，不发整篇原文。模型给出每条要点是否答到、分数和中文反馈；批改失败不留记录，回答留在页面上可重试。

答案、参考答案、原句、听写文稿和 `passage` 不随题目发给页面，提交后才随批改结果返回。作答记录在学习记录目录的 `bank-attempts.jsonl`。

## 题量与配比

每份材料（一篇文档或一段录音）一个题组，题量参照对应等级考试里一篇文档的题量（`BANK_BLUEPRINT`）：

| 等级 | 总题量 | 选择 | 判断并抄原句 | 开放 | 其中长答 |
| --- | --- | --- | --- | --- | --- |
| A1 | 4–7 | 1–4 | 1–2 | 0–1 | 0 |
| A2 | 5–8 | 1–4 | 2–3 | 1 | 0 |
| B1 | 6–10 | 1–4 | 2–3 | 2–3 | 0–1 |
| B2 | 7–11 | 0–3 | 2–3 | 4–6 | 1–3 |
| C1 | 8–12 | 0–2（热身） | 0–1 | 7–11 | 3–8 |

选择题和总题量的下限定得低，是因为理解选择题过盲猜时会被删掉一部分（试跑里约一半）：出题时多写 2 道备用，删完宁可少，不拿猜得中的题凑数。

听力题组另加 1 段听写（A1 10–30 词，A2 15–40，B1 30–55，B2 45–80，C1 60–110）。短材料达不到配比时校验只提醒；批量出题用 `--strict` 把它当错误，由人决定这份材料少出还是不出。

## 盲猜规则

- 理解选择题：必须做盲猜（另一个模型不看原文只看题干和选项），猜中就淘汰；`review.blind` 须为 `passed`。
- 词义题：不做盲猜，只做答案核对；`review.blind` 须为 `skipped`。懂这个词的模型不看原文也能选对，盲猜是误杀。
- 判断并抄原句、开放题、听写：不做盲猜。

所有选择题的 `review.answer` 须为 `passed`（核对者看原文独立作答，与答案一致）。

## 题组文件

```jsonc
{
  "schemaVersion": 1,
  "id": "b1-lecture",                 // 与文件名一致
  "level": "B1",
  "modality": "reading",              // 或 listening
  "titleZh": "第 1–3 段",              // 可选，多个题组时用于选择
  "material": { "kind": "literature", "id": "fixture-phare-kervoal", "label": "…",
    "locator": { "unit": "paragraph", "from": 1, "to": 3 } },   // 或 page / unit / { "unit": "track", "track": "…" }
  "audio": { "src": "/api/…" },       // 听力题组的录音地址，可选
  "passage": "题目所依据的原文或录音文稿",   // 用来核对每条摘录都是原文原句
  "provenance": { "author": "出题者", "checkedBy": "核对者（不能与出题者相同）", "createdAt": "2026-12-10" },
  "questions": [ /* 见 tests/fixtures/question-bank 里的两份夹具 */ ]
}
```

每道题都有 `id`、`type`、`points`（0.5 的倍数）、`promptFr`、`explanationZh`。`choice` 另有 `skill`、`options`、`answer`、`evidence[]`、`review`；`trueFalse` 另有 `answer`（布尔）、`justifications[]`；`open` 另有 `length`、`referenceAnswer`、`keyPoints[]`、`evidence[]`；`dictation` 另有 `transcript`、可选的 `audio: { start, end }`（秒）。

## 批量出题流程

批量出题由 Claude Code 里的 Opus 子代理完成，不走用户的 API 密钥，也不经过 App。

1. 取材：一份材料一段原文（文学按节，杂志按篇，课本按单元里的文档，音轨按文稿），连同等级和上表配比交给出题子代理，要求按本文件的结构输出一个题组。
2. 核对：另一个子代理只拿到原文和不带答案的题目，独立做一遍——选择题给出选项，判断题给出判断和原句，开放题给出回答。再让它不看原文盲猜理解选择题。
3. 比对：选择和判断的答案不一致的题退回重出或删掉；盲猜猜中的理解选择题删掉或重出；开放题对照 `keyPoints` 看核对者的回答能否拿满分，拿不满说明题干或要点有问题。结果写进 `review` 和 `provenance`。
   第 2、3 步用 `scripts/question-bank/review.mjs`：`sheet` 生成给核对者的卷子（带原文、不带答案）和盲猜卷（只有理解选择题的题干和选项），`apply` 比对两份答案并回填 `review`。起草和核对用不同的模型（样题是 Opus 出题、Sonnet 核对）。
4. 校验：`node scripts/question-bank/validate.mjs "<内容库>" --strict`，检查结构、摘录是否为原文原句、盲猜规则和配比，并统计材料数和题量。
   批量时：`jobs.mjs` 取材并导出原文和任务清单，`batch-workflow.js` 是 Claude Code Workflow 的编排脚本（每份材料：Opus 出题 → Sonnet 盲做和盲猜），`finalize-batch.mjs` 批量定稿并列出待补题的题组。
5. 入库：题组写进私有内容库的 `questions/`，同时更新内容库的 `manifest.json` 和 `SHA256SUMS`（打包脚本会数文件，清单外多出文件会失败），在内容库仓库里提交。自用版要重打包后才带上新题；不重打包时也可以放进本机 `content/questions/`。

## RFI 临时出题

每日更新的 RFI 没法预先出题，听完后在「对原文出题」里点「出题」才出（`server/bankGeneration.mjs`，接口 `POST /api/question-bank/generate`）。

- 题型和配比与题库相同：选择（词义题 1 道）、判断并抄原句、开放题，等级取学习者当前的等级。不出听写，盲听流程里已有挖空和整句听写。
- 这是 AI 功能：点了才把这一期的文稿发给设置里选的服务。同一个服务先出题，再用另一次请求独立作答核对（选择题答案、判断题的对错和原句）并盲猜理解选择题；答案对不上的、被猜中的都丢掉，词义题不盲猜。
- 摘录不是原文的题直接丢掉。过滤后不到等级下限的一半（至少 3 道）就不给题，提示重试；不像批量出题那样补题重做，所以题量可能少于配比下限。
- 出好的题组按题库的格式存在学习记录目录的 `private-bank/bank-generated/questions/rfi/` 下，材料种类是 `rfi`。之后读题、作答、本机比对和开放题批改都走题库的接口；同一期同一等级不重复出，点「换一组题」才重出。
- 原来的「选择与改写」临时题（`server/materialQuestions.mjs`）保留，在旁边的页签里。
