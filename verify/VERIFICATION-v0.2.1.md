# dsh-graphify-workbench v0.2.1 — 真实宿主验收记录

- 日期：2026-12-28（Asia/Shanghai）
- 环境：Windows 11 + DSH Desktop 0.4.0-rc.1；插件 v0.2.0（`01859b9`）加载于本机 profile，随后以未提交的 v0.2.1 修复代码热重载验证；Graphify 引擎 `graphify.exe v0.9.133`
- 验收工作区：`D:\MyProject\Dokimel AI`（真实在用工作区，验收期间仍在被其他会话修改）
- 目的：验证 v0.2.0 的两项主能力——**整工作区自动扫描范围（规则 + AI 复核）**与**后台构建作业（切页不中断、可重连、长任务不被提前杀掉）**——并修复真实宿主暴露的问题，形成 v0.2.1。

## 1. 结论

v0.2.0 在真实宿主上暴露了 3 个单元测试无法覆盖的问题，均已在 v0.2.1 修复并复验：

1. **DSH 宿主模型 AI 复核返回空响应**：`deepseek-flash` 把 1200 token 输出预算全部用于隐藏推理，没有可见文本。修复后宿主调用允许 4096 输出 token，并且仅对 DeepSeek 路由传 `reasoningEffort: 'low'`；真实宿主 AI 复核成功（5.2 s / 7.0 s / 7.5 s）。
2. **后台构建在约 60–79 s 被超时杀掉**：`runGraphifyBuild` 传 `timeoutMs: 0`（不超时），但 `runGraphifyCli` 把 `0` 当作缺省并回退到 60 s 工具超时。修复后 166.4 s 的整工作区构建完整跑完。
3. **大图统计读不出来**：整工作区产出 69,289,130 字节 `graph.json`，超过 64 MiB 统计上限，页面统计显示 0 并报 `graph.json exceeds the 67108864 byte stats cap`。上限提高到 256 MiB 后，页面渲染真实统计（39,410 节点 / 70,794 边 / 2,429 社区 / 66 MB / 96% 置信度）。

最终页面状态见 [截图 16](screenshots/16-v0.2.1-large-graph-stats.jpg)。

## 2. 真实宿主验收过程与实测

### 2.1 整工作区自动范围（不选子目录）

在 Graphify 页面对 `Dokimel AI` 点击「重新分析范围」，未手工挑选任何子目录：

- 工作区总览：**55,491 文件 / 35 GB**（`totals`: files 55,491；bytes 37,576,948,414；codeFiles 24,203；docFiles 14,732；imageFiles 5,761）。
- 最终计划：**纳入 6 个目录（7,462 文件 / 699 MB / 1,603 个代码文件），跳过 17 个目录（48,029 文件 / 34 GB）**。
- 规则直接跳过：`_tools`（30.9 GB，0.6% 代码、97% 二进制）、`_backups`（2.94 GB）、六个 `_wt-*` git worktree / 重复检出、`.archify`（隐藏配置目录）。
- AI 复核排除：`_local-data-20261212`（日期化数据快照）、`_local-hand-edits-20261212`（手工编辑快照）、`_migrate-final`（迁移临时产物）、`交付库`（交付包）、`huadong-retail-demo` / `tongai-demo-web`（演示素材）、`tongai-v31-visuals`（生成视觉稿）、`tongai-v32-tool`（一次性打印小工具）、`%SystemDrive%`（空占位目录）。
- AI 复核通过 DSH 宿主模型完成：`deepseek-official/deepseek-flash`，**5.2 s / 7.0 s / 7.5 s**，无独立 API key；范围卡显示 AI 结论与每个跳过目录的理由。初次计划为 5 目录 / 5,641 文件 / 464 MB / 1,401 代码文件（截图 13），验收期间工作区被外部修改后再分析变为 6 目录 / 7,462 文件 / 699 MB / 1,603 代码文件（截图 14、16）。
- 换成 GitHub 安装副本（v0.2.1）后再次点击「重新分析范围」（工作区仍在被其他会话修改）：纳入 6 目录 / 7,655 文件 / 728 MB / 1,644 代码文件，跳过 17 目录 / 48,029 文件 / 34 GB，AI 复核 6.8 s，仍然成功（截图 18）。
- `.graphifyignore` 由插件写入受管块（17 条排除），位于 `D:\MyProject\Dokimel AI\.graphifyignore`；计划与签名缓存于 `graphify-out/.dsh-graphify-scope.json`（`ai.used=true`、`ai.durationMs=7466`、23 条决策 = 6 include + 17 exclude）。

**注意**：AI 只收到目录名、文件数、大小、目录标记与少量示例文件名，不读文件内容、不发送绝对路径。

### 2.2 后台构建：长任务不会被提前杀掉

- 点击「开始构建」（`mode: code`，纯 AST，不消耗 LLM）。
- 任务快照 `graphify-out/.dsh-graphify-job.json`：id `89830fce-60cc-46ec-ace3-ea5051a5b9af`，started 23:07:58，ended 23:10:44，`status: succeeded`，`exitCode: 0`。
- 日志 `graphify-out/.dsh-graphify-build.log` 共 74 行，持久化完整；末尾：
  - `AST extraction: 3443/3443 uncached files (100%) [22 workers]`
  - `Rebuilt: 39410 nodes, 70794 edges, 2429 communities`
  - `Build finished successfully in 166.4s.`
- 成果：`graph.json` **69,289,130 bytes**；`graph.html` 2,073,170 bytes；`GRAPH_REPORT.md`、`manifest.json` 同步更新。

### 2.3 切到别的会话再回来：任务继续、日志重连

构建进行中（页面显示「正在执行…」并有实时日志）点击左侧另一个会话，停留数秒后再点回 Graphify：

- 页面重新挂载后立即恢复为「正在执行…」状态，并重新显示本次构建日志（已滚动到当前进度），任务没有被取消、没有重启。
- 后台 `graphify.exe update` 进程仍在运行；随后构建成功结束，耗时 166.4 s。
- 证据：[截图 14（切回后重连，仍在构建中）](screenshots/14-v0.2.1-build-reattach.jpg)、[截图 15（构建完成，日志尾部；当时统计上限尚未生效）](screenshots/15-v0.2.1-build-complete-before-stats-cap.jpg)、[截图 16（统计修复后的最终状态）](screenshots/16-v0.2.1-large-graph-stats.jpg)。

### 2.4 大图统计与规模

统计修复后的 Graphify 页面（截图 16）：

| 指标 | 值 |
| --- | --- |
| 节点 | 39,410 |
| 边 | 70,794 |
| 社区 | 2,429 |
| 图谱体积 | 66 MB（69,289,130 bytes） |
| 置信度 | 96%（已提取 67,653；推断 3,145） |
| 运行时 | `C:\Users\81521\.local\bin\graphify.exe · v0.9.133` |

图谱新鲜度随后显示「已过期」，因为验收期间工作区被其他会话继续改动——这是预期的 freshness 行为，不是构建失败。

## 3. 本轮修复清单（v0.2.1）

| 问题 | 根因 | 修复 | 回归测试 |
| --- | --- | --- | --- |
| 宿主模型 AI 复核返回空响应 | `host-llm` / `build-jobs` 只给 1200 输出 token；`deepseek-flash` 全部用于 reasoning-delta，无可见 text-delta | 默认/调用预算 1200 → 4096；对 DeepSeek 路由传 `reasoningEffort: 'low'`，其他 provider 不传 | `test/host-llm.test.ts` 新增：非 DeepSeek provider 省略 `reasoningEffort`，默认预算 4096（原有 500 显式值仍按调用方传入） |
| 后台构建被 60 s 超时杀掉 | `runGraphifyCli` 用 `positiveNumber(request?.timeoutMs, …)`，把 `0` 当缺省 | `request.timeoutMs === 0` 直接保留为 0（不超时） | `test/cli-ops.test.ts` 新增：config 80 ms、fake CLI 延迟 300 ms、请求 `timeoutMs: 0` 仍成功 |
| `graph.json` 统计读取上限 64 MiB | `WEB_LIMITS.graphBytes = 64 * 1024 * 1024`，整工作区图 66 MiB | 提高到 256 MiB（`src/web-routes.ts`）；`docs/UI.md` 同步说明 | 现有 `web-routes` 36 项通过；真实宿主截图 16 验证 |

版本号、README 安装链接/验证行、`docs/CONTRACTS.md`、`CHANGELOG.md` 已更新到 v0.2.1。

## 4. 测试与构建

```
pnpm run typecheck   # tsc --noEmit, pass
pnpm run build       # tsc, pass
node --test "test/*.test.ts"
# tests 394 / suites 68 / pass 389 / fail 0 / cancelled 0 / skipped 5 (env-gated real CLI)
```

与 v0.2.0（392 / 387 pass / 5 skipped）相比新增 2 个回归测试（host-LLM 1、cli-ops 1）。

## 5. 已知限制与未验证项

- **未跑整工作区的 `full` 语义抽取**：本次是 `code` 模式（纯 AST）。范围卡提示若做 full 抽取会语义处理约 1,487 个文档与 992 张图片；该路径耗时与成本远高于代码图，本次未执行。
- **AI 复核只传目录元数据**：不读取文件内容；目录归属的最终判断仍由 `scope` 规则 + 模型完成，必要时可用「重新分析范围」或 `scope.enabled: false` 关闭 AI/自动范围。
- **宿主模型路径**：本次 AI 复核使用 DSH 宿主 `ctx.llm`（`deepseek-official/deepseek-flash`），未使用 `DEEPSEEK_API_KEY` 回退路径；env key 无效时不影响宿主模型路径。
- **热重载/升级提示**：在已运行的 DSH 中原地替换插件文件时，已挂载的 `/graphify-workbench` Web 路由可能仍由旧模块实例处理（工具代码已更新、页面仍显示旧统计上限）；本次通过重新启用插件（必要时重启 DSH）后新路由生效。正常安装/升级后重启 DSH 即可避免。若升级后页面行为仍是旧版，请重启 DSH。
- `graphify_status` 对会话工作区之外的项目受 `allowExternalProjects` 守卫限制（本次对 `Dokimel AI` 的模型侧工具调用被拒绝）；这是既有安全策略，工作台页面在允许的项目列表中正常工作。

## 6. 证据索引

| 证据 | 位置 |
| --- | --- |
| AI 复核成功（5.2 s，初始 5 目录计划） | `verify/screenshots/13-v0.2.1-ai-scope-host-model.jpg` |
| 构建中切走再切回，任务与日志重连 | `verify/screenshots/14-v0.2.1-build-reattach.jpg` |
| 166.4 s 构建完成（统计上限修复前） | `verify/screenshots/15-v0.2.1-build-complete-before-stats-cap.jpg` |
| 大图统计修复后的最终页面（39,410 / 70,794 / 2,429 / 66 MB / 96%） | `verify/screenshots/16-v0.2.1-large-graph-stats.jpg` |
| GitHub 安装副本 v0.2.1 加载后的页面（统计正常） | `verify/screenshots/17-v0.2.1-github-install-stats.jpg` |
| GitHub 安装副本 v0.2.1 上再次 AI 复核成功（6.8 s，6 目录 / 7,655 文件 / 728 MB） | `verify/screenshots/18-v0.2.1-github-install-ai-review.jpg` |
| 工作区侧计划、忽略与构建日志 | `D:\MyProject\Dokimel AI\.graphifyignore`、`graphify-out/.dsh-graphify-scope.json`、`graphify-out/.dsh-graphify-job.json`、`graphify-out/.dsh-graphify-build.log` |
| 修复代码与测试 | `src/host-llm.ts`、`src/build-jobs.ts`、`src/cli-ops.ts`、`src/web-routes.ts`、`test/host-llm.test.ts`、`test/cli-ops.test.ts` |
| 发布记录与变更日志 | `CHANGELOG.md`（[0.2.1]）、GitHub Release v0.2.1 |

## 7. 发布记录

- 提交：`62e395b`（`fix: host-model scope review, long background builds, and large-graph stats (v0.2.1)`），已推送 `main`。
- 标签：`v0.2.1`，已推送。
- Release：<https://github.com/lion231226/dsh-graphify-workbench/releases/tag/v0.2.1>
- 资产：`dsh-graphify-workbench-0.2.1.tgz`，715,156 bytes，SHA-256 `4ad97b9d690cde4a15a2327c9b264aff7a8e94b27c588320ed2834eb0079b941`。
- CI：GitHub Actions `ci` run `52324300271`（push `62e395b`）**success**；日志确认 `tests 394` / `pass 389` / `fail 0` / `skipped 5`。
- 本机 profile 最终安装源：`github:lion231226/dsh-graphify-workbench#v0.2.1`（不再是本地 link）；`node_modules/dsh-graphify-workbench` 为真实安装副本，包版本 `0.2.1`，`lib/web-routes.js` 含 256 MiB 上限，`lib/version.js` 回退 `0.2.1`。`graphify_status` 在真实宿主报 **v0.2.1**；工作台页面正常渲染 39,410 / 70,794 / 2,429 / 66 MB / 96%（截图 17）；在该安装副本上「重新分析范围」由宿主模型 6.8 s 成功完成（截图 18）。
