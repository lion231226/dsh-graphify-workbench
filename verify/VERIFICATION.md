# dsh-graphify-workbench v0.1.1 — 交付与验收报告（Verification Record）

> 最新版本的真实宿主验收记录见 `VERIFICATION-v0.2.2.md`（站内交互图查看器、导出状态条、SVG 大图守护与热重载路由修复）；上一版见 `VERIFICATION-v0.2.1.md`（整工作区自动范围、后台构建、宿主模型 AI 复核与大图统计）。

> 本文件记录 2026-12-28 的交付范围、验证证据、独立评审与处置、发布结果和已知限制。详细原始评审见 [VERIFIER-REPORT.md](./VERIFIER-REPORT.md) 与 [UI-REVIEW.md](./UI-REVIEW.md)；真实宿主截图分两组：`verify/screenshots/`（评审快照 + 恢复原会话证明）与 `assets/screenshots/`（随包分发的发布截图）。

## 1. 结论

| 项 | 状态 |
|---|---|
| 插件功能与 DSH 0.4.0-rc.1 适配 | ✅ 完成并真机验证 |
| 测试 | ✅ 本地 `GRAPHIFY_E2E=1`：**365 / 365 通过**；GitHub Actions（干净 Linux runner）：**365 tests / 360 pass / 5 env-gated skipped / 0 fail** |
| 静态规范 | ✅ `dsh-standards@1.7.0`：Passed 11、NA 2、非阻塞 WARN 2（C-11.2 / C-11.5，能力声明类） |
| 独立验证（verifier） | ✅ 初评 PASS WITH NOTES（1 P1 + 4 P2）→ 全部修复；复验**可发布 v0.1.0**，无 still-open 的 P1/P2（评审针对 v0.1.0 内容；v0.1.1 仅追加版本解析回退与测试/URL 更新，见 §7 第 10 条） |
| 独立 UI/文档评审 | ✅ 初评「通过（有建议）」（2 P1 + 8 P2）→ 全部关闭；复评维持「通过（有建议）」 |
| GitHub 仓库与 Release | ✅ `https://github.com/lion231226/dsh-graphify-workbench`，最新 tag **v0.1.1**，Release 附件 `dsh-graphify-workbench-0.1.1.tgz`（v0.1.0 为同一内容的首次发布，已被 v0.1.1 取代） |
| 市场提交（awesome-dsh-plugin） | ✅ PR **#27587** 已提交（OPEN）：见 §8。PR 的 `check`（lint/生成物校验）**通过**；`Submission gate` 唯一失败项是仓库年龄 0.0 天（需 1 天），门禁原文说明会自动重跑，预计 **2026-12-29 19:21:42（UTC+8）** 后转绿；合并/收录由维护者决定 |
| 本机安装源 | ✅ 已从本地 `link:` 切换为 GitHub 源，见 §9 的 `package.json` 依赖与安装副本哈希 |

**验收口径**：`v0.1.1` 内容与工程验收通过；市场「列入」还取决于上游维护者评审与仓库满 1 天的自动门禁，本报告如实区分「已提交」与「已收录」。**v0.1.1 相对 v0.1.0 的唯一运行时代码改动**是 `src/version.ts` 的版本解析回退（修复 GitHub 源安装时状态工具显示 `vunknown`；含单测），另有 README 安装 URL 与 CHANGELOG 更新。

## 2. 交付物

- **仓库**：`https://github.com/lion231226/dsh-graphify-workbench`（MIT；GitHub `licenseInfo` 识别为 `MIT License`；topics：`dsh-plugin`、`dsh`、`deepseek-harness`、`graphify`、`knowledge-graph`、`code-intelligence`）。
- **Release（最新）**：`v0.1.1`，附件 `https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.1.1/dsh-graphify-workbench-0.1.1.tgz`。
  - tarball：**678,146 字节**，SHA-256 `2c1ebfa6667a17f3cc878a797ce7a81b9b1ba09b4c998aa02228c4b8a0fc3f2d`；74 个文件（含 `LICENSE-MIT`、`assets/screenshots/` 4 张、`assets/icon-180.png`）。
  - `v0.1.0`（历史）：`dsh-graphify-workbench-0.1.0.tgz`，677,091 字节，SHA-256 `f04ca9622947c9f79c51dcb72e0aebc374f032ca22c19bea4d510787baad6a23`；已被 v0.1.1 取代。
- **源码**：`src/` 21 个 TS 模块、`client.js`（自包含页面）、`locale/{zh,en}.json`、`icon.svg`、`skills/graphify/`（DSH 适配 runbook + 10 个参考/署名文件）、`docs/{CONTRACTS,DESIGN,UI}.md`、README 中英、CHANGELOG、LICENSE / LICENSE-APACHE-2.0 / LICENSE-MIT / NOTICE、`assets/`（icon-180 + 4 张真实截图）、`screenshots.json`、`verify/`、`.github/workflows/ci.yml`。
- **产品面**（默认 `toolMode: full`）：
  - **22 个模型工具** = 13 个 Graphify MCP 工具 + 5 个插件自有工具（`graphify_status`、`graphify_capabilities`、`graphify_call`、`graphify_resource`、`graphify_project_resource`）+ 4 个 CLI 工具（`graphify_build`、`graphify_export`、`graphify_lookup`、`graphify_advanced`）；`compact` 模式 12 个。
  - **`/graphify` 命令**：`status`、`build [code|update|full]`、`update`、`full` 由 Host 处理；其余（export/query/path/explain/affected/god/lookup/adv/tree/reflect/cluster/label/prs/section/cycles/benchmark/diagnose/hook…）委托安全规划器。`build`/`build code` = 本地 AST `graphify update`；`full` = 语义 `graphify extract`；`update` 仅 `--force/--no-cluster`；`build --code-only` = extract 纯代码扫描且不建基线。
  - **Web 工作台**：侧栏 `Graphify` 页，统计/置信度/工件/新鲜度（含结构化过期解释）/上帝节点/社区 Top/报告预览/交互图/构建·更新·全面抽取·导出/日志；`/graphify-workbench` API（`workspaces`、`status`、`report`、`graph.html`、`build`、`export`）。
  - **Always-on 引导**：仅会话项目有图时渲染的 prompt 段 `graphify:guidance`（order 250）；`tools/pre-execute` 守卫（`soft` 默认注记 / `strict` 首读拦截；写操作永不拦；fail-open）。
  - **自动索引**（可选 `autoIndex.mode: watch`）：按项目防抖 + 最小间隔 + 共享队列 → `graphify update`。
  - **`graphify` 技能**：运行时注册，含无 key 的 DSH 子代理语义抽取流水线（`references/dsh-no-key-pipeline.md`）。
  - **运行时发现**：PATH → `~/.local/bin` → uv tool bin → `uv run --with graphifyy==0.9.133`；`autoProvision: true` 可选 `uv tool install`；固定版本 `0.9.133`。
- **融合来源**：QuantumKuba/dsh-graphify-plugin（MIT，Host 基线）＋ clrockrock/dsh-graphify（MIT，Web 形态）＋ Jov3c/DSH-Graphify（MIT，自动索引/供给思路）＋ Graphify-Labs/graphify 0.9.133（Apache-2.0 / 部分 MIT：引擎、技能与参考文档）。署名与上游版权原文见 `NOTICE`、`LICENSE-MIT`、`LICENSE-APACHE-2.0`、`skills/graphify/references/ATTRIBUTION.md`。

### 与上游 Graphify 能力的边界（有意不暴露/受限）

- 不暴露 `watch`（插件自带受控 `autoIndex`）、平台 `install`/`uninstall`、`extract --postgres/--cargo/--google-workspace`、`query --exclude`、`merge-driver`；数据库远端推送 flags（`--push/--user/--password`）显式拒绝，`neo4j`/`falkordb` 只写 `cypher.txt`。
- `graphify_advanced` 为 25 个受限动作；`provider-add` 只保存 `base_url`/模型/环境变量名，不保存 API key。
- `graphify_export` 覆盖全部 8 种格式；页面下拉提供其中 5 种（`wiki/html/svg/graphml/obsidian`）。
- 这些边界在 README、`docs/CONTRACTS.md`、技能与帮助文本中均有说明。

## 3. 验证环境

- Windows 11，Node `v24.12.0`，pnpm `11.22.0`，Python 3.14.2，uv 0.9.18。
- DSH Desktop **0.4.0-rc.1**（Cordis 4.3）；`graphify 0.9.133`（`uv tool install "graphifyy[mcp,svg,pdf,office]==0.9.133"`）；`graphify-mcp.exe` 同目录。
- 检查点：**`c67912d`**（tag **v0.1.1**；其父 `a74d7aa` 为 v0.1.0）；最终 `main` 的文档提交 `20c32e8`（仅 `verify/` 记录与截图 06，CI 同样通过）；评审快照：`ab6b187` → 修复批次 `dcecb4b` / `f358730` → 计数与子目录测试 `d1b3a6e` → v0.1.0 `a74d7aa` → v0.1.1 `c67912d`。
- 日期：2026-12-28（Asia/Shanghai）。

## 4. 测试与构建证据

| 检查 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `pnpm run typecheck` | exit 0（0 错误） |
| 构建 | `pnpm run build` | exit 0；`git status` 保持 clean（已提交 `lib/` 与 `src/` 一致） |
| 全量测试（本机，含真实 graphify） | `GRAPHIFY_E2E=1 node --test "test/*.test.ts"` | **tests 365 / suites 62 / pass 365 / fail 0 / skipped 0**（57.3 s） |
| 全量测试（干净环境，无 graphify/uv/gh、空 home、无 API key、无 `GRAPHIFY_E2E`） | `node --test "test/*.test.ts"`（在 `%TEMP%` 干净克隆内） | **365 tests / 360 pass / 5 skipped / 0 fail**（verifier 在 `f358730` 上独立复跑 364/359/5；之后新增 1 条子目录允许测试，最终 CI 实测 365/360/5） |
| CI | GitHub Actions `ci`（`ubuntu-latest`，Node 24；`pnpm install --frozen-lockfile` + typecheck + build + `pnpm test`） | **success**：365 tests / 360 pass / 5 skipped / 0 fail（5 个为 `GRAPHIFY_E2E=1` 门控的真实 CLI 测试） |
| 静态规范 | `npx -y dsh-standards@1.7.0 check . --scope entry --entry-claim static --no-exec --host-version 0.4.0-rc.1` | exit 0；**Passed 11**（DSC-01,02,04–10,12,13）、NA 2（DSC-03 未提供 install spec、DSC-14 静态声明无运行时证据）、非阻塞 WARN 2（C-11.2/C-11.5） |
| 打包 | `pnpm pack` / `npm pack --dry-run` | 74 个文件（在 `f358730`；之后文档/测试不计入）；含 `lib/`（21 js + 21 d.ts）、`client.js`、`skills/`（SKILL + 10 references）、`docs/`、`locale/`、`icon.svg`、`assets/icon-180.png`、`assets/screenshots/`×4、`LICENSE`、`LICENSE-APACHE-2.0`、`LICENSE-MIT`、`NOTICE`、README、CHANGELOG；不含 `test/`、`src/`、`verify/`、`graphify-out/`、`node_modules/`、`screenshots.json`。README 的 3 个图片相对路径在包内均可解析。 |
| 许可证识别 | `gh repo view --json licenseInfo` | `{"key":"mit","name":"MIT License"}` |

### 新增/加强的回归测试（本轮评审驱动）

- `test/build-freshness.test.ts`（5 条，CI 常驻）：无基线→写 v3；纯代码变更→推进基线；含非代码变更→不推进；`full`→推进；`full --code-only`→删除基线且不写。
- `test/freshness.test.ts` 末尾（2 条）：项目根为父 git 仓库子目录时，修改已跟踪文件→stale（路径相对包根，不误拼 `packages/pkg/...`）、新增/删除识别、脏基线可信且后续改动可检测。
- `test/commands.test.ts`：`/graphify build`、`build code`、`build --force` 的 argv[0] 必为 `update` 且不含 `extract`；`update --code-only/--no-viz` 被拒；子命令 flag 白名单。
- `test/web-routes.test.ts`：已注册工作区**子目录**允许、无关目录 403；`process.cwd()` 仅在无根时回退；stale 状态附带结构化 `autoUpdate`（`requires-full-refresh`、`unsupportedCount`、样本）。
- `test/client.test.ts`：`.gwb-ok/.gwb-warn/.gwb-off` 必须定义、输入框 `:focus-visible`、新增字典键 zh/en 对齐。
- 真实 CLI 探针（不是默认测试）：`/graphify build code` 在含 `README.md`、无任何 API key 的临时 git 项目成功（`Updating code graph … (no LLM needed)`，11 nodes / 8 edges，`graph.json` 生成，freshness `fresh`/metadata v3）。

## 5. 真实 DSH 宿主验收

安装：`plugin_manager install_bundle`（本地仓库目录）→ `application: "applied"`、0 警告；`include:dsh-graphify-workbench` 启用成功；新工具与 `graphify` 技能出现在会话工具/技能目录。最终本机源已切换为 GitHub 源（§9）。

| 验收项 | 证据 |
|---|---|
| 工具出现在真实会话并执行 | `graphify_status`（MISSING → STALE → **HEALTHY / FRESH**，metadata v3）；`graphify_build {mode:"code"}` → 1,613 nodes / 3,437 edges / 95 communities；之后 update → 1,615 / 3,463 / 93；`graphify_query_graph`（BFS，797 nodes，返回节点与截断提示）；`graphify_lookup outline src/guard.ts`（完整符号表）；`graphify_export wiki`（103 篇文章）；`graphify_status` 修复后显示 `Plugin: dsh-graphify-workbench v0.1.0` |
| 页面真实渲染（修复前快照） | `verify/screenshots/00-original-session.jpg`（原会话+侧栏 Graphify 入口）、`01-graphify-empty-state.jpg`、`02-workbench-populated.jpg`（1,615/3,463/93/1.3 MB/99%）、`03-page-build-running.jpg`、`04-page-build-complete.jpg`（日志“完成”，1,615/3,465/98） |
| 页面真实渲染（修复后发布截图） | `assets/screenshots/workbench-populated.jpg`（琥珀“已过期”+ 绿/琥珀/灰置信度点 + 内联“已过期：22 个非代码文件…”）；`workbench-build-complete.jpg`（点击“构建索引”→日志“完成”，1,684 nodes / 3,570 edges / 95 communities，内联“24 个非代码文件…”）；`workbench-build-running.jpg`（运行中）；`graphify-empty-state.jpg`（与 01 同图） |
| 页面→Host→CLI 闭环 | 页面“构建索引”→ `POST /graphify-workbench/api/build {mode:'code'}` → `runGraphifyBuild` → `graphify update`（真实日志 `Updating code graph … (no LLM needed)`），统计刷新、日志显示完成 |
| GitHub 源安装（v0.1.1）真机验证 | profile 依赖 `github:lion231226/dsh-graphify-workbench#v0.1.1`；`graphify_status` 返回 **`Plugin: dsh-graphify-workbench v0.1.1`**（修复 v0.1.0 从 GitHub 源安装时显示 `vunknown`）；页面从安装副本正常加载（`verify/screenshots/06-github-install-v0.1.1.jpg`：1,684 nodes / 3,570 edges / 95 communities、内联“28 个非代码文件…”说明）；MCP 连接与运行时正常 |
| 原会话已恢复 | 检查结束已切回用户原会话“同爱医院医保与经营分析Demo设计”；`verify/screenshots/05-restored-original-session.jpg` 与 `00` 为同一会话 |
| 截图与最新代码 | `assets/screenshots` 为修复后重拍；`verify/screenshots/01–04` 是评审时审过的历史快照，保留作审计轨迹（其中 02/04 的“已过期”圆点灰色问题已在 `assets/screenshots` 修复） |

说明：页面构建后仍显示“已过期”是**设计上的正确行为**——索引基线之后存在 README/docs/docs 截图等非代码文件变更，代码增量更新不能刷新它们；现在页面会内联说明并提示运行“全面抽取”（需 LLM 后端 Key）。`graphify_status` 同步给出 `Auto-Update Blocked` 与变更样本。

## 6. 独立评审与处置

### 6.1 Verifier（只读独立验收）

- 初评（`ab6b187`）：**PASS WITH NOTES**；1 个 P1、4 个 P2、若干 P3；报告：[VERIFIER-REPORT.md](./VERIFIER-REPORT.md)（原 175 行保留）。
- P1 V-01：`/graphify build code` 实际走 `graphify extract`（需 LLM Key）→ 已修为 `graphify update`（见 §4 真实探针与 `commands.test.ts`）。
- P2：子目录 freshness 假 fresh/永久 stale → `git diff --relative` + 8 条新测试；Web 允许根收紧 + 文档披露；README 写路径/网络声明重写；`docs/CONTRACTS.md` 重写、`docs/UI.md` 更新。
- P3 处置：V-06、V-07（版权/License）、V-09、V-10、V-15 等 fixed；V-03、V-08、V-11、V-14 记录为 accepted-with-note；V-12（guard `next()` 抛错 fail-open）、V-13（工具侧 report/wiki 符号链接校验弱于 Web 路由）、V-16（子目录路径时下拉显示占位/截断）保留为已知 P3，不阻塞 v0.1.0。
- 复验（`f358730`）：**可发布 v0.1.0**；无 P0、无 still-open 的 P1/P2、无 must-fix。独立复跑：typecheck/build 0 错且 build 后 clean；本地真实 CLI 套件 364/364；干净克隆 364 tests / 359 pass / 5 skipped / 0 fail；`dsh-standards` Passed 11 / WARN 2；pack 74 文件、`LICENSE-MIT` 哈希一致、GitHub license=MIT；真实 CLI 无 key 下 `/graphify build code`、`build`、`build --force`、`update` 均成功，`build code` 写 `graph.json` 且 fresh/metadata v3/`baselineComplete:true`；子目录探针通过。Addendum 追加在原报告末尾（原文零删除）。

### 6.2 UI/UX 与文档评审（只读）

- 初评（`308fe72`/`ab6b187`）：**通过（有建议）**；2 个 P1（Release 资产未建、上游 `LICENSE-MIT` 缺失）与 8 个 P2；报告：[UI-REVIEW.md](./UI-REVIEW.md)（原 281 行保留）。
- 已关闭：P1-2（`LICENSE-MIT` 逐字复制并打包；`LICENSE` 纯 MIT；`NOTICE` 逐字含 `Copyright (c) 2026 DeepSeek` 等上游版权；GitHub 识别 MIT）；P2-1（警告/待定状态色，新截图取色：已提取 `#1DC25C`、推断/已过期 `#FFA400`/`#FD9903`、存疑灰）；P2-2（内联过期解释 + 结构化 `autoUpdate`）；P2-3（导出说明）；P2-4（写路径/网络披露）；P2-5（截图移入 `assets/screenshots/` 随包）；P2-6（CONTRACTS 重写）；P2-7（UI.md 真实验收状态）；P2-8（市场文案 EN 195 / ZH 79 已用）；P2-9（测试数 354→365 已改）。
- 复评：**通过（有建议）— 维持**；上一轮 P1-2 与 P2-1…P2-8 全部关闭；P1-1 属发布步骤（随后创建 Release）；剩余 P3 打磨项（禁用按钮 tooltip 不可达、置信度计数重复与“版本”位置、空态双 CTA、字重 600/11px 胶囊对比度）留待后续版本；P3-11（`graph.html` 从 unpkg 加载 `vis-network`）已在 README 安全节披露。

## 7. 关键修复与设计记录

1. **P1 命令语义修复**（`src/commands.ts`）：`build`/`build code` → 本地 AST `graphify update`（与 `graphify_build {mode:"code"}`、页面按钮同一路径，写 v3 基线，规则同 `recordBuildFreshness`）；`full`/`build full` → 语义 `extract`；`build --code-only` → extract 纯代码扫描、删旧基线不建新基线；`update` 仅 `--force/--no-cluster`。
2. **子目录项目根 freshness**（`src/freshness.ts`）：所有被解析为项目根相对路径的 `git diff` 统一 `--relative`；修复跟踪文件被拼成 `packages/pkg/packages/pkg/...` 导致的假 fresh 与脏基线永久 stale。
3. **recordBuildFreshness**（`src/cli-ops.ts`）：缺失基线→写；可信 v3 + 仅代码变更→推进；含非代码变更→不推进（保持 stale，由 UI 解释）；`full`→推进；`full --code-only`→移除旧基线不写；异常不影响构建结果。
4. **Windows freshness 元数据写入**（基线修复）：`openSync('r+')` + `finally close`，修复只读 fd `fsyncSync` 导致 EPERM/句柄泄漏与二次 rename 失败。
5. **Web 允许根**（`src/web-routes.ts`）：允许已注册工作区根及其内部目录、`config.cwd`；`process.cwd()` 仅在无前者时回退；产物固定在 `graphify-out/`，realpath 包含 + 大小上限；`/api/status` 的 `freshness.autoUpdate` 暴露 `eligible | requires-full-refresh | unknown | unsupported-target` 与样本。
6. **UI**（`client.js`）：补齐 `.gwb-warn`/`.gwb-off`；`FreshnessNote` 内联本地化说明；`.gwb-input:focus-visible`；ArtifactBadge `aria-label/title`；confidence `role=group`；新增 zh/en 键；`test/client.test.ts` 静态断言防回归。
7. **许可与署名**：新增上游 `LICENSE-MIT`；`LICENSE` 纯 MIT；`NOTICE` 逐字记录上游版权（含基线 LICENSE 的 `Copyright (c) 2026 DeepSeek`）；`ATTRIBUTION.md` 更正。
8. **文档**：README/README.zh 重写（快速开始、22/12、8 导出、配置全表、精确写路径、网络/上传风险、验证范围、截图）；`docs/CONTRACTS.md` 重写为公开架构契约；`docs/UI.md` 更新为真实宿主验收状态；locale 描述含子目录/cwd 口径；`CHANGELOG` 完整记录。
9. **测试可移植性**：coalescer/状态/MCP 发现测试不再依赖本机 graphify/uv；`DSH_GRAPHIFY_HOME` 在 `cli-ops` 运行时发现中同样生效；`prompt` 无图测试使用独立 OS 临时目录（仓库自身含 `graphify-out/` 时不误判）。
10. **v0.1.1 版本显示修复**（`src/version.ts`）：从 GitHub 源安装后，宿主加载器下 `getPackageVersion()` 无法按模块 URL 找到 `package.json`，状态工具显示 `vunknown`。新增 Node 包自解析、DSH profile 安装副本查找与构建常量回退（`FALLBACK_PACKAGE_VERSION`，单测断言与 `package.json` 同步），且失败不再永久缓存；真机从 GitHub 安装 v0.1.1 后 `graphify_status` 显示 `v0.1.1`。

## 8. 发布与市场提交（最终记录）

- **GitHub Release（最新）**：`v0.1.1` — `https://github.com/lion231226/dsh-graphify-workbench/releases/tag/v0.1.1`。
  - 附件 `dsh-graphify-workbench-0.1.1.tgz`：`https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.1.1/dsh-graphify-workbench-0.1.1.tgz`；**678,146 字节**；SHA-256 `2c1ebfa6667a17f3cc878a797ce7a81b9b1ba09b4c998aa02228c4b8a0fc3f2d`（GitHub Release 记录的 digest 与本地计算一致；`HEAD` 跟随重定向返回 200）。
  - README（中英）安装 URL 与市场条目 `tarball` 均指向该 URL。
  - 历史 `v0.1.0`（`https://github.com/lion231226/dsh-graphify-workbench/releases/tag/v0.1.0`，`dsh-graphify-workbench-0.1.0.tgz`，677,091 字节，SHA-256 `f04ca9622947c9f79c51dcb72e0aebc374f032ca22c19bea4d510787baad6a23`）保留作历史，不再被 README/市场引用。
- **市场提交**：**PR #27587** — `https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/27587`（OPEN；分支 `lion231226:add-dsh-graphify-workbench`；条目提交 `d28f671d`；只新增 `data/plugins/lion231226__dsh-graphify-workbench.yml`）。
  - 条目：`category: tools`；`icon` → `assets/icon-180.png`（HTTP 200）；`tarball` → v0.1.1 Release 附件；EN 195 / ZH 79 字符（与 UI 评审建议一致）；本地 `node scripts/generate-readme.mjs` 校验通过（17894 entries），未提交生成物。
  - 实际检查结果：PR `check` = **pass**（`gh pr checks`，3m29s，run 52291207388）；`Submission gate` check-run = **failure**，其 summary 原文为：“repository is 0.0 days old (needs 1) — nothing to do: this check re-runs by itself and should clear in about 24h. No need to resubmit, push, or close and reopen; the age bar is the only thing failing here.”；无 label、无 review comment。仓库 `createdAt=2026-12-28T11:21:42Z`，门槛在 **2026-12-29 19:21:42（UTC+8）** 满足，届时自动重跑。合并与收录由维护者评审决定。**提交 ≠ 已收录**。
- **v0.1.0 → v0.1.1**：v0.1.0 发布后按计划从 GitHub 源实装，发现 `graphify_status` 显示 `vunknown`（宿主加载器下模块 URL 无法解析 `package.json`）；随即修复版本解析并发布 v0.1.1（含单测），市场条目、PR 说明与 README 全部更新到 v0.1.1，并重新从 GitHub 源安装验证。v0.1.0 仍在 Release 列表作为历史版本。

## 9. 本机安装源切换到 GitHub（最终记录）

- 操作：`plugin_manager remove_bundle dsh-graphify-workbench`（移除本地 `link:` 安装）→ `plugin_manager install_bundle github:lion231226/dsh-graphify-workbench#v0.1.1` → `application: "applied"`、`changed: true`、0 warnings。（v0.1.0 首次切换时同样成功，随后发现版本显示问题并升级到 v0.1.1。）
- profile 依赖（`~/.dsh/profiles/desktop/package.json`）：`"dsh-graphify-workbench": "github:lion231226/dsh-graphify-workbench#v0.1.1"`（不再是 `link:D:/...`）。
- 安装位置：`C:\Users\81521\.dsh\profiles\desktop\node_modules\dsh-graphify-workbench`，为**普通目录**（`LinkType` 为空，不再是 `SymbolicLink`）；`package.json` version=0.1.1。pnpm `.modules.yaml` 记录解析源为 `https://codeload.github.com/lion231226/dsh-graphify-workbench/tar.gz/c67912d46332da5aa7dc35749a34a03021576f5d`（即 tag v0.1.1 的提交）。
- 安装副本哈希与仓库一致（SHA-256）：`lib/index.js` = `14aec80a47c5924a7309046a9383ab7b66b0e466a149794549e5b36da776511f`；`lib/version.js` 与仓库一致（含回退修复）；`client.js` = `4b1ceeed62aa7a62baf85df36073520ad3d741be2700d4617ad67d9f4322527d`。
- 真机探针（reload 后）：`graphify_status` → **`Plugin: dsh-graphify-workbench v0.1.1`**，图谱 1,684 nodes / 3,570 edges / 95 communities，MCP connected，图谱 STALE（非代码文件变更，含内联解释）；工作台页面正常渲染（`verify/screenshots/06-github-install-v0.1.1.jpg`）；原会话已恢复。

## 10. 已知限制与未验证项（如实披露）

1. **LLM `full` 语义抽取**未以真实 API key 跑成功路径（无 key 时的报错与提示已实测；技能的无 key 子代理流水线在临时项目演练过）；`cluster`/`label` 的 LLM 命名同理。
2. **页面交互未完整覆盖**：真机验收覆盖侧栏入口、空态、有图、构建中、构建完成、内联过期说明与真实构建；**未**实拍深色主题、英文界面、≤900px/≤640px 响应式；`graph.html` 在 CSP `sandbox` 下从 `unpkg.com` 加载 `vis-network` 的交互未在真实桌面浏览器验证（离线时可能无法渲染；README 已披露）。
3. **未在真机端到端**：`autoProvision: true` 的 `uv tool install`（单测注入验证参数/失败日志）、`autoIndex.mode: watch`、`guard.mode: strict`、`freshness.mode: auto`（逻辑单测覆盖；默认 `soft`/`off`/`warn`）；真实宿主中 `agent.inject` 的软提示可见性未以截图证实（依据 0.4.0-rc.1 已装源码与单测）。
4. **平台**：macOS 未测；Linux 由 GitHub Actions 覆盖自动化测试，未做人工桌面端验证；Node 24 实测，`engines` 允许 ≥22.18 但 22.x 未实跑。
5. **高级动作/导出**：`wiki`、`html` 真实导出已跑；`svg/graphml/obsidian/callflow-html/neo4j/falkordb`、`tree/reflect/save-result/merge-graphs/global-*/hook-*/clone-repo/add-url/prs/benchmark/diagnose/provider-*` 的真实执行未逐一跑（argv 规划与上游 0.9.133 解析器对照 + fake CLI 单测；`git hooks`/`provider`/`clone` 等具有项目外副作用，已在 README 披露）。
6. **上游写点**：`graphify_advanced` 的显式动作会写 `raw/`、项目内指定输出、`.git/hooks`、`~/.graphify` 等（README 已逐项说明）；`autoIndex` 在途更新不随 dispose 取消（只写 `graphify-out/`）。
7. **P3 保留项**：guard 对下游 `next()` 抛错返回 allow（fail-open 设计）；工具侧 `graphify_project_resource` 的 report/wiki 边界以 `realpath(graphDir)` 校验、弱于 Web 路由的项目根校验；子目录路径时工作区下拉显示占位文本；禁用按钮 tooltip 不可达；置信度 chips 计数含“边+节点”的口径未在 UI 文案说明。
8. **市场**：PR #27587 待维护者评审；`check` 已通过；`Submission gate` 仅因仓库年龄（0.0 天 / 需 1 天）未通过，gh 门禁说明会自动重跑，最早 2026-12-29 19:21:42 +08 后转绿（不是插件缺陷）；最终状态以 PR 页面为准。**已提交 ≠ 已收录**。
9. **验证文档**：`verify/` 不入 npm 包（仅仓库内证据）；随包的发布截图在 `assets/screenshots/`。
10. **v0.1.1 版本修复的验证范围**：`src/version.ts` 的回退逻辑有单测（`FALLBACK_PACKAGE_VERSION` 与 `package.json` 同步）并在真实 GitHub 源安装的宿主中验证（`v0.1.1` 正确显示）；该增量未再送独立评审复验，评审结论针对 v0.1.0 内容（`ab6b187` / `f358730`）。

## 11. 复现命令

```sh
# 安装引擎（最小）
uv tool install "graphifyy[mcp]==0.9.133"
# 或验收时用的完整 extras
uv tool install "graphifyy[mcp,svg,pdf,office]==0.9.133"

git clone https://github.com/lion231226/dsh-graphify-workbench.git
cd dsh-graphify-workbench
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run build
pnpm test                                    # 干净环境：360 pass / 5 skipped / 0 fail
GRAPHIFY_E2E=1 node --test "test/*.test.ts"  # 本机真实 CLI：365 / 365
npx -y dsh-standards@1.7.0 check . --scope entry --entry-claim static --no-exec --host-version 0.4.0-rc.1
pnpm pack --pack-destination <dir>

# 安装到 DSH profile（CLI）
dsh plugin --profile <profile> add -w "https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.1.1/dsh-graphify-workbench-0.1.1.tgz"
# 或 GitHub 源
dsh plugin --profile <profile> add -w "github:lion231226/dsh-graphify-workbench#v0.1.1"
```

## 12. 证据索引

| 证据 | 位置 |
|---|---|
| 独立验证报告（初评 + 复验 Addendum） | `verify/VERIFIER-REPORT.md` |
| UI/文档评审报告（初评 + 复核 Addendum） | `verify/UI-REVIEW.md` |
| 真实宿主截图（评审快照：原会话/空态/有图/运行/完成/恢复原会话；GitHub 源 v0.1.1 页面） | `verify/screenshots/00–06-*.jpg` |
| 随包发布截图（修复后重拍） | `assets/screenshots/*.jpg`；`screenshots.json` |
| 评审驱动的测试 | `test/build-freshness.test.ts`、`test/freshness.test.ts`（子目录）、`test/commands.test.ts`、`test/web-routes.test.ts`、`test/client.test.ts` |
| 架构/契约、UI/API、设计 | `docs/CONTRACTS.md`、`docs/UI.md`、`docs/DESIGN.md` |
| 署名/许可 | `NOTICE`、`LICENSE`、`LICENSE-MIT`、`LICENSE-APACHE-2.0`、`skills/graphify/references/ATTRIBUTION.md` |

---

*报告维护：Lead（lion231226）。评审报告由独立只读子代理撰写，其原文保留；本报告与发布记录由 Lead 汇总。*
