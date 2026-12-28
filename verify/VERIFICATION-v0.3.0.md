# dsh-graphify-workbench v0.3.0 — 自动索引与新鲜度真实宿主验收记录

- 日期：2026-12-29（Asia/Shanghai）
- 环境：Windows 11 + DSH Desktop 0.4.0-rc.1；验收期间为工作树 dev 构建热重载于本机 profile（`link:D:\MyProject\研究学习\DSH插件\dsh-graphify-workbench`）；Graphify 引擎 `C:\Users\81521\.local\bin\graphify.exe` v0.9.133；DSH Web `http://127.0.0.1:7486`
- 目的：验证 v0.3.0 默认 `autoIndex.mode: "auto"` 在真实宿主上确实会自动建图、自动增量更新、自动刷新过期图，且**自动任务不调用 LLM**、不因启用默认值一次性重建所有旧工作区；同时记录发现并修复的问题与清理过程。
- 说明：本记录只覆盖真实宿主证据；完整单元/集成测试见 §5，自动索引设计见 [docs/AUTO-INDEX.md](../docs/AUTO-INDEX.md)。**评测性结论（token 节省）尚未运行**，见 [docs/EVALUATION.md](../docs/EVALUATION.md)。

## 1. 结论

| 验收项 | 证据摘要 | 结果 |
| --- | --- | --- |
| 默认 `auto` 模式、旧工作区不批量重建 | 首次扫描后 `~/.dsh/graphify-workbench/auto-index-state.json` 写入 12 个已有工作区主目录；无 graphify 进程启动；已在运行的旧会话不触发旧无图工作区建图 | ✅ |
| 新工作区自动建图 | 通过 UI 新加入临时 fixture 工作区（3 文件：`package.json`、`src/math.ts`、`src/app.ts`）；未点任何构建按钮，自动任务 `code` 启动并成功（9 节点 / 11 边 / 2 社区，1.9 s），产物含 `graphify-out/graph.json` | ✅ |
| 编辑后自动增量更新 | 向 `src/math.ts` 追加 `multiply`；自动任务 `update` 启动并成功（1.8 s）；日志 `Incremental: re-extracting 1 of 3 scanned files`；`Rebuilt: 10 nodes, 12 edges`；`graph.json` 含 `multiply` | ✅ |
| 挂载时自动刷新过期图（真实在用工作区） | 插件重载后，`Dokimel AI` 的过期图被自动 `update` 刷新：任务 `update` 成功（9.0 s，`Incremental: none of the 1125 scanned files differ from the last build`），手动未点刷新 | ✅ |
| 自动任务不调用 LLM | 共享任务管理器以 `{ auto: true }` 启动自动任务：关闭 AI 范围复核、传入 `reuseCachedPlan: true`。真实日志出现 `[scope] Automatic run: reusing the cached scope plan without AI review.`；该任务开始于 01:58:55，而 `graphify-out/.dsh-graphify-scope.json` 的 mtime 为 01:57:16（任务运行期间未重写）；单测断言 `ai.enabled=false`、`reuseCachedPlan=true` 且模型 fetch 不被调用 | ✅ |
| 目录事件不会触发多余更新 | 真实 CLI e2e 中发现 `fs.watch` 的 `change src`（目录 mtime）在自身构建后额外触发一次 update；现在忽略目录事件，仅对文件事件/无法 stat 的路径作出反应；e2e 连续 3 次通过（~4.5–5.0 s） | ✅（修复后） |
| 工作台与工具在重载后正常 | 禁用→启用插件后打开侧栏 **Graphify**，页面正常显示统计/范围/报告；`graphify_status` 报告 `Plugin: dsh-graphify-workbench v0.3.0` | ✅ |
| 清理无残留 | 误加的 `Downloads` 工作区已从注册表移除，其 `graphify-out/` 与仅含托管块的 `.graphifyignore` 已删除；临时 fixture 目录/脚本已删；自动索引基线已回写为原始 12 个工作区；临时管理工具已从源码与 `lib/` 移除并重新构建 | ✅ |
| 发布与从 GitHub Release 重装验证 | 见 §7：tag `v0.3.0` → `4dc63a9`；release 附件 764,719 bytes、SHA-256 `4db4cbfb…994f`；CI run `52353876781` **success**（411/405/6/0）；profile 依赖改为 `github:lion231226/dsh-graphify-workbench#v0.3.0`，安装副本为真实 0.3.0 包（非 link）、`lib/` 标记齐全；F5 后工作台正常加载，安装后自动 `update` 再次成功（16.9 s，LLM-free 标记） | ✅ |

## 2. 本版改动与验证相关模块

- `src/auto-index.ts`：`AutoIndexScheduler` 自动模式（新工作区/`agent/created`/挂载过期/编辑防抖/并发队列/空工作区/文件数上限/目录事件过滤/挂载时旧 live agent 不急切建图）；`registerAutoIndex` 基线文件与发现（`domain/changed` 300 ms 防抖 + `discoverIntervalMs` 轮询 5000 ms + `agent/created`）。自动任务通过共享 `BuildJobManager.start(root, mode, { auto: true })` 执行。
- `src/build-jobs.ts`：`ActiveJob.auto`；自动任务关闭 AI scope 复核并 `reuseCachedPlan: true`；`waitForJob(root, jobId)` 等待终态。
- `src/scope.ts`：`ScopePlanOptions.reuseCachedPlan`——复用任意有效缓存计划（即使清单签名变化），不调用模型；手动/force 路径不变。
- `src/config.ts`：`autoIndex.mode` 默认 `auto`；`autoBuild` `true`、`autoBuildDelayMs` 1500、`maxConcurrentRuns` 1、`maxAutoBuildFiles` 30000、`discoverIntervalMs` 5000；`debounceMs` 5000、`minIntervalMs` 15000；全部校验。
- `src/index.ts` / `src/prompt.ts`：共享 `BuildJobManager` 注入自动索引与 Web 路由；自动/监听模式的 prompt 引导。
- `docs/AUTO-INDEX.md`：触发条件、基线、队列、零 LLM 调用、限制与验证。
- 版本号 `0.3.0`（`package.json`、`src/version.ts`）、`CHANGELOG.md`、README 中英、`docs/CONTRACTS.md`。

## 3. 真实宿主验收过程与实测

### 3.1 启用默认 auto：只建立基线，不批量重建

- 安装/创建共享任务管理器后，自动索引在首次成功扫描注册表时把 **12 个已有工作区主目录**写入 `~/.dsh/graphify-workbench/auto-index-state.json`（`c:\users\81521\.dsh`、`d:\myproject\dokimel ai`、`d:\myproject\hf-opc`、`d:\myproject\mt5_quant_study`、`d:\myproject\四川明策智算科技有限公司`、`d:\myproject\国内期货研究`、`d:\myproject\明策智算`、`d:\myproject\研究学习\deepseekharness`、`d:\myproject\研究学习\deepseek研究索引`、`d:\myproject\研究学习\dsh插件`、`d:\myproject\线上收入系统`、`d:\myproject\饭扫光\fsg-windows-build-kit`）。
- 启用后等待观察：无 graphify 进程启动；各无图工作区没有出现 `graphify-out/`；`DSH插件` 工作区（约 4.7 万文件 / 785 MB）没有触发自动建图（超过 `maxAutoBuildFiles` 30000 的文件数上限；且旧会话不急切建图）。只读状态正确：`graphify_status` 对 `D:\MyProject\研究学习\DSH插件` 返回 `MISSING`（没有图）。
- 结论：默认开启不会在插件挂载时并行重建所有旧无图工作区，避免把机器拖垮/烧磁盘。

### 3.2 新工作区自动建图（真实 DSH 窗口，未点构建按钮）

- 新建临时 fixture：`C:\Users\81521\AppData\Local\Temp\gwb-auto-host-fixture`，含 `package.json`、`src/math.ts`（`add`, `sumAll`）、`src/app.ts`（`totalPrice`）。
- 通过 DSH 窗口「添加工作区」→ 原生文件夹选择器加入该目录（未调用任何构建/更新工具）。
- 自动索引检测到新工作区（当时 `discoverIntervalMs` 仍为 30000 ms，检测耗时约 38 s；之后默认改为 5000 ms，并保留 `domain/changed` 的 300 ms 防抖发现）。`auto-index-state.json` 新增该根目录。
- 任务快照 `graphify-out/.dsh-graphify-job.json`：`mode=code`、`status=analyzing → succeeded`、`startedAt=2026-12-28T17:46:16Z`、`endedAt=2026-12-28T17:46:18Z`、`exitCode=0`（墙钟 1.9 s）。
- 自动范围：`[scope] AI review: deepseek-official/deepseek-flash (0.6s)`（此时为修复前的构建；修复后自动任务不再调用 AI）；`[scope] No directories excluded; the whole project is in scope.`
- 日志：`Running graphify update (local AST)...` / `[graphify watch] Rebuilt: 9 nodes, 11 edges, 2 communities` / `Build finished successfully in 1.9s.`
- 产物：`graphify-out/graph.json` 生成。

### 3.3 编辑后自动增量更新（同一 fixture）

- 01:46:30 向 `src/math.ts` 追加：
  ```ts
  export function multiply(a: number, b: number): number {
    return a * b
  }
  ```
- 当时 `minIntervalMs` 为 30000、`debounceMs` 为 20000：前一次任务 01:46:16 启动，自动更新按冷却于 01:46:49 启动（编辑后 19 s），01:46:51 完成（1.8 s）；默认值随后缩短为 `debounceMs` 5000 / `minIntervalMs` 15000。
- 任务快照：`mode=update`、`status=running → succeeded`、`exitCode=0`；`graph.json` mtime 从 `17:46:18Z` 推进到 `17:46:51Z`。
- 日志：`Incremental: re-extracting 1 of 3 scanned files` / `Rebuilt: 10 nodes, 12 edges, 2 communities` / `Build finished successfully in 1.8s.`
- `graph.json` 文本包含 `multiply`：**YES**（新符号进入图谱）。

### 3.4 挂载时自动刷新过期图（真实在用工作区 `Dokimel AI`）

- 背景：`D:\MyProject\Dokimel AI` 已有图（39,410 节点 / 70,794 边 / 2,429 社区，66 MB；v0.2.x 验收时建立）；本版自动模式在插件挂载时执行新鲜度检查，发现过期且可增量刷新（`autoUpdateEligible !== false`）→ 排队 `update`（不自动 `full`）。
- 第一次重载（修复前的构建）：任务 `mode=update` 于 01:54:37 启动、01:54:47 结束（9.4 s，exit 0）；日志 `Incremental: none of the 1794 scanned files differ from the last build`；scope AI 复核 6.4 s（旧构建在自动任务中仍会调用 AI）。
- LLM-free 修复后：
  - 新构建重新构建、禁用→启用插件（01:57 之后）；自动索引再次对 `Dokimel AI` 排队 `update`。
  - 任务快照：`mode=update`、`status=analyzing → running → succeeded`、`startedAt=2026-12-28T17:58:55Z`、`endedAt=2026-12-28T17:59:04Z`、`exitCode=0`（9.0 s）。
  - 日志（节选）：
    ```
    [dsh-graphify-workbench] Build started 2026-12-29 01:58:55 (mode: update)
    [scope] Analyzing workspace scan scope...
    [scope] Automatic run: reusing the cached scope plan without AI review.
    ...
    [dsh-graphify-workbench] Running graphify update (local AST)...
    Updating code graph in D:\MyProject\Dokimel AI (no LLM needed)...
    [graphify watch] Incremental: none of the 1125 scanned files differ from the last build.
    [dsh-graphify-workbench] Build finished successfully in 9.0s.
    ```
    （`[scope] AI review: deepseek-official/deepseek-flash (6.8s)` 一行来自缓存计划里的历史摘要，不是本次任务的新调用；`graphify-out/.dsh-graphify-scope.json` 的 mtime 为 **01:57:16**，早于本次任务开始时间 01:58:55，说明本次没有重写范围计划。）
  - 结论：过期图在挂载时被真正自动刷新（任务成功）；自动任务走缓存范围计划，不调用 LLM。

### 3.5 自动任务零 LLM 调用（代码与测试证据）

- `AutoIndexRuntime.execute` → `jobs.start(request.projectRoot, mode, { auto: true })`；`BuildJobManager.start` 记录 `ActiveJob.auto`。
- `BuildJobManager.run`：自动任务构造 `scopeAi = { ...deps.scopeAi, enabled: false }` 并写日志 `[scope] Automatic run: reusing the cached scope plan without AI review.`；调用 `planScope(root, { ai: scopeAi, force: false, reuseCachedPlan: true })`。手动页面构建/显式重分析仍按配置启用 AI。
- `planWorkspaceScope`：当 `reuseCachedPlan === true` 且存在有效缓存计划时，直接返回缓存（不再检查清单签名、不调用模型）；`force` 仍可强制重算。
- 测试：
  - `test/build-jobs.test.ts` → `keeps automatic jobs LLM-free by disabling AI scope review and reusing the cached plan`：注入 `fetchImpl` 在被调用时抛错；自动任务收到 `ai.enabled=false`、`reuseCachedPlan=true`，日志含标记；手动任务收到 `ai.enabled=true`、`reuseCachedPlan=false`。
  - `test/scope.test.ts` → `reuseCachedPlan reuses a cached plan after the inventory changes without calling the model`：AI 缓存计划在清单变化后被复用（签名保持旧值、模型调用数仍为 1）；手动规则分析会重算签名。
  - `test/auto-index.test.ts` → `starts shared-manager jobs as automatic so they reuse the scope plan without AI`：共享任务管理器路径不带 `runImpl` 时以 `{ auto: true }` 启动。

### 3.6 真实 CLI e2e 与目录事件问题

- `test/auto-build-e2e.test.ts`（`GRAPHIFY_E2E=1`）：真实 `graphify 0.9.133` CLI，在临时项目上验证：会话打开 → 自动 `code` 建图；修改源码 → 自动 `update`；图含新符号；只允许 `graphify-out/` 之外的 watcher 事件被记录/处理。
- 调试发现：`fs.watch` 在自身构建后报告 `change src`（目录 mtime 变化）。旧逻辑把它当源码变化，导致一次多余的后继 `update`（e2e 里表现为“bootstrap 已成功但随后又跑 update，等待条件被抢跑/超时”）。
- 修复：`handleWatchEvent` 对非忽略路径先 `fs.statSync(resolve(root, rawName)).isDirectory()`，目录则忽略；文件事件照常；删除/无法解析的路径按真实变化处理。新增单测 `ignores directory-only events and still reacts to file events inside a directory`。
- 修复后：`GRAPHIFY_E2E=1 node --test test/auto-build-e2e.test.ts` 连续 3 次通过（约 4.5–5.0 s）；LLM-free 改动后再跑 1 次通过（5.3 s）。整个 e2e 含建图 + 更新 + 断言。

### 3.7 热重载/禁用启用后的工作台

- `plugin_manager set_plugin include:dsh-graphify-workbench false → true` 多次；重新打开侧栏 **Graphify**：页面正常加载（Dokimel AI 统计、自动扫描范围卡、报告/交互入口、god nodes/社区 Top 均显示）；`graphify_status` 返回 `Plugin: dsh-graphify-workbench v0.3.0`。
- 重新启用后自动索引重建了基线（仍为 12 个原工作区，无临时/误加目录）并再次自动刷新过期图（见 §3.4）。

## 4. 安全、清理与边界

- **基线**：只观察已有工作区，不急切建图（§3.1）；旧 live agents 通过 `observeAgents(..., { autoBuild: false })` 观察，不会在重载时触发旧无图工作区建图；新 `agent/created` 或工作区新注册才会触发。
- **误加工作区（清理记录，如实披露）**：第二次通过文件夹选择器添加 fixture 时，对话框状态导致把 `C:\Users\81521\Downloads` 注册为工作区。自动模式按新工作区对其运行了 `code` 构建：任务 `failed`（`No code files found - nothing to rebuild`；目录内全是安装包/归档等，无可提取代码），只写入：`graphify-out/`（cache、job/scope/build 日志，无 `graph.json`）与 `.graphifyignore`（仅 9 条受管排除块的 333 字节内容，无用户内容）。随后：
  - 从工作区注册表移除 `Downloads` 与 `gwb-auto-host-fixture`（用一次性临时工具 `graphify_admin_delete_workspace` 调用 `workspaceRegistry.resolveByPath` + `delete`，两者均返回 `true`）；
  - 删除 `Downloads/graphify-out` 与 `Downloads/.graphifyignore`（先核对内容仅为受管块），删除临时 fixture 目录与临时脚本；
  - **移除临时管理工具代码**（`src/cli-tools.ts` 的 TEMP-ADMIN-TOOL 块），重新 `pnpm run build`，确认 `src/` 与 `lib/` 均无 `admin_delete`/`TEMP-ADMIN`；再次禁用→启用插件；
  - 删除旧的自动索引基线文件，让重新启用时按当前（已清理的）注册表重建：`auto-index-state.json` 现为原始 12 个工作区，不含 `downloads` 或 fixture 路径。
- **文件数上限**：无图工作区超过 `maxAutoBuildFiles`（默认 30000，排除依赖/VCS/缓存目录）跳过自动建图并记一次 warning（§3.1 的 `DSH插件` 即命中原上限；单测 `skips eager bootstrap when a graph-less workspace exceeds maxAutoBuildFiles` 覆盖）。
- **空工作区**：推迟到首个文件事件再建（单测覆盖）。
- **非代码过期**：仅文档/图片变更需 `full` 重建基线；自动模式不会偷偷跑 `full`，保留过期并提示（单测覆盖）。
- **CLI 不可用**：跳过并记 warning（单测覆盖）。
- **单项目任务锁/跨工作区并发**：共享 `BuildJobManager`；`maxConcurrentRuns` 默认 1；自动任务可附加到进行中的页面任务（单测覆盖）。

## 5. 测试与构建证据（v0.3.0 最终状态）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `pnpm run typecheck` | exit 0 |
| 构建 | `pnpm run build` | exit 0（`lib/` 与 `src/` 一致） |
| 全量测试（CI 模式） | `node --test "test/*.test.ts"` | **411 tests / 70 suites / 405 pass / 6 skipped（`GRAPHIFY_E2E=1` 门控）/ 0 fail**（60.3 s） |
| 真实 CLI e2e | `GRAPHIFY_E2E=1 node --test test/auto-build-e2e.test.ts` | 1 pass（5.3 s；修复目录事件过滤后曾连续 3 次通过） |
| 宿主机真实心跳 | 见 §3 | 新工作区自动建图、编辑自动更新、挂载自动刷新、LLM-free 标记、工作台可用 |
| 打包/发布 | `pnpm pack`、GitHub Release、重装验证 | ✅ 见 §7 |

> 注：v0.2.2 的测试数为 397（5 skipped）；v0.3.0 新增 14 条测试到 411（13 条常驻 + 1 条真实 CLI e2e）。旧的 `verify/VERIFICATION-v0.2.2.md` 仍作为历史记录保留。

## 6. 已知限制（如实）

- **新工作区发现**：以 `agent/created`、`domain/changed`（300 ms 防抖）与每 5 s 的注册表轮询兜底；真实宿主上观察到 30 s 轮询时约 38 s 才检测到（当时默认 30 s）。改为 5 s 后未重建 fixture 复测“恰好 ≤5 s”的墙钟；预期 ≤5 s + `autoBuildDelayMs` 1500 ms（不含排队/构建时间）。测试与代码覆盖触发逻辑。
- **新鲜度滞后**：编辑后默认 `debounceMs` 5000 + `minIntervalMs` 15000 + 运行时间；实测旧默认（20 s/30 s）下编辑后 19 s 启动更新。要更快可调小这两个值（代价是更频繁的构建）。
- **非代码文件**：`graphify update` 只处理代码；docs/PDF/图片变更需手动「全面抽取」（`full`）；自动模式不会自动跑 `full`。
- **自动任务零 LLM**：自动任务复用缓存的范围计划或只跑确定性规则；因此新增顶层大目录不会被 AI 自动复核排除，直到手动构建/「重新分析范围」刷新计划。
- **仅本机 DSH 进程内**：DSH 关闭期间的编辑在下次挂载时通过 freshness 检查发现并增量刷新（若可增量）；`fs.watch` 不可用/失败时安全降级（不抛错），但无法感知文件变更。
- **验证是 dev `link:` 构建**：发布后需从 GitHub Release 重装并复验（见 §7）；安装/升级后仍建议重启 DSH，热重载是尽力而为。
- **评测尚未运行**：上面的节点/边、时间等是工程验收数据，不是 token 节省结论；论文/评测计划见 `docs/EVALUATION.md` 与 `docs/PAPER-PLAN.md`。

## 7. 发布记录（已回填）

- **Tag**：`v0.3.0`（annotated tag `4ef7c62`，指向 main commit `4dc63a9`；`git ls-remote` 已核对）。main 历史：`19e0161`（v0.3.0 功能与文档）→ `4dc63a9`（测试修复：共享任务管理器测试不再依赖本机已安装的 Graphify CLI）。
- **Release URL**：https://github.com/lion231226/dsh-graphify-workbench/releases/tag/v0.3.0
- **附件**：`dsh-graphify-workbench-0.3.0.tgz`，**764,719 bytes**，SHA-256 **`4db4cbfb74c3e02da17259ae38de102a242a7c54367825ea88f932da9dc3994f`**（打包后计算；再从 GitHub Release 下载复核哈希与字节数一致；`package/package.json` 版本 `0.3.0`，85 个文件）。测试不随包发布，因此 `4dc63a9` 的测试修复不改变附件内容。
- **CI**：GitHub Actions `ci`（`ubuntu-latest`，Node 24）run **52353876781** on `4dc63a9` → **success**：`tests 411 / suites 70 / pass 405 / fail 0 / cancelled 0 / skipped 6 / todo 0`（约 11 s）。如实说明：该 tag 的第一次 CI（run 52353644105 on `19e0161`）因新增的共享任务管理器测试在无 Graphify CLI 的 Linux runner 上被默认 CLI 可用性探针跳过而失败；测试修复为在该测试注入 `isCliAvailable: () => true` 后通过，tag 重指到 `4dc63a9`，Release 以同一附件重建（测试不打包，哈希不变）。
- **从 Release 重装**：
  - `plugin_manager remove_bundle dsh-graphify-workbench` → `install_bundle github:lion231226/dsh-graphify-workbench#v0.3.0` → `application: applied`、`dependencies: + dsh-graphify-workbench 0.3.0`。
  - profile `package.json` 依赖：`github:lion231226/dsh-graphify-workbench#v0.3.0`（不再是 `link:`）；`profiles/desktop/node_modules/dsh-graphify-workbench` 为真实目录（非 junction/link），`package.json` 版本 `0.3.0`。
  - 安装副本 `lib/` 标记：`config.js` 含 `maxAutoBuildFiles`；`auto-index.js` 含 `waitForJob` 与 `auto: true`；`build-jobs.js` 含 `Automatic run: reusing the cached scope plan`；`scope.js` 含 `reuseCachedPlan`；`index.js` 含 `sharedJobs`；`version.js` 回退 `0.3.0`。
  - `graphify_status` 报 `Plugin: dsh-graphify-workbench v0.3.0`。
  - F5 后点击侧栏 **Graphify**：工作台正常加载（截图 `verify/screenshots/28-v0.3.0-release-install-page.jpg`；当时实时工作区正在被并行编辑，页面显示 8,261 节点 / 13,150 边 / 579 社区 / 11 MB / 97%，并如实显示“已过期”提示——自动模式会继续按防抖/冷却排队下一次增量更新）。
  - 安装后自动索引再次对 `Dokimel AI` 排队 `update`：`18:05:13Z → 18:05:30Z`（16.9 s）成功；日志含 `[scope] Automatic run: reusing the cached scope plan without AI review.`；`auto-index-state.json` 仍为原始 12 个工作区。
