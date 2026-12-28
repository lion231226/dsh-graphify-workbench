# UI/UX 与文档评审报告 — dsh-graphify-workbench v0.1.0

## 0. 评审元信息

| 项 | 内容 |
|---|---|
| 评审时间 | 2026-12-28 19:20–19:40（UTC+08:00） |
| 评审快照 | 指派检查点 `308fe72973e0689408542e8b2d55cfbf51227c29`。评审期间 Lead 推送了 `ab6b187`（`test: isolate runtime discovery for clean CI; add market icon + screenshots`）；UI 与文档结论已在 `ab6b187` 复核：`client.js`、`src/web-routes.ts`、`docs/`、`locale/`、`icon.svg` 自 `308fe72` 未变；README 只新增截图章节；`assets/dsh-graphify-overview.png`（旧名“dsh-graphify”的宣传横幅）已删除并替换为 `assets/icon-180.png`；新增 `screenshots.json`。 |
| 并发说明 | 评审末段（19:38）复查工作区时出现**其它协作者未提交**的 `src/commands.ts`、`src/freshness.ts` 改动（非本评审所写，本报告未评审这些新改动）；`client.js`、README、docs、locale 等 UI/文档文件仍与 `ab6b187` 一致，本报告结论对这些文件成立。 |
| 评审方式 | 只读。通读 `client.js`（1290 行）、`src/web-routes.ts`、`src/cli-ops.ts`、`src/cli-tools.ts`、`src/tools.ts`、`src/config.ts`、`src/freshness.ts`、`src/status.ts`、`src/commands.ts`、`locale/*.json`、`icon.svg`、全部 README/docs/许可/署名/`skills/graphify/SKILL.md` 与 `references/ATTRIBUTION.md`；用只读脚本核对 i18n 键、`t()` 键、CSS 类引用、危险 HTML/外链/hex、工具数量；用 `lib/freshness.js` 只读计算当前仓库新鲜度；只读查询 GitHub Releases / 仓库元数据 / awesome-dsh-plugin 本地镜像；查看 5 张实拍截图并局部放大取色。未修改 DSH profile、未安装/重启桌面端、未执行测试套件、未写除本报告外的任何文件。 |
| 视觉证据 | `verify/screenshots/00-original-session.jpg`（原会话）、`01-graphify-empty-state.jpg`（空态）、`02-workbench-populated.jpg`（有图）、`03-page-build-running.jpg`（运行中）、`04-page-build-complete.jpg`（完成）。均为 1638×1042、DSH Desktop 0.4.0-rc.1、中文、浅色主题实拍。 |
| 未验证项 | 深色主题；英文界面实拍；≤900px / ≤640px 响应式；`graph.html` 在 CSP sandbox 下 vis-network 的真实交互（本机 Web GUI 未带凭据，401）；hover/focus/键盘实操；真实 profile 的安装/重载（只读约束下不做）。这些列入“残余未验证项”，不作为已通过项。 |

## 1. 结论

**通过（有建议）** —— 条件性通过。

主体质量达到发布候选：工作台在 1638×1042 下渲染干净，空态 / 有图 / 运行中 / 完成四态连贯，未发现裁切、溢出、重叠或破版；信息层级（统计 → 产物与新鲜度 → 置信度 → 操作 → 列表 → 日志）清楚；`client.js` 自包含、仅依赖 React、无外链/无硬编码色/无 HTML 注入，zh/en 字典 76/76 对齐；README、CHANGELOG、NOTICE、ATTRIBUTION 覆盖面完整，22 个工具（full）/ 12 个（compact）、8 种导出格式、`/graphify` 子命令、依赖版本等核心声明与代码一致。

但有 **2 项 P1 发布门禁**（Release/tarball 尚不存在 → README 安装 URL 与市场条目 tarball 当前 404；上游 `LICENSE-MIT` 缺失且 `ATTRIBUTION.md` 声称已保留）、**8 项 P2**（其中 3 项是用户可直接感知或照做会出错的事实问题：警告色类未定义导致“推断/存疑”同灰、构建完成后仍显示“已过期”而无解释、README 误写“其余导出格式走 `graphify_advanced`”）。P1 未关闭前不得公开发布或提交市场 PR；P2 建议不晚于 v0.1.0 同批修复。

| 级别 | 数量 | 含义 |
|---|---|---|
| P1 | 2 | 发布前必须关闭的硬门禁 |
| P2 | 8 | 应在 v0.1.0 修复（含 1 项 UI 缺陷、1 项 UI 清晰度/无障碍、4 项公开文档事实/打包、1 项内部文档外露、1 项市场文案超长） |
| P3 | 13 | 打磨项 / 低风险清理 |

---

## 2. 已验证的结论（亮点与核查依据）

### 2.1 UI：四态对比（截图）

| 状态 | 截图 | 观察 | 判断 |
|---|---|---|---|
| 空态 | `01-graphify-empty-state.jpg` | 头部 `Graphify` + 副标题；工作区下拉 + 路径输入 + 应用；项目/图谱文件/运行时三行元信息；居中空态（图标 + “这个项目还没有知识图谱” + 说明 + “开始构建”）；无图时不显示统计与导出工具条 | 清晰、无破版。小问题：头部与空态各有一个“开始构建”主按钮（P3-6）；页脚提示离空态块较远且左对齐（P3-6） |
| 有图 | `02-workbench-populated.jpg` | 5 个统计 tile：节点 1,615（脚注“版本 0.9.133”）/ 边 3,463 / 社区 93 / 图谱体积 1.3 MB / 置信度 99%；产物徽章“报告 / 交互图 / Wiki”全部点亮；`新鲜度: 已过期`；置信度 chips `已提取 99% (3430) · 推断 1% (34) · 存疑 0% (0)`；工具条 4 项；上帝节点 Top 10 与社区 Top 8 两栏等宽对齐 | 排版干净、数字对齐、无裁切；注意“已过期”颜色与解释（P2-2）以及“推断/存疑”同灰（P2-1） |
| 运行中 | `03-page-build-running.jpg` | 刷新/增量更新/全面抽取/构建索引全部禁用；主按钮变“正在执行…”；日志卡出现，胶囊“正在执行…” + `pre` 占位“正在执行…”；旧统计保留不闪空 | 状态反馈充分，无布局跳动；符合“保留旧数据 + 忙碌态”的预期 |
| 完成 | `04-page-build-complete.jpg` | 日志胶囊“完成”；边 3,463→3,465、社区 93→98、已提取 3,430→3,432（增量重抽 4 个变更文件：`Incremental: re-extracting 4 of 123 scanned files`）；日志区在首屏底部可滚动 | 数字变化与增量构建一致；但“完成”与“新鲜度: 已过期”同时出现，是本次最明显的理解障碍（P2-2） |

**数据一致性核对**：
- 02/03 与 04 的差异（边 +2、社区 +5、已提取 +2）与 04 日志的“增量重抽 4 个变更文件”一致，不是 bug。
- 04 的统计与当前仓库 `graphify-out/graph.json` 完全一致：1,615 节点 / 3,465 边 / 98 社区；置信度 = 边（EXTRACTED 3,431 + INFERRED 34）+ 节点（EXTRACTED 1）= 已提取 3,432 / 推断 34 / 存疑 0。`置信度 99%` = 3432/3466 取整。**注意**：chips 合计 3,466 比“边 3,465”多 1（多了那 1 个带置信度的节点），UI 未说明“置信度含边与节点”，容易被当成算错（P3-5）。
- 我按 `lib/freshness.js` 对当前仓库做了两次只读实测（评审期间 HEAD 前移，数值随提交变化）：① `308fe72` 时：`state=stale`，`reason="Git HEAD changed from 9eae562 to 308fe72 (branch switch or new commits)"`，`autoUpdateBlockReason="Changes include 7 non-code files (README.md, README.zh.md, verify/screenshots/00-original-session.jpg, ...) that cannot be incrementally refreshed. A full refresh is required to update the graph."`；② `ab6b187` 时：`reason="Git HEAD changed from 9eae562 to ab6b187 ..."`，`autoUpdateBlockReason="Changes include 12 non-code files (README.md, README.zh.md, assets/dsh-graphify-overview.png, ...) ..."`。这正是“刚构建完仍显示已过期”的来源：代码增量无法刷新非代码文件的新鲜度基线。详见 P2-2。

### 2.2 UI：静态可访问性/本地化/安全检查（通过项）

- **本地化**：zh 与 en 各 76 个键，集合完全一致；`t('...')` 字面量键全部有定义；动态键 `formatWiki/formatHtml/formatSvg/formatGraphml/formatObsidian` 均有定义；只有 `fresh/stale/unknown` 三个键未被使用（与 `freshness*` 重复，无害）。页面不硬编码中文/英文界面文案（`Graphify`、`GRAPH_REPORT.md`、`Wiki`、`SVG`、`GraphML`、`Obsidian`、`HTTP` 等专名除外）。
- **安全**：`client.js` 无 `dangerouslySetInnerHTML` / `innerHTML` / `outerHTML` / `eval(` / `new Function` / `document.write` / `srcDoc`；无 `http://`、`https://` 字符串；仅 `require('react')`；所有数据经 React 文本节点渲染；只有同源相对 fetch（`/graphify-workbench/...`）。
- **主题**：CSS 无 hex 颜色；仅引用 `--dsw-alias-*` 与 `--dsw-specific-sidebar-fill` 白名单 token（`test/client.test.ts` 有枚举校验），组件内 `<style>` 随卸载移除；`icon.svg` 是唯一自带色彩的美术资源。
- **语义与状态**：`section[aria-label]`、`aria-busy`、`role=alert`（状态错误/报告错误）、`role=status` 与 `aria-live=polite`（加载/日志）、`aria-expanded`（报告开关）、报告与日志 `pre` 的 `tabIndex=0`、输入/下拉的 `aria-label`、装饰性图标与圆点 `aria-hidden`、禁用按钮 `title` + `aria-label`（“打开交互图”缺 html 时）。加载态 spinner、刷新保留旧内容、错误重试、构建/导出失败日志态、卸载中止 `AbortController` + 丢弃迟到响应，均在代码中实现（对应 `docs/UI.md` §2.2/§2.4 的描述，基本一致）。
- **减少动效**：`@media (prefers-reduced-motion:reduce){.gwb-spinner{animation:none}}` 已实现；0.15s 的 hover 过渡保留（影响很小，不单列）。
- **键盘**：全部操作是原生 `button`/`select`/`input`/`a`；输入框 Enter = 应用；报告/日志可 Tab 聚焦滚动；无自绘不可达控件。焦点环问题见 P3-2。
- **响应式**：静态可见 900px 以下两栏单列、640px 以下路径行/工具条换行、下拉与输入占满行、notice 纵向排列；**未实拍验证**（见残余未验证项）。
- **空态/错误/缺 CLI 分支**：无图且 CLI 可用才显示空态；CLI 缺失时显示 `runtime.remediation` 代码块并隐藏空态按钮；`graphError` 警告保留重建能力；构建失败不清空旧图。逻辑完整。
- **图标与标题**：`icon.svg`（深色圆角底 + 蓝绿渐变连线 + 中心 hub + 三叶节点 + 顶部桥）与侧栏内联 `GraphifyGlyph` 同构；`role="img"` + `<title>`；无外链/脚本/事件属性；亮暗底均可靠。`assets/icon-180.png`（180×180，21 KB）与 SVG 一致，可作为市场卡片图标。页面标题 `Graphify` + 副标题“代码库知识图谱：节点、关系、社区与置信度，本地 AST 解析”事实、克制、无营销词；侧栏 `Graphify` 中英一致。

### 2.3 文档：核心声明核对（通过项）

| README 声明 | 核对结果 | 证据 |
|---|---|---|
| full 22 个工具 / compact 12 个 | ✅ | `test/build.test.ts:46`（注册 22 个）；`test/compact-mode.test.ts:38,52,65`（MCP 工具 11 / 18 个）+ `src/cli-tools.ts:446-451`（compact 只留 `graphify_build`，full 4 个 CLI 工具）= 12 / 22 |
| 13 个 MCP 工具清单；compact 6 个高频 MCP | ✅ | `src/tools.ts:722-736`；`test/compact-mode.test.ts:25-75` |
| `graphify_export` 8 种格式 | ✅ | `src/cli-ops.ts:90`；`src/cli-tools.ts:288-295` |
| `graphify_lookup` 7 个 action | ✅ | `src/cli-ops.ts:93` |
| `graphify_advanced` 25 个 action（含 global-*/hook-*/provider-*/cycle 等） | ✅ | `src/cli-ops.ts:96-121` |
| `/graphify`：status/build[code\|update\|full]/update/full 由 Host 处理，其余委托 CLI | ✅ | `src/commands.ts:107-148, 437-439` |
| `code`/`update` → `graphify update`；`full` → `graphify extract` | ✅ | `src/cli-ops.ts` 的 `runGraphifyBuild` |
| 配置默认值（toolMode=full、guard=soft/3、freshness=warn、autoIndex=off/20000/180000、web=true、autoProvision=false、graphifyVersion=0.9.133、timeoutMs=60000 等） | ✅ | `src/config.ts:159-190` |
| 版本与依赖：DSH `^0.4.0-rc.1`、Node ≥ 22.18、Graphify 0.9.133、Python 3.11.5–3.14 | ✅ | `package.json:56-59`；`src/server-process.ts:9`；本机 `graphifyy 0.9.133` 元数据 `Requires-Python: <3.15,>=3.11.5` |
| `uv tool install "graphifyy[mcp]==0.9.133"`、自动供给、`uv run --with graphifyy==<version>` | ✅ | `src/server-process.ts:116-117, 425-426, 488-495` |
| 无 API key 可建代码图；`full` 需要 LLM 后端 key；后端列表 | ✅ | `src/cli-ops.ts:2211`（DEEPSEEK/GEMINI/OPENAI/ANTHROPIC/MOONSHOT 等） |
| `graphify_advanced` 的 25 个 action 不含 export | ✅（因此 README 的“其余格式走 advanced”是错的，见 P2-3） | `src/cli-ops.ts:96-121` |
| 安装命令形态 `dsh plugin --profile <profile> add -w "<pkg>"` | ✅（`dsh plugin --help` 将参数原样转给 pnpm；DSH profile 目录是 workspace：`pnpm-workspace.yaml` 为 `packages: - .`，`-w` 生效） | `dsh plugin --help`；`%USERPROFILE%\.dsh\profiles\desktop\pnpm-workspace.yaml` |
| `github:lion231226/dsh-graphify-workbench` 源码安装可行 | ✅（`lib/` 已入库 42 个文件，无 prepare 构建依赖） | `git ls-files lib`；`package.json:28` |
| 工具只访问会话工作区（`allowExternalProjects` 除外） | ✅ | `src/tools.ts:91-113`；`src/cli-tools.ts:195-199` |
| 已在 Windows 11 + DSH 0.4.0-rc.1 验证 | ✅（实拍 + README 已说明范围；macOS/Linux 未验证） | `verify/screenshots/01–04` |
| `docs/DESIGN.md` | ✅ 无过时项：guard 只在图存在且 fresh 时触发（`src/guard.ts:31-35`）；构建路径映射正确；`lib/` 入库；市场条目计划与本地分支一致 | `src/guard.ts:31-35`；`src/cli-ops.ts`；`git ls-files lib` |
| `docs/UI.md` 的字典键清单（73 个）与 live 键（76−3 个未用键） | ✅ 一致 | `docs/UI.md:56`；`client.js:35-192` |
| `docs/UI.md` 的 fixture 探针数字（2.5 MB / 2778 节点 / 3446 边 / 292 社区） | ✅ | `test/fixtures/sample-project/graphify-out/graph.json` 2,534,032 B，解析为 2778/3446/292 |

### 2.4 许可/署名基础

- `LICENSE`（MIT，含 QuantumKuba / clrockrock / Jov3c 的“Portions copyright”）、`LICENSE-APACHE-2.0`（完整 Apache 2.0，与上游 `LICENSE` 同为 11,560 B）、`NOTICE`（4 个来源、URL、版权、上游 NOTICE 引用）、`skills/graphify/references/ATTRIBUTION.md`（改编说明与逐项修改清单）整体认真、可追溯；`NOTICE` 与 LICENSE 覆盖了三家 MIT 来源的版权行。
- 缺口见 P1-2（`LICENSE-MIT`）与 P3-13（GitHub 识别 / 历史措辞）。

---

## 3. 问题清单

### 3.1 P1 — 发布前必须修复（发布门禁）

| ID | 位置与证据 | 问题 | 建议 |
|---|---|---|---|
| **P1-1** | `README.md:41,49`、`README.zh.md:41,49`；`../_repos/awesome-dsh-plugin/data/plugins/lion231226__dsh-graphify-workbench.yml:5`（`tarball:`）；实测 2026-12-28 19:35：`gh api repos/lion231226/dsh-graphify-workbench/releases` 返回 `[]`；`HEAD https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.1.0/dsh-graphify-workbench-0.1.0.tgz` → **404**；`gh release list` 为空；`git tag` 为空。另：`gh repo view` 显示仓库 `createdAt=2026-12-28T11:21:42Z`。 | **安装 URL 与市场 tarball 当前不存在，且仓库未满 1 天。** README 的两条主安装指引（Release tarball、CLI `add -w`）与市场条目 `tarball` 都指向尚不存在的 v0.1.0 资产；awesome-dsh-plugin 的 CI 要求仓库创建满 1 天（本地贡献指南：`repo is at least 1 day old`）且 `tarball` 必须为 GitHub Release 托管的 `.tgz`。当前本地已有一个市场分支提交（`_repos/awesome-dsh-plugin`，分支 `add-dsh-graphify-workbench`，commit `337d8c1d`），但上游尚无该 PR（`gh pr list --author lion231226 --state open` → `[]`）。 | 发布顺序：① `pnpm run clean && pnpm run build && pnpm test` 后 `pnpm pack`，确认包内含 `lib/`、`client.js`、`assets/icon-180.png`、`locale/`、`skills/`、`docs/` 与许可文件；② 打 tag `v0.1.0` 并创建 GitHub Release，上传 `dsh-graphify-workbench-0.1.0.tgz`；③ 用 `HEAD` 验证 README 的 tarball URL 与市场条目 `tarball` 均 200，必要时在干净 profile 实装一次；④ 最早 **2026-12-29 19:21（+08:00）** 之后再提交市场 PR（或等 Submission gate 自动重跑），并保持 `icon` 指向的 `assets/icon-180.png`（已存在，实测 `raw.githubusercontent.com` 200）。若 v0.1.0 资产名调整，同步 README 与市场 YAML。 |
| **P1-2** | `skills/graphify/references/ATTRIBUTION.md:11`（“upstream `LICENSE` / `LICENSE-MIT` / `NOTICE` texts are retained in this repository at `LICENSE-APACHE-2.0` and `NOTICE`”）；`NOTICE:35-38` 引用的上游 NOTICE 明写 “The original MIT license text is retained in LICENSE-MIT.”；上游 `../_repos/graphify/` 根目录实有 `LICENSE-MIT`（1,089 B，`Copyright (c) 2026 Safi Shamsi`）；本仓库根目录只有 `LICENSE` 与 `LICENSE-APACHE-2.0`，`package.json:40-55` 的 `files` 也无 `LICENSE-MIT`。 | **上游 `LICENSE-MIT` 未随仓库/包分发，且 `ATTRIBUTION.md` 声称已保留。** 随仓库分发的 Graphify 技能与参考文档改编自上游；上游 NOTICE 明确“部分代码在 Apache 再许可前以 MIT 贡献，MIT 文本保留在 LICENSE-MIT”，MIT 条款要求随副本保留版权与许可声明。这是公开 v0.1.0 前的许可合规缺口，也削弱市场评审对 NOTICE 的信任。 | 从上游复制 `LICENSE-MIT` 到仓库根（原样 1,089 B）；在 `NOTICE` 的 Graphify 段落写“Apache-2.0；再许可前以 MIT 贡献的部分见 `LICENSE-MIT`”；在 `ATTRIBUTION.md` 与 README 的 Credits 中列出；把 `LICENSE-MIT` 加入 `package.json.files`。回归：`pnpm pack` 后 `tar -tzf` 应看到 `LICENSE-MIT`。 |

### 3.2 P2 — 应当修复（用户可见 / 会照做出错 / 公开文档事实）

| ID | 位置与证据 | 问题 | 建议 |
|---|---|---|---|
| **P2-1** | `client.js:231` 只定义了 `.gwb-ok{color:var(--gwb-success)}`；`.gwb-warn` 被 `client.js:507`（FreshnessBadge 的 stale 色调）与 `client.js:1005`（“推断”圆点）引用，`.gwb-off` 被 `client.js:495,507,1011` 引用，但 CSS 里**没有** `.gwb-warn` / `.gwb-off` 规则；`--gwb-idle`（`client.js:196`）定义后从未使用。截图 `02` 局部取色：`推断` 圆点 ≈ `#545557`，`存疑` 圆点 ≈ `#5F6062`（几乎同灰）；`新鲜度: 已过期` 圆点 ≈ `#060606`（继承 `.gwb-badge-on` 的 ink，而非 warn 琥珀色）；`已提取` 圆点正常绿色 ≈ `#19C360`。`04` 同样。 | **状态色类缺失：警告态/推断态没有颜色，“推断”与“存疑”无法用颜色区分，“已过期”的告警被缩成黑点。** 文字标签仍可读（“已过期”“推断 1%”），所以不是数据错误，但状态 chips 的低对比/同色正是评审要查的视觉缺陷。 | 在 CSS 中补：`.gwb-warn{color:var(--gwb-warn)}`、`.gwb-off{color:var(--gwb-idle)}`（这样 `--gwb-idle` 才真正被使用；`--gwb-error` 已用于 `.gwb-notice-error` / `.gwb-phase-failed`）。修后在亮/暗主题复验：stale 与 inferred 圆点为 warn token，ambiguous 与缺失产物圆点为 idle token；重拍 `02`/`04` 替换现有截图。补一条静态断言（CSS 引用的 `gwb-*` 类必须已定义）防止回归。 |
| **P2-2** | `client.js:505-521`（FreshnessBadge 只用 `freshness.reason` 与 `changedFilesCount` 拼 `title`）；`client.js:991`（只传 freshness）；`src/web-routes.ts:630`（把 `checkGraphFreshness` 结果整体放进 status）；`src/types.ts:207-212` 已有 `autoUpdateEligible`/`autoUpdateBlockReason`；`src/freshness.ts:1399` 生成“Changes include N non-code files (…) … A full refresh is required…”；`src/status.ts:206-207` 已在 CLI 输出 `Auto-Update Blocked: …`。当前仓库实测 freshness 见 §2.1。截图 `04`：日志“完成” + `新鲜度: 已过期` 同屏。 | **刚构建完仍显示“已过期”，唯一解释是一个不可聚焦、触屏不可见的英文 `title`，且这个解释本身没有说明“非代码文件 / 需要全面抽取”。** 现有 `autoUpdateBlockReason`（“Changes include N non-code files … A full refresh is required…”，评审时 N=7→12）已经算出来了，但 UI 完全没用；`changedFilesSample` 也没用；当前 HEAD-changed 分支还没有 `changedFilesCount`。Web 工作台的用户看到“完成 + 已过期”会以为构建失败或按钮无效；`graphify_status` 的模型/CLI 用户反而能看到完整原因。 | ① 把原因结构化并本地化：服务端在 freshness/status 增加 `blockedChangesCount`、`blockedChangesSample`（或直接复用 `autoUpdateBlockReason` 并加结构化字段），UI 在 badges 下方内联一条提示（stale 时）：zh “已过期：{n} 个非代码文件在索引后有变更（{sample} 等）。代码增量更新无法刷新它们，需运行“全面抽取”重建基线（需要 LLM 后端 Key）。” / en “Stale: {n} non-code files changed since indexing ({sample}, …). Incremental code updates cannot refresh them; run Full extract to rebuild the baseline (needs an LLM backend key).”；若 `autoUpdateEligible === true` 则换成“代码变更，可用增量更新刷新”。② 把说明同时写入 badge 的 `aria-describedby`/可聚焦元素，不再只靠 `title`。③ 构建成功后的日志/提示明确“代码图已更新，新鲜度基线仍受非代码文件影响”。不建议在 UI 里硬解析英文 `reason`。 |
| **P2-3** | `README.md:99`（“`graphify_export` tool, or `graphify_advanced` for the remaining formats”）；`README.zh.md:82`（“其余格式走 `graphify_advanced`”）；对照 `src/cli-ops.ts:90`（`EXPORT_FORMATS` 8 种全部由 `graphify_export` 支持）、`src/cli-tools.ts:288-295`（`graphify_export` 的 enum 含 8 种）、`src/cli-ops.ts:96-121`（`ADVANCED_ACTIONS` 无任何 export）。 | **公开 README 的功能说明错误**：照文档调用 `graphify_advanced` 做 `callflow-html/neo4j/falkordb` 导出会得到 “Unknown advanced action”。页面下拉只提供 5 种（`client.js:32`）是合理的；README 的“其余格式走 advanced”是旧设计残留。 | 中英同步改为：“`graphify_export` 支持 `html / svg / graphml / obsidian / wiki / callflow-html / neo4j / falkordb`；`/graphify export <format>` 走同一实现；Web 页面下拉提供前 5 种（`wiki/html/svg/graphml/obsidian`）。”同时核对 README 其它“Using it”措辞。 |
| **P2-4** | `README.md:114`（“The plugin never edits your source; Graphify writes under `graphify-out/`.”）；`README.zh.md:97`（“插件不改源码；Graphify 只写 `graphify-out/`。”）；对照 `src/cli-ops.ts:1296-1474`：`global-add/remove`、`provider-add/remove` 透传 Graphify 全局状态（`~/.graphify` 一侧），`hook-install` 写 `.git/hooks`，`clone-repo` 省略 `out` 时用 `~/.graphify/repos` 缓存（`:1356-1362` 注释明说）；`src/server-process.ts:488-495`：`autoProvision` 执行 `uv tool install`；`add-url` 会联网抓取 URL 到项目 `./raw`（不在 `graphify-out/` 下；`src/cli-tools.ts:393` 的工具描述自述）。 | **安全/限制声明过宽**，会误导用户以为只有项目内 `graphify-out/` 会被写。`graphify_advanced` 的名称与动作清单里就列了 git hooks、全局图、provider，`autoProvision` 还会装工具，因此“只写 graphify-out/”不成立。 | 改为精确表述，中英同步： “插件本身不修改源码；构建/导出/查询的项目产物只写 `<project>/graphify-out/`。`graphify_advanced` 的 `hook-*` 会写项目 `.git/hooks`，`global-*`/`provider-*` 写 Graphify 全局目录（`~/.graphify`），`clone-repo` 未给 `out` 时用 `~/.graphify/repos` 缓存；`autoProvision: true` 会执行 `uv tool install` 写 uv tool 目录；`add-url` 把抓取内容写到项目 `./raw`。其余动作用 `out`/`dir` 等参数并校验在项目根内。” |
| **P2-5** | `README.md:106,110`、`README.zh.md:89,93` 新增截图引用 `verify/screenshots/*.jpg`；`screenshots.json:2-4` 同；`package.json:40-55` 的 `files` 无 `verify`（也无 `screenshots.json`）；`docs/UI.md:63` 自己说明 “`meta.detail` 省略 → 详情页回退包 README”。 | **新增截图未随包分发**：GitHub 页面能显示；但安装后的包（tarball / `github:` 安装）里 README 引用的 `verify/screenshots/...` 不存在。按团队自己的 `docs/UI.md:63`，插件详情页回退包内 README，则详情页图片会裂。`screenshots.json` 供市场从仓库读取，不在包内无妨。 | 把 3 张截图复制到 `assets/screenshots/`（`assets` 已在 `files`），README 中英与 `screenshots.json` 改为 `assets/screenshots/...`；同时更新 `docs/UI.md` 截图位置说明。回归：`pnpm pack` 后解包检查 README 中每个图片相对路径存在。 |
| **P2-6** | `docs/CONTRACTS.md` 是内部团队契约，但 `package.json:48` 把 `docs` 整体打进包，`README.md:130` / `README.zh.md:113` 把它作为“模块地图 / module map”链接。内部/过时内容：`:9-16` 本机绝对路径与 `..\_repos\...`；`:20-29` 负责人/写域表；`:22` `tsdown.config.ts`（不存在，构建是 `tsc`）；`:23` “delete `src/web-client.ts`, `src/web-command.ts`”、“`test/web-client.test.ts`”（均已不存在）；`:24` `python/**`（目录不存在）+ “(only via host-dev? — see task)” 未决备注；`:29` “Node 24 runs `.ts` natively”（`engines.node` 为 ≥22.18）；`:71-76` 路由注释漏了 `GET /api/workspaces`（`docs/UI.md:78` 与 `src/web-routes.ts:805` 都有）。 | **公开包/README 链接到内部团队契约**：外部读者（含市场评审）会看到本机路径、写域/负责人分工和未决备注；同时其中多条已过时，作为“模块地图”不可信。英文 README 读者还被引到一份中文内部文档。 | 推荐：把公开“模块地图”改为新的 `docs/ARCHITECTURE.md`（模块职责 + 数据流 + 关键契约，中英或英文摘要），`README.md:130`/`README.zh.md:113` 改链；把 `docs/CONTRACTS.md` 移出公开包（或改写为纯技术契约并删除本机路径/写域/过时项）。最低限度按上述行号逐条修正，并在 README 中标注 `docs/UI.md` 为中文文档。 |
| **P2-7** | `docs/UI.md:149`（“**尚未在真实 profile 的 Web GUI 中挂载验收**（…由 Lead 安装后完成）”）；`docs/UI.md:179`（“未验证项：真实 DSH 0.4.0-rc.1 Web GUI 安装后的槽位渲染、语言切换、浅/深主题观感，以及 graph.html …”）。事实：`verify/screenshots/01–04` 已是真实 DSH Desktop 0.4.0-rc.1 截图（README 截图章节也如此宣称）。另 `docs/UI.md:30` “首次加载**并行**读取 `GET /api/workspaces`” 不准确：代码先完成 workspaces 拉取并 `setBooted(true)` 后才发起 status（`client.js:568-597, 604-636`），不是并行。 | **验收状态章节已过时且自相矛盾**：文档说未挂载，README/截图说真实宿主实拍；`docs/UI.md` 随包发布并被 README 引用。 | 改写 `:149` 为：“2026-12-28 已在 DSH Desktop 0.4.0-rc.1 真实宿主完成浅色/中文/1638×1042 的视觉验收（`verify/screenshots/01–04`：空态、有图、运行中、构建完成）；深色主题、英文界面、≤900px/≤640px 响应式与 graph.html 在 CSP sandbox 下的 vis-network 交互仍待验证。”；`179` 删去已完成的槽位渲染/截图项，只保留剩余未验证项；`:30` 改为“先读取 `GET /api/workspaces`，确定初始项目后再请求 status”。 |
| **P2-8** | `../_repos/awesome-dsh-plugin/data/plugins/lion231226__dsh-graphify-workbench.yml:7-8`：当前 EN **363 字符**、ZH **192 字符**；本任务约定 ≤200 / ≤80 字符。awesome 的自动检查不设长度上限（人工评审只核准确性与分类），因此不是 CI 失败，但不符合本次发布文案规格且偏长。另现有 `icon` 已可访问（`assets/icon-180.png` 200），`tarball` 仍 404（见 P1-1），PR 尚未开。 | **市场条目文案超长**，且与 P1-1 的 tarball 缺资产叠加；文案里 “22 graphify_* tools” 等声明本身经核对属实。 | 用 §4.1 的 EN（195 字符）/ ZH（79 字符）替换现有 `description.en/zh`；保留 `category: tools`、现有 `icon`、`tarball`（待 Release 后生效）。注意 EN 含 `DSH: `（冒号+空格），YAML 必须保持单引号包裹。 |

### 3.3 P3 — 打磨项（低风险、可随下次迭代）

| ID | 位置与证据 | 发现 | 建议 |
|---|---|---|---|
| **P3-1** | `client.js:491-498`（ArtifactBadge） | 产物“有/无”只靠 `●/○` 圆点（`aria-hidden`）+ 边框/文字色，读屏只读到“报告 / 交互图 / Wiki”，无法得知是否存在；`title` 也没有。 | 给 badge 加 `title` + `aria-label`（如 “报告：已生成 / 未生成”），或加 `role="img"`；en/zh 各加两个键。 |
| **P3-2** | `client.js:217-218`（`.gwb-input{outline:none}`，`:focus` 仅改 `border-color`）；对照 `client.js:213-215`（select 用 `:focus-visible` + 2px outline） | 输入框键盘焦点只有 0.5px 边框色变化，弱于 select，且不一致。 | 改为 `.gwb-input:focus-visible{outline:2px solid var(--gwb-brand);outline-offset:1px;border-color:var(--gwb-brand)}`，保留 `:focus` 的边框变化作为鼠标态。 |
| **P3-3** | `client.js:993-995`（`aria-label` 放在无 `role` 的普通 `div`） | 多数读屏不把普通 `div` 的 `aria-label` 当组名播报；三组 chip 缺“置信度构成”上下文。 | 加 `role="group"`（或 `role="list"` + 子项 `role="listitem"`）。 |
| **P3-4** | `client.js:207`（`.gwb-btn[disabled]{pointer-events:none}`）与 `client.js:1024-1033, 1036-1045`（缺 html/报告时禁用并靠 `title` 解释） | 禁用按钮不接收指针事件，`title` 提示（`htmlMissing` / `reportMissing`）在桌面浏览器通常不会弹出；“打开交互图”禁用态的唯一可见解释因此不可达（`aria-label` 只帮读屏）。 | 不禁用 `pointer-events`：用 `aria-disabled="true"` + 点击时忽略（或 `cursor:not-allowed`），让 `title` 可达；更稳妥是把原因渲染成按钮旁的短提示/`aria-describedby`。 |
| **P3-5** | `client.js:979-984`（tile 脚注计数）与 `993-1014`（chips 计数）；`client.js:971-975`（“版本 0.9.133”在“节点”tile 下）；`src/web-routes.ts:533-545`（置信度合计 = 边 + 节点） | ① 同一组“已提取/推断/存疑”计数在 tile 脚注与 chips 重复出现，浪费空间；② 置信度口径含“边 + 节点”，当前仓库合计 3,466 而边 3,465，未说明易被当成算错；③ “版本 0.9.133”放在节点数下方，易读成节点版本（实为图谱 graphify 版本）。 | 去掉 tile 脚注（或只留一处），chips 标题改为“置信度构成（边 + 节点）”/“Confidence mix (edges + nodes)”；“版本”移到元信息行或改标签“图谱版本”。 |
| **P3-6** | `client.js:833-843`（header 主按钮无图时也是“开始构建”）与 `1167-1176`（空态内“开始构建”）；`1159-1178`（空态居中）与 `1234`（页脚提示左对齐） | 空态出现两个同名主 CTA；页脚提示在空态下落在约 300px 之外且左对齐，像孤立文本。 | 无图时 header 的 code 按钮可隐藏或降级为次要（`增量更新` 已禁用）；空态下把 `languageNote` 收进空态块内部或紧跟其下居中。 |
| **P3-7** | `client.js:201,225,239,248,254`（`font-weight:600`）；`02`/`04` 的 11px “完成”/“已过期”胶囊 | 按 `dsh-client-ui-ux` 的视觉基线，功能 CSS 字重应 ≤500（用字号/墨色强调）；当前标题/数值/卡片标题用 600。另 11px 绿色“完成”胶囊在截图中偏浅（取样约 `#59AB7B` 白底；JPEG 采样，真实 token 可能略深），建议按字号核对对比度。 | 可选对齐：h1/tile-value/card h2 改 500（tile 数值可 22px/500）；状态胶囊改走宿主语义状态样式（或核验 success token 对比度 ≥4.5:1）。属风格/可读性打磨，不构成功能缺陷。 |
| **P3-8** | `README.md:54-76`、`README.zh.md:54-76`；对照 `src/config.ts:159-190` | 配置表漏了 4 个顶层键（`autoDetect`、`toolPrefix`、`reconnect`）与子键 `freshness.updateTimeoutMs`（`cliArgs` 已随 `cliCommand` 列出）。尤其 `toolPrefix` 会改变模型看到的工具名（默认 `graphify_`）。 | 在表里补一行或折叠段：`autoDetect`（true）、`toolPrefix`（`graphify_`）、`freshness.updateTimeoutMs`（120000）、`reconnect.enabled/initialDelayMs/maxDelayMs/maxAttempts`（true/500/30000/10）。 |
| **P3-9** | `README.md:52`、`README.zh.md:52`；`client.js:54,134,842` | 首次使用文案让用户点“构建索引 / Build index”，但无图时页面上的按钮是“开始构建 / Build now”（有图时 header 才叫“构建索引 / Build index”）。 | 改为“点页面上的**开始构建**（Build now）”。 |
| **P3-10** | `README.md:115`、`README.zh.md:98`；对照 `src/web-routes.ts:14-16, 242-246, 271-275, 289-300`；`docs/UI.md:136-141` | README 说 Web 路由“只接受已注册工作区（及其内部目录）”，漏了 `config.cwd` 与 `process.cwd()` 也是允许根（README 自己的 `cwd` 配置会扩大范围；可读范围仍限于各根下固定 `graphify-out` 产物）。 | README 安全段补：“（以及配置的 `cwd` 与 DSH 进程的当前目录）”，与 `docs/UI.md` 对齐。 |
| **P3-11** | `graphify-out/graph.html:6`（`<script src="https://unpkg.com/vis-network@9.1.6/...">`）；`docs/UI.md:144` 已披露；README 安全段（`README.md:112-118`、`README.zh.md:95-101`）未提 | 打开交互图会从 `unpkg.com` 加载 vis-network（上游产物），离线环境下交互图可能不可渲染；README 未提示，只写在 `docs/UI.md`。 | 在 README 的 Security / Data & network 段补一句：交互图由上游 `graph.html` 生成，会在浏览器请求 `unpkg.com` 的 `vis-network`；路由以 sandbox CSP 返回（不透明源），离线时可看报告/Wiki 或改用 SVG/GraphML 等导出。可用 §4.3 的块。 |
| **P3-12** | `src/config.ts:66-67` | 过时注释：“`full`: … all 10 native tools, doctor, and escape hatches”、“`compact`: … focused 6-tool surface”。实际 full 22 / compact 12（`test/build.test.ts:46`、`test/compact-mode.test.ts:38,65`、`src/cli-tools.ts:446-451`）。 | 更新为：“full：22 个工具（13 MCP + 5 插件自有 + 4 CLI）；compact：12 个（6 MCP + 5 插件自有 + `graphify_build`）”。 |
| **P3-13** | `LICENSE`（21 行）；`gh repo view --json licenseInfo` → `key: "other", name: "Other"`；`NOTICE:12-13`（“Original license retained in this repository's contribution history”）；`git show 06b37b2:LICENSE` 实际是 `Copyright (c) 2026 DeepSeek` | ① 由于 LICENSE 里混入“Portions copyright …”行，GitHub 许可识别为 **Other** 而不是 MIT，市场/仓库页会显示非标准许可；② NOTICE 称 QuantumKuba 原始许可“保留在贡献历史中”，但基线提交的 LICENSE 版权行写的是 DeepSeek，并未保留 QuantumKuba 的原始版权声明（现版权行仅在当前 LICENSE 与 NOTICE 中）。 | ① LICENSE 只保留标准 MIT 正文 + `Copyright (c) 2026 dsh-graphify-workbench contributors`，把三行 “Portions copyright …” 移入 NOTICE（MIT 正文仍随 LICENSE 分发，各来源版权与条款在 NOTICE 列明）；② NOTICE:12-13 改为 “MIT terms apply; QuantumKuba's copyright notice is recorded here and in LICENSE.”，不再声称历史文件保留。改后复跑 `gh repo view --json licenseInfo` 确认变为 MIT。 |

---

## 4. 市场就绪建议（awesome-dsh-plugin）

### 4.1 条目与文案（可直接复制）

本地镜像已准备好的条目：`../_repos/awesome-dsh-plugin/data/plugins/lion231226__dsh-graphify-workbench.yml`（分支 `add-dsh-graphify-workbench`，commit `337d8c1d`；尚未开 PR）。`category: tools` 贴合（同类 `clrockrock/dsh-graphify`、`QuantumKuba/dsh-graphify-plugin` 也在 `tools`）；`icon` 指向的 `assets/icon-180.png` 已存在且 URL 200；`tarball` 待 v0.1.0 Release 创建后生效（见 P1-1）。

**英文一句话（195 字符，单句，句号结尾，无夸张词）**：

```
Graphify knowledge-graph workbench for DSH: 22 tools, /graphify, a sidebar page, read-first guard and optional auto-index; code builds locally, full extraction needs a model key and the graphify CLI.
```

**中文一句话（79 字符，句号结尾）**：

```
Graphify 知识图谱工作台：22 个工具、/graphify、侧栏页面、先查图守卫与可选自动索引；需 graphify CLI，完整抽取需模型 Key。
```

> 说明：EN 含 `DSH: `（冒号+空格），写进 YAML 时必须保持单引号；ZH 用全角冒号。`22 个工具` 指默认 `toolMode: full`（`compact` 为 12 个，README 配置表已说明）。完整可粘贴的条目（替换现有 `description` 两行即可；若未发 Release，先不要提交 PR）：

```yaml
url: https://github.com/lion231226/dsh-graphify-workbench
name: lion231226/dsh-graphify-workbench
category: tools
icon: https://raw.githubusercontent.com/lion231226/dsh-graphify-workbench/main/assets/icon-180.png
tarball: https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.1.0/dsh-graphify-workbench-0.1.0.tgz
description:
  en: 'Graphify knowledge-graph workbench for DSH: 22 tools, /graphify, a sidebar page, read-first guard and optional auto-index; code builds locally, full extraction needs a model key and the graphify CLI.'
  zh: 'Graphify 知识图谱工作台：22 个工具、/graphify、侧栏页面、先查图守卫与可选自动索引；需 graphify CLI，完整抽取需模型 Key。'
```

**与已收录同类条目的区分**（评审可能核对重复度）：`clrockrock/dsh-graphify`（7 个工具 + 页面）与 `QuantumKuba/dsh-graphify-plugin`（10 个工具）已在列表中；本条应突出“22 工具 / 紧凑 12 / 侧栏工作台 / 先查图守卫 / 可选自动索引 / DSH 适配技能 / 新鲜度与告警说明”。上述文案已覆盖 22 工具、`/graphify`、侧栏页面、守卫、自动索引、本地代码构建、模型 Key 与 CLI 前置。

### 4.2 GitHub topics（3–6 个）

仓库**当前已设置**且全部合适，保持即可（`dsh-plugin` 是 awesome 列表要求的必备 topic）：

```
dsh-plugin
dsh
deepseek-harness
graphify
knowledge-graph
code-intelligence
```

### 4.3 发布前建议补进 README 的块（精确可粘贴）

**① 截图章节：已在 `ab6b187` 加入（`README.md:102-110`、`README.zh.md:85-93`），保留；但先按 P2-5 把图片移到 `assets/screenshots/` 并同步 `screenshots.json`，再重拍（P2-1/P2-2 修复后）替换 `02`/`04`。**

**② Quickstart（放在 Install 之后或之前，4 行内让新用户跑通；与 UI 实际标签一致）**

English:

```markdown
## Quickstart

1. Install the Graphify engine: `uv tool install "graphifyy[mcp]==0.9.133"`
2. Install this plugin: `dsh plugin --profile <profile> add -w "https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.1.0/dsh-graphify-workbench-0.1.0.tgz"`
3. In a session, run `/graphify build code`, or open **Graphify** in the sidebar and click **Build now**.
```

中文：

```markdown
## 快速开始

1. 安装 Graphify 引擎：`uv tool install "graphifyy[mcp]==0.9.133"`
2. 安装本插件：`dsh plugin --profile <profile> add -w "https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.1.0/dsh-graphify-workbench-0.1.0.tgz"`
3. 在会话里运行 `/graphify build code`，或打开侧栏 **Graphify** 点 **开始构建**。
```

**③ 数据与网络（补足 P3-11 的披露；放在 Security and limits / 安全与限制 内）**

English:

```markdown
- Opening the interactive graph loads `vis-network` from `unpkg.com` (upstream `graph.html`); the route serves it with a sandbox CSP, so it cannot read DSH data, but it does make an outbound request. Offline, the interactive graph may not render; the report, Wiki, SVG and GraphML exports remain local.
```

中文：

```markdown
- 打开交互图时，上游 `graph.html` 会从 `unpkg.com` 加载 `vis-network`；路由以 sandbox CSP 返回（无法读取 DSH 数据），但仍会产生一次外发请求；离线时交互图可能无法渲染，报告、Wiki、SVG、GraphML 导出不受影响。
```

**④ Verified on / 验证环境（可选，但对市场评审友好；只写实际验证过的范围）**

```markdown
## Verified on

| Component | Tested |
| --- | --- |
| DSH Desktop 0.4.0-rc.1 (Windows 11) | sidebar slot, workbench page, build/update, real screenshots |
| graphifyy 0.9.133 | code build, incremental update, wiki export, `graph.html` artifact |
| Not yet verified | macOS / Linux, dark theme, English UI, ≤900px layouts, interactive graph inside the CSP sandbox |
```

中文对照：

```markdown
## 验证环境

| 组件 | 已验证 |
| --- | --- |
| DSH Desktop 0.4.0-rc.1（Windows 11） | 侧栏槽位、工作台页面、构建/增量更新、真实截图 |
| graphifyy 0.9.133 | 代码建图、增量更新、Wiki 导出、`graph.html` 产物 |
| 尚未验证 | macOS / Linux、深色主题、英文界面、≤900px 布局、CSP sandbox 下的交互图 |
```

### 4.4 发布前检查单（建议顺序）

1. 修复 P2-1、P2-2（UI）→ 重拍 `02`/`04`（确认 stale/inferred 圆点着色、内有“已过期”原因说明）。
2. 修复 P2-3、P2-4、P3-8、P3-9、P3-10、P3-11（README 事实/安全/配置），补 Quickstart 与 Data & network 块。
3. 修复 P2-5（截图移入 `assets/screenshots/`，README + `screenshots.json` 同步）；修 P2-6、P2-7（docs）；修 P1-2（`LICENSE-MIT`）与 P3-13（LICENSE/NOTICE）。
4. `pnpm run typecheck && pnpm run build && pnpm test`；`pnpm pack` 解包核对 `README` 图片、`LICENSE-MIT`、`icon-180.png`、`lib/`、`skills/`、`docs/`。
5. 打 `v0.1.0` tag 并创建 GitHub Release，上传 tarball；`HEAD` 验证 README 与市场 YAML 的两个 URL 均 200。
6. 用 §4.1 的短文案更新市场条目；等仓库满 1 天（**2026-12-29 19:21 +08 之后**）向 awesome-dsh-plugin 提交 PR；观察 Submission gate。
7. PR 前再跑一次 `gh api repos/lion231226/dsh-graphify-workbench/releases`、`gh repo view --json licenseInfo,repositoryTopics` 确认状态。

---

## 5. 残余未验证项与建议复验

- **深色主题**：CSS 全部走 token，静态看应成立，但 `--gwb-warn`/`.gwb-warn` 修复后必须在亮/暗两套主题确认圆点与胶囊对比度；本报告只看到浅色截图。
- **英文界面**：zh/en 键 100% 对齐，但英文更长的文案（如 “Full extract”“God nodes (most connected)”“Open interactive graph”）在 1638px 下未实拍；`gwb-tile-foot` 的英文脚注（`extracted 3430 · inferred 34 · ambiguous 0`）可能被 `text-overflow: ellipsis` 截断（仅 `title` 可见），建议用英文实拍确认或允许脚注换行。
- **响应式**：≤900px / ≤640px 只有静态 CSS 与 `docs/UI.md` 的描述，未实拍；修复后顺带复验 900/640 边界不出现横向滚动与按钮溢出。
- **`graph.html` 交互**：`graphify-out/graph.html:6` 从 `unpkg.com` 加载 `vis-network`；路由以 `sandbox allow-scripts allow-popups allow-downloads allow-forms` 返回（`docs/UI.md:144`）。该页面在 CSP sandbox 下能否正常渲染/交互未实拍验证（本机 Web GUI 未带凭据 401），建议发布前手动点一次“打开交互图”。
- **真实工具调用 / 安装重载**：本次只读，未在真实 profile 重新安装、未调用 `graphify_build`/`graphify_lookup` 等；相关结论以现有测试（`test/build.test.ts`、`test/compact-mode.test.ts`、`test/client.test.ts`、`test/web-routes.test.ts`）与源码为准，未见测试执行结果（除 Lead 已提交的 CI 状态外未复跑）。
- **`docs/UI.md:178` 的 CLI 探针数字**（5 节点/7 边/2 社区）为历史实测记录，本次未复跑；fixture 数字（2778/3446/292，2.5 MB）已复核一致。

---

## 6. 证据索引（便于复核）

| 主题 | 关键位置 |
|---|---|
| 警告/推断色缺失 | `client.js:196,231,495,507,1005,1011`；截图 `02`（推断≈#545557、存疑≈#5F6062、已过期点≈#060606）、`04` |
| 新鲜度解释缺失 | `client.js:505-521`；`src/freshness.ts:736-741, 1399`；`src/status.ts:206-207`；`src/types.ts:207-212`；`src/web-routes.ts:630`；实测 `state=stale`、`autoUpdateBlockReason` 文案；截图 `04` |
| 导出声明错误 | `README.md:99`、`README.zh.md:82`；`src/cli-ops.ts:90,96-121`；`src/cli-tools.ts:288-295` |
| 写路径声明过宽 | `README.md:114`、`README.zh.md:97`；`src/cli-ops.ts:1296-1474`；`src/server-process.ts:488-495` |
| 截图打包 | `README.md:106,110`、`README.zh.md:89,93`、`screenshots.json`；`package.json:40-55`；`docs/UI.md:63` |
| 内部契约外露/过时 | `docs/CONTRACTS.md:9-16,20-29,71-76,86`；`README.md:130`、`README.zh.md:113` |
| 验收状态过时 | `docs/UI.md:30,149,179`；`verify/screenshots/01–04` |
| 许可/署名 | `LICENSE`；`NOTICE:12-13,35-38`；`LICENSE-APACHE-2.0`；`skills/graphify/references/ATTRIBUTION.md:11`；上游 `../_repos/graphify/LICENSE-MIT`；`gh repo view --json licenseInfo` → `other` |
| 市场条目 | `../_repos/awesome-dsh-plugin/data/plugins/lion231226__dsh-graphify-workbench.yml`；`../_repos/awesome-dsh-plugin/contributing.md`（仓库年龄、tarball、icon、screenshots.json 规则） |
| 计数/配置核对 | `test/build.test.ts:46`；`test/compact-mode.test.ts:38,65`；`src/cli-tools.ts:446-451`；`src/config.ts:159-190`；`package.json:56-59` |

---

*本报告为只读评审产物；除本文件外未改动仓库、profile、桌面端、市场镜像或任何其它文件。*

---

# Addendum — 复核记录（检查点 `f3587303`，2026-12-28 19:48–19:52 +08:00）

> **只读复核；追加于原文之后，原文未改一字。** 评审对象：新检查点 `f3587303ff898a6afbec7726a5c21d9e3b699d5d`（父提交 `dcecb4b` 为运行时/文档修复，`f358730` 仅新增重拍截图、`screenshots.json` 与 README 引用更新）。工作树复核时 clean；`HEAD` 与 `origin/main` 均为 `f358730`。核对方式：通读 `ab6b187..f358730` 全量 diff；逐项读实际文件；查看新截图并局部取色；复核 `assets/screenshots` 与 README 引用；只读查询 GitHub Release / CI run / 许可 / 市场分支状态。未重跑测试（verifier 在做），但读取了 `f358730` 的 CI 运行日志（run `52288510779`）；未改 profile/桌面端/市场镜像；仅向本文件追加本 Addendum。

## A1. 复核结论

**通过（有建议）—— 维持。** 上一轮的 **P1-2 与 P2-1…P2-8 全部关闭**；新发现 **1 项 P2（P2-9，测试数写错）** 需在打 tag/发布前一行修正；**P1-1 仍为 open**，性质是发布步骤（Release/tarball 尚未创建、PR 未开、仓库 1 天年龄门禁未到），不是内容缺陷。旧 P3 中 4 项仍 open（不阻塞发布），另有 2 项新 P3（`docs/CONTRACTS.md:109` 引用了不存在的 `verify/VERIFICATION.md`；README Quickstart 与 Requirements 的 extras 安装命令不一致）。

| 项 | 复核后状态 |
|---|---|
| P1-1 Release/tarball/PR | **open（发布步骤）**——19:51 实测 `releases=0`、README 的 tarball HEAD 404、open PR=0 |
| P1-2 `LICENSE-MIT` | **关闭** |
| P2-1 状态色类 | **关闭** |
| P2-2 “已过期”解释 | **关闭** |
| P2-3 README 导出说明 | **关闭** |
| P2-4 README 写路径/安全声明 | **关闭** |
| P2-5 截图打包 | **关闭** |
| P2-6 `docs/CONTRACTS.md` | **关闭**（残留 1 处 P3-14） |
| P2-7 `docs/UI.md` 验收状态 | **关闭** |
| P2-8 市场文案 | **关闭（内容）；PR 待 Release 后开（外部顺序）** |
| **P2-9（新）** README/CONTRACTS 测试数 354 | **open**——CI 实测 364 tests / 359 pass / 5 skipped / 0 fail |
| 旧 P3-4 / P3-5 / P3-6 / P3-7 | 仍 open（不阻塞 v0.1.0） |
| 新 P3-14 / P3-15 | open（文档 nit，可随 P2-9 一并修） |

## A2. 逐项复核（证据）

| 项 | 结论与证据 |
|---|---|
| **P2-1** 状态色类 | **关闭。** `client.js:245` `.gwb-warn{color:var(--gwb-warn)}`、`:246` `.gwb-off{color:var(--gwb-idle)}`；`test/client.test.ts:433-438` 静态断言 `.gwb-ok/.gwb-warn/.gwb-off` 必须有规则。只读脚本复核：CSS 引用到的 `gwb-*` 类 0 个未定义；无 hex；无危险 HTML/外链。新截图 `assets/screenshots/workbench-populated.jpg` 取色：`已提取` 圆点 ≈ `#1DC25C`（绿）、`推断` ≈ `#FFA400`（琥珀）、`新鲜度: 已过期` 圆点 ≈ `#FD9903`（琥珀）、`存疑` 圆点无彩度（灰）——四者已可区分，告警不再被缩成黑点；`04` 完成截图同样。 |
| **P2-2** “已过期”解释 | **关闭。** `client.js:548-565` 新增 `FreshnessNote`（仅 `state==='stale'` 渲染；`autoUpdate.kind==='eligible'` → “可用增量更新”；`requires-full-refresh` → 带 `unsupportedCount` 的“N 个非代码文件…”；否则通用提示）；zh/en 各加 6 个键（`client.js:81-84,167-170`；总键 76→82，82/82 对齐，字面 `t()` 键 0 缺失）；`:1035` 插在 badges 与 chips 之间；`role="status"` + `aria-live="polite"`。服务端 `src/web-routes.ts:578-625` `freshnessWithEligibility` 在 stale 时附 `freshness.autoUpdate`（`kind/eligible/changedCount/unsupportedCount/unsupportedSample/reason`），`:695` 接入 status；`freshness.ts:1394-1404` 的 `unsupportedSources` 即非 safe-code 变更，`unsupportedCount` 语义与“非代码文件”一致；`test/web-routes.test.ts` 新增结构化 `autoUpdate` 用例。**截图核验**：`workbench-populated.jpg` 内联“已过期：22 个非代码文件在索引后发生变更，代码增量更新无法刷新它们；请运行“全面抽取”重建基线（需要 LLM 后端与 API Key）。”；`workbench-build-complete.jpg` 日志“完成”+ 内联“24 个非代码文件…”；两者不再自相矛盾。`docs/UI.md:131` 与 `docs/CONTRACTS.md:86` 同步。`unknown`/`unsupported-target` 走通用提示（可接受的下限；不改判缺陷）。 |
| **P2-3** 导出说明 | **关闭。** `README.md:110` / `README.zh.md:93` 改为“`graphify_export` 支持全部 8 种格式；`/graphify export <format>` 同一实现；页面下拉提供 5 种”；与 `src/cli-ops.ts:105`（8 种）及 `ADVANCED_ACTIONS` 无 export 一致。 |
| **P2-4** 写路径/安全声明 | **关闭。** `README.md:125-131` / `README.zh.md:108-114` 重写。逐条对照代码：extras `mcp/svg/pdf/office/watch/video/leiden` 在本机 `graphifyy 0.9.133` METADATA 中均为有效 `Provides-Extra`（`svg`→matplotlib、`watch`→watchdog）；`provider-add` 只传 `--env-key`（环境变量名，不传 key）；`add-url` 写项目 `raw/` 或项目内 `--dir`；`graphify_export`/`graphify_advanced` 路径参数经 `resolvePathInsideProject` → `isPathInside` → `canonicalizePathForContainment`（`realpathSync.native` + 缺失尾段，**符号链接感知**，`src/cli-ops.ts:400-436`）；`--dir/--output/--out/--memory-dir` 走 `kind:'path'` 或 `inside(...)`（`:758-762,1203-1205,1231-1234,1282-1285,1353-1359`）；`hook-*` 写项目 `.git/hooks`、`global-*`/`provider-*` 写 `~/.graphify`、`clone-repo` 默认 `~/.graphify/repos`、`autoProvision` 执行 `uv tool install`；`process.cwd()` 仅在无任何已注册工作区/`config.cwd` 时成为允许根（`web-routes.ts:248` + `test/web-routes.test.ts` 新增用例），`locale/*.json` 同步；unpkg 与 `--code-only` 不写全量基线（`commands.ts:366-382`，并删旧基线）均已披露；`autoIndex` 在途更新不随 dispose 取消（`runImpl` 无 signal，dispose 仅忽略完成，`auto-index.ts:412-430,634`）与 README 一致；`export obsidian` 默认输出在 `graphify-out/obsidian`（上游 `cli.py:4336`），故“默认导出产物在 `graphify-out/`”成立、显式 `--dir` 已列为例外。 |
| **P2-5** 截图打包 | **关闭。** 三张 README 截图与 `screenshots.json` 均改到 `assets/screenshots/`（`workbench-populated.jpg`、`graphify-empty-state.jpg`、`workbench-build-complete.jpg`）；`assets` 在 `package.json.files` 内（另含 `workbench-build-running.jpg`）；脚本核对：README.md / README.zh.md 图片引用 3/3 存在，`screenshots.json` 3/3 存在；`graphify-empty-state.jpg` 与 `verify/screenshots/01-graphify-empty-state.jpg` SHA-256 完全相同（复用合理）；`docs/UI.md:63` 已更新说明。包内 README 不再引用 `verify/`。 |
| **P2-6** `docs/CONTRACTS.md` | **关闭。** 重写为 109 行公开架构/模块契约（`Architecture and module contracts (v0.1.0)`）：模块表、工具计数（22/12）、`/graphify` 表、新鲜度基线规则、Guard、Auto-index、Web 路由（含 `/api/workspaces`）、Disposal、开发与验证。扫描确认：无本机绝对路径/`_repos`/负责人写域表/`tsdown.config.ts`/`python/**`/`src/web-client.ts`/“only via host-dev? — see task” 等旧内容；22/12、路由、`process.cwd()` 回退、`--code-only` 规则与代码一致。README 链接保留并标注 `docs/UI.md` 为中文。**唯一残留**：`:109` 提到 `verify/VERIFICATION.md`，该文件不存在 → 新 P3-14。 |
| **P2-7** `docs/UI.md` | **关闭。** `:30` 改为“先读 workspaces，再请求 status（顺序执行，不并行）”；`:150` 记录真实 DSH Desktop 0.4.0-rc.1 宿主已完成浅色/中文/1638×1042 验收；`:180-181` 列出已验/未验（深色、英文、≤900/640、CSP sandbox 交互、真实 key full、macOS/本地 Linux）；`:131` 补 `autoUpdate` 结构化资格；`:56` 字典键清单 79 = 实有 82 − 3 个未用键；`:63` 截图位置更新。旧“尚未在真实 profile 挂载验收”表述已不存在。 |
| **P2-8** 市场文案 | **关闭（内容）。** 本地市场分支 `_repos/awesome-dsh-plugin` 现为 commit `df79d882`（`Shorten dsh-graphify-workbench market description`）：EN 195 字符 / ZH 79 字符，与 §4.1 建议逐字一致（单引号包裹，EN 的 `DSH: ` 已正确转义为 YAML 字符串）；`category: tools`、`icon`、`tarball` 保持。**PR 仍未开**（open PR=0）——待 Release 与仓库年龄门禁，见 A4。 |
| **P1-2** `LICENSE-MIT` | **关闭。** 根目录 `LICENSE-MIT` 与上游 `_repos/graphify/LICENSE-MIT` SHA-256 完全相同（`3B89CDF3…D2A1B`，1,089 B，`Copyright (c) 2026 Safi Shamsi`）；`package.json.files` 已含 `LICENSE-MIT`；`LICENSE` 改为纯 MIT（只留项目版权行，三个 “Portions copyright” 移入 NOTICE）；`NOTICE` 重写：逐字保留 QuantumKuba 上游许可声明 `Copyright (c) 2026 DeepSeek`（与基线提交 `06b37b2:LICENSE` 一致）、clrockrock、Jov3c 版权行、Graphify NOTICE 原文并指向 `LICENSE-APACHE-2.0` / `LICENSE-MIT`；`ATTRIBUTION.md:11` 更正为“`LICENSE-MIT` 逐字保留在 `LICENSE-MIT`”。`gh repo view --json licenseInfo` 现为 **`MIT License`**（原为 Other）；README/zh Credits 同步。 |
| **其他 P3 修复** | 已核对：`.gwb-input:focus-visible`（`client.js:231`）；`ArtifactBadge` 加 `title` + `aria-label`（“报告: 已生成 / 未生成”，`client.js:506-516`，键 `artifactPresent/Missing`）；置信度 `role="group"`（`:1038`）；配置表补 `toolPrefix`/`autoDetect`/`freshness.updateTimeoutMs`/`reconnect.*`（`README.md:68-84` / `README.zh.md:68-84`）；首次按钮文案统一为“开始构建 / Build now”（`README.md:59`、`README.zh.md:59`、Quickstart）；`src/config.ts:66-67` 注释更新为 22/12；README 安全节补 `cwd` 与 unpkg 披露。 |

## A3. 新截图审阅（版式/可读性/数据一致性）

| 截图 | 观察 | 结论 |
|---|---|---|
| `assets/screenshots/workbench-populated.jpg`（1638×1042） | 统计 1,615 / 3,465 / 98 / 1.3 MB / 99%；脚注“已提取 3432 · 推断 34 · 存疑 0”；产物徽章三绿；`新鲜度: 已过期`（琥珀点）；内联提示**单行**（12px、琥珀 0.5px 边框、白底、深色正文、左右与内容同轴），文案“22 个非代码文件…”；chips：绿/琥珀/灰三色可辨；工具条、两栏列表、页脚无遮挡/无溢出 | 版式干净；提示层级介于 badges 与 chips 之间合理；**P2-1/P2-2 关闭** |
| `assets/screenshots/workbench-build-complete.jpg` | 统计 1,684 / 3,570 / 95 / 1.3 MB / 99%；“已提取 3535 · 推断 36 · 存疑 0”；与当前 `graphify-out/graph.json` 完全一致（1,684 节点 / 3,570 边 / 95 社区；边 EXTRACTED 3,534 + INFERRED 36，节点 EXTRACTED 1 → 3,535/36/0）；日志“完成”+ 内联“已过期：24 个非代码文件…”；日志区底部在首屏折叠线处可滚动（与旧版一致） | “完成 + 已过期”已有内联解释，不再矛盾；数据一致；**关闭** |
| `assets/screenshots/workbench-build-running.jpg` | 头部按钮禁用、主按钮“正在执行…”；旧统计保留；内联提示保留；日志“正在执行…”；无布局跳动 | 运行态完整、无回归 |
| `assets/screenshots/graphify-empty-state.jpg` | 与旧 `verify/screenshots/01-graphify-empty-state.jpg` SHA-256 相同（复用旧空态） | 可接受（空态未改动；P3-6 也仍在） |
| `verify/screenshots/05-restored-original-session.jpg` | 与 `00-original-session.jpg` 同一会话视图（“同爱医院医保与经营分析 Demo…”会议记录、相同消息与输入区），侧栏仍有 Graphify 入口 | 已切回用户原会话；实测证据完整 |

**版式小观察（不阻塞）**：① 内联提示中文在 1638px 下恰好单行；英文文案更长（约 190+ 字符）在 944px 内容宽下会折 2 行，未实拍——预计可正常折行（`.gwb-notice` 子元素 `flex:1 1 220px;min-width:0`），建议英文界面复验一次。② 旧 P3-5（tile 脚注与 chips 重复计数、“版本 0.9.133”位于“节点”tile 下）与 P3-6（空态双“开始构建”主按钮）在**新截图中仍然可见**，按 P3 保留。③ P3-4（禁用按钮 `pointer-events:none` 使 `title` 不可达，`client.js:219`）与 P3-7（`font-weight:600`、11px 绿色“完成”胶囊偏浅）仍在，不阻塞。

## A4. 仍 open 的项与 v0.1.0 前建议

### P1-1（open，发布步骤——非内容缺陷）

- 19:51 复核：`gh api .../releases` 仍为 **0**；README tarball URL `HEAD` 仍 **404**；awesome open PR = **0**。
- 仓库 `createdAt = 2026-12-28T11:21:42Z` → awesome 的“仓库满 1 天”门禁最早在 **2026-12-29 11:21:42 UTC = 19:21:42 +08:00** 满足。
- 关闭顺序（与 Lead 计划一致）：修正 P2-9（+可选 P3-14/15）→ CI 重跑绿 → 在最终提交上打 `v0.1.0` tag 并创建 GitHub Release、上传 `dsh-graphify-workbench-0.1.0.tgz` → `HEAD` 验证 README 与市场 YAML 的 tarball URL 均 200 → `pnpm pack` 解包核对 `LICENSE-MIT`、`assets/screenshots/`、`assets/icon-180.png`、`lib/`、`skills/`、`docs/` → 切本机插件源到 GitHub 并在干净 profile 实装 → 推送市场分支、开 PR（不早于 2026-12-29 19:21:42 +08）。

### P2-9（新，open，发布前一行修正）——测试数写错

- 声明：`README.md:139`、`README.zh.md:122`、`docs/CONTRACTS.md:104` 均写 **354 tests / 354 个测试**。
- 事实（`f358730` 的 CI run `52288510779` 日志）：**`ℹ tests 364` / `ℹ pass 359` / `ℹ fail 0` / `ℹ skipped 5`**（`ci.yml` 仅跑 Node 24、无 `GRAPHIFY_E2E`；5 个真实 CLI 测试按环境跳过）。verifier 报告的 354 是 `ab6b187`（`dcecb4b` 之前）的数字；`dcecb4b` 新增 `test/build-freshness.test.ts` 等 10 个用例后应为 364。
- 建议文案：EN “`pnpm test` (364 tests: 359 passed, 5 env-gated real-CLI skipped, 0 failed)”；ZH “`pnpm test`（364 个测试：359 通过、5 个真实 CLI 测试按环境跳过、0 失败）”；`docs/CONTRACTS.md:104` 改 “CI mode: 364 tests, 5 env-gated real-CLI tests skipped”。这是本轮新增的唯一公开数字错误；修后 CI 重跑、再 tag（或确认数字后把 tag 指到修复提交）。
- 说明：awesome 的贡献指南明确“描述里的数字会被对着代码/日志核”；此处虽不在市场一句话描述里，但 README“Verified on”表对评审可见，建议发布前改正。

### 新 P3（可随 P2-9 一并修）

- **P3-14**：`docs/CONTRACTS.md:109` 引用 `verify/VERIFICATION.md`，但 `verify/` 现只有 `UI-REVIEW.md`、`VERIFIER-REPORT.md`、`screenshots/`（`git ls-files verify` 已核）。补上该文件或删掉引用。
- **P3-15**：`README.md:31` / `README.zh.md:31` Requirements 用 `uv tool install "graphifyy[mcp,svg,pdf,office]==0.9.133"`，而 Quickstart（`:38`）与 `autoProvision` 用 `[mcp]`。前者含 SVG/PDF/Office extras，后者是最小安装；建议在 Quickstart 注明“最小安装，SVG 导出等见 Requirements/extras”，或统一命令，避免按 Quickstart 装完点 SVG 导出时才发现缺 matplotlib。

### 旧 P3 仍 open（不阻塞）

- **P3-4**：禁用按钮 `pointer-events:none`（`client.js:219`），`htmlMissing`/`reportMissing` 的 `title` 仍不可达。
- **P3-5**：置信度计数在 tile 脚注与 chips 重复；“置信度含边 + 节点”在 UI 未说明（`docs/CONTRACTS.md:86` 已写，但界面仍可能让用户对 3,571 vs 边 3,570 产生疑问）；“版本 0.9.133”仍在“节点”tile 下。
- **P3-6**：空态 header 与空态块各一个“开始构建”主 CTA；页脚提示偏远左对齐（空态图复用，未改）。
- **P3-7**：`font-weight:600`（`client.js:213,238,254,263,269`）与 DSH UI 基线 ≤500 的差异；11px 绿色“完成”胶囊对比度仍建议核对（新 04 截图仍偏浅）。

### 残余未验证（与 `docs/UI.md:181` 一致）

深色主题；英文界面（含新内联提示折行）；≤900/640px 响应式；`graph.html` 在 CSP sandbox 下 vis-network 交互；真实 key 的 LLM `full` 抽取；macOS / 本地 Linux 手动运行。未重跑测试（verifier 负责）；CI 结论取自 `f358730` 的运行日志。

## A5. Release 后开 PR 的最终建议

1. **先修 P2-9（+ 可选 P3-14/P3-15）→ CI 绿 → 打 tag / Release**；`v0.1.0` 资产名与 README、市场 YAML 的 `tarball` 三者一致（当前均为 `dsh-graphify-workbench-0.1.0.tgz`）。Release 后 `HEAD` 验两个 URL 200；干净 profile 实装一次（Lead 计划切源到 GitHub 后验证）并确认插件详情页/包内 README 的截图可显示（现在图片在 `assets/screenshots/`，已随包）。
2. **开 PR 的时机**：市场条目内容已就绪（`df79d882`，EN 195 / ZH 79、`category: tools`、`icon` 200）；**建议等 Release 完成且仓库满 1 天（≥ 2026-12-29 19:21:42 +08）再开 PR**。若提前开，Submission gate 会因 repo age 失败并自动重跑（无需空提交），但等满 1 天更稳；`tarball` 字段在 Release 前同样会 404，最好一并避免。
3. **PR 形态**：只改 `data/plugins/lion231226__dsh-graphify-workbench.yml` 一个文件（不改生成的 README）；标题可用 `Add lion231226/dsh-graphify-workbench`；PR 内注明 CI 结果（`f358730` 绿：364 tests / 359 pass / 5 skipped / 0 fail——修 P2-9 后以新 run 为准）。
4. **口径表述**：“仓库创建于 2026-12-28T11:21:42Z，awesome-dsh-plugin 的 1 天仓库年龄门槛最早 2026-12-29 19:21:42（+08:00）满足；该门禁是列表的自动检查，不涉及插件内容质量。Release 与 PR 均需在此之后完成。”
5. **文案核对**：`22 tools` 指默认 `toolMode: full`（compact 12，README 已述）；`read-first guard`、`optional auto-index`、`code builds locally`、`full extraction needs a model key and the graphify CLI` 均与 `f358730` 代码/文档一致；awesome 评审若要求工具计数，以 `test/build.test.ts:46` 与 `src/tools.ts`/`src/cli-tools.ts` 为准。

## A6. 复核限制

本次仅只读核对（diff、源码、文档、截图、CI 日志、GitHub 状态）；未重跑测试/typecheck/打包（verifier 在做），未改 DSH profile、未重装、未操作桌面端、未改市场镜像；除本 Addendum 追加外未改任何文件。原文第 0–6 节保留为上一轮（`308fe72`/`ab6b187`）的记录，其中已关闭项的“open”结论以本 Addendum 为准。

*Addendum 结束。*
