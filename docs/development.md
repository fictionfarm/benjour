# 开发说明

Parcours 以 macOS App 交付：SwiftUI + WKWebView 外壳（`macos/`）启动随包的 Node 服务（`server/`），页面（`src/v3`）由这个服务提供。浏览器里的开发页面只用于开发和自动化测试。

## 从源码运行

需要 Node.js 22 和 pnpm 11。

```bash
pnpm install
pnpm dev        # 页面和本机服务，只监听 127.0.0.1
pnpm dev:demo   # 演示模式：自编占位内容，不读真实档案、教材和密钥
```

打包、签名和公证见 [macOS 分发说明](macos-distribution.md)。

README 的截图来自演示模式：先 `pnpm dev:demo`，再运行 `node scripts/demo/screenshots.mjs`，图片写到 `docs/screenshots/`。

## 检查

| 命令 | 内容 |
| --- | --- |
| `pnpm check` | lint、类型检查、单元测试、构建、包体积 |
| `pnpm test:e2e` | 浏览器端到端测试（Chromium），学习记录写在临时目录 |
| `pnpm test:e2e:fixtures` | 三组要用自编夹具的端到端测试：补充讲解、材料出题、教材音频 |
| `pnpm mac:test` | Swift 单元测试和打包脚本测试 |

CI（`.github/workflows/ci.yml`）在每次推送和 PR 上跑前三项。

## 推送前检查

仓库是公开的。`git push` 时 pre-push 钩子只看这次新推上去的提交：用 gitleaks 扫描凭据，并拦下新增的超过 50 MB 的文件；本机没有 gitleaks 时直接拒绝推送（`brew install gitleaks`）。

- 安装：`./script/install_git_hooks.sh`。钩子装在 Git 公共目录，对所有工作树生效；`script/git-hooks/pre-push` 改动后要重新运行。
- 误报：先看输出确认不是真凭据（值已打码，按文件和行号去查）。确认后把输出里的 `Fingerprint` 写进仓库根的 `.gitleaksignore`，或者只对这一次推送用 `PARCOURS_SKIP_PUSH_CHECKS=1 git push ...`。这个开关由人决定，脚本和自动化不要设置。

## 数据在哪

- **学习记录**：`~/Library/Application Support/Parcours/learn` 下的文件。只有 Mac App 写这个目录；开发、演示和测试都用临时目录。
- **内容**：教材、考试、杂志等私有材料不在本仓库。自用版打包时把单独的私有内容库只读地放进 App（见分发说明的「自用版内封内容库」）；App 先读包内的内容库，找不到再读本机档案，运行时的写入只落在本机档案。读取路径集中在 `server/contentLibrary.mjs`。Édito 学生用书的转录索引（内容库的 `edito/student-transcripts.json`）由 `scripts/build-edito-private-index.py` 从自己的 PDF 和音频生成（`--pdf`、`--audio-dir`、`--output`），产物含教材原文，只放私有内容库。
- **本仓库里的内容**：源码、原创语法题（`content/`）和自编的测试夹具。教材、书籍、杂志的原文和音频一律不进仓库。
- **密钥**：各 AI 服务的密钥由用户在设置里粘贴，存在 macOS 钥匙串；不进仓库、安装包、日志和备份。

## 其他文档

- [学习系统设计稿](learning-system-v3.md)、[各阶段共用的约定](architecture-v4.md)
- [题库](question-bank.md)、[语法点清单](grammar-coverage.md)、[口语抽题](oral-draw.md)
- [书库与备份](library.md)、[AI 对话](ai-chat.md)
- [实测规范](qa-protocol.md)
- 2026-12-24 重写前的 README 是一份很长的技术说明（AI 服务与模型、语音、打包、数据边界）：`git show c87a0ba:README.md`。现在以代码、本页和上面几份文档为准。
