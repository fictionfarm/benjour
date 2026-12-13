# 口语抽题材料

用户 2026-12-13 实测 A1 样题后定：口语考试要有「抽题」这一步。真实的 DELF/DALF 口语里，考生从考官手里抽词卡、情景或文档，这些材料在样题的考官册（App 里「评分表」那一栏），不在考生册。

和[题库](question-bank.md)一样，这是固定材料：预先从考官册整理好放进私有内容库，App 里不临时让模型提取。服务端在 `server/exams/oral-draw.mjs`，界面在 `src/v3/exams/OralDraw.tsx`。

## 放在哪

`<内容根>/exams/<样题编号>/oral-draw.json`，和该样题的 `manifest.json` 放在一起。原文只进私有内容库；本仓库的测试夹具用自编的卡片和情景。

内容库有 `manifest.json` 和 `SHA256SUMS`，打包时逐文件校验（`script/bundle_content_library.sh`）：加了或改了文件，要把新文件的校验行补进 `SHA256SUMS`、改掉已变文件的那一行，并把 `manifest.json` 里 `sections.exams` 和 `totals` 的文件数、字节数改对。

## 文件格式

```jsonc
{
  "schemaVersion": 1,
  "examId": "delf-a1-sujet-3-tp",          // 与所在文件夹一致（下面的卡片和情景是自编示例）
  "parts": [                                 // 口语的各部分，按考试顺序，1–4 个
    { "id": "entretien", "number": 1, "titleFr": "Entretien dirigé", "kind": "interview", "draw": null },
    { "id": "echange", "number": 2, "titleFr": "Échange d’informations", "kind": "cards",
      "instructionFr": "（考生册里关于抽题的那句原话）",          // 可选
      "draw": { "count": 6, "choose": 6 },                        // 抽 6 张，全用
      "pages": [{ "file": "…examinateur….pdf", "number": 2 }],   // 可选，题池在哪几页
      "pool": [{ "id": "c1", "text": "Jardin ?", "pages": [{ "file": "…", "number": 2 }] }] },
    { "id": "dialogue", "number": 3, "titleFr": "Dialogue simulé", "kind": "situations",
      "draw": { "count": 2, "choose": 1 },                        // 抽 2 个，考生选 1 个
      "note": "样题只给了 1 份文档，正式考试抽 2 选 1",            // 可选，中文说明
      "pool": [{ "id": "s1", "title": "Au bureau des nuages", "text": "Vous réservez un nuage pour samedi.", "role": "L’examinateur joue l’employé." }] }
  ],
  "provenance": { "transcribedBy": "整理者", "checkedBy": "核对者（可选）", "createdAt": "2026-12-13", "source": "评分表栏第 2–9 页的已提取文字" }
}
```

- `kind`：`interview`（不抽题的谈话部分）、`cards`（A1 词卡）、`situations`（情景、角色扮演）、`topics`（独白题目）、`documents`（B1–C1 的短文档、文档组）。
- `draw`：`null` 表示这一部分不抽题；否则 `count` 是抽几个，`choose` 只能是 1（抽几个选一个）或等于 `count`（抽到的都用）。题池至少有 `count` 项。
- 题池每项有 `id`，至少有 `title` 或 `text`；`role` 是考官扮演的角色那一句；`pages` 指向该样题口语考生册或评分表里的页（`{ file, number }`，借用别套样题的页再加 `examId`）。文档类的长文不必照抄全文，写原标题并用 `pages` 指到原页。
- 原文照录不改写：`instructionFr`、`title`、`text`、`role` 都必须是该样题口语部分已提取文字（`promptText`、`rubricText`）里的原文，只有空白（换行）可以不同。已提取文字里没有、只能从页面图片照录的项，标 `"verbatim": "image"`。
- 考官专用的材料（价目表、考官提问提示、钱币图）不收：考生考试时也看不到。

## 校验

```
node scripts/content/exams/validate-oral-draw.mjs "<内容库>" [--file 草稿.json]…
```

检查结构（与 App 读取时同一套 `oralDrawProblems`）、每条原文是否出自已提取文字、`pages` 是否真有其页，并列出口语可练却没有抽题材料的样题。App 读到不合格式的文件时报错，不当作「没有材料」。

## 抽题规则

- 「准备发言」时点「抽题」，服务端按 `draw` 从题池里均匀随机抽，把抽到的题号记进学习记录 `exams.jsonl` 的 `oral-drawn` 事件（带材料文件的 sha256）。同一次练习重进页面，看到的是同一组题。题池不发给页面，只发抽到的几项。
- 要考生二选一的部分，选择记为 `oral-chosen`。准备时可以改选；考试开始后第一次的选择就定了。
- 不提供「重新抽」，分项练习和模拟考都不提供：真实考试不能重抽。想换一组题就重新开始一次练习。
- 考试开始前没抽也可以在考试段抽；交卷后不能再抽或改选。模拟考暂停时不能抽。
- 口语考官选「只录音」时，抽到的题只显示在页面上，不发给任何模型。选 Google 实时考官时（用户 2026-12-13 定：考官必须知道考的是什么），服务端把这套题口语各部分的 `titleFr`、`instructionFr` 和这次抽到、选定的题池项（`title`、`text`、`role`）写进考官指令发给 Google（`oralScene` → `server/liveExaminer.mjs` 的 `examInstruction`）；抽了多项还没选定时，考官在那一部分开头问考生选哪个。这些文字只由服务端从内容库和这次练习的记录里查，页面不能写入；没有抽题材料或没抽题就开始时，考官问考生抽到了什么。`pages` 指向的原页图片不发。
- 抽题后材料文件又改了、抽到的题号对不上时，页面说明「材料已更新」，不猜。
- 没有抽题材料的样题，准备阶段说明题卡在「评分表」栏，并给一键切过去的按钮。
