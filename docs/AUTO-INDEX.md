# 自动索引（autoIndex）——让 Agent 每次读到的都是新鲜图谱

v0.3.0 起，插件默认以 **`autoIndex.mode: "auto"`** 运行：不再需要人在工作台手动点「增量更新」。每个已注册工作区都会被监听；新建工作区、无图工作区里打开会话、以及文件变更，都会自动进入后台构建/更新队列，产物写入该工作区的 `graphify-out/graph.json`。Agent 侧的 prompt 引导与“先查图”守卫读取的是同一份图谱，因此图谱新鲜时守卫才会开始提醒。

## 模式

| `autoIndex.mode` | 行为 |
| --- | --- |
| `auto`（默认） | 监听所有已注册工作区（包括还没有图的工作区）。新工作区 / 无图工作区打开会话 → 自动建图（`code`）；已有图的工作区有编辑 → 增量更新（`update`）；挂载时发现过期且可增量刷新的图 → 自动更新。 |
| `watch` | 旧行为：只监听**已有图**的工作区，编辑后做防抖增量更新；不会自动建图。 |
| `off` | 完全关闭自动索引，回到手动刷新。 |

> `autoIndex.autoBuild: false` 可在 `auto` 模式下保留“监听 + 自动更新”，但关闭“无图时自动建图”。此时无图工作区需要手动构建一次。

## 触发条件

| 触发 | 条件 | 动作 |
| --- | --- | --- |
| 新建工作区 | 工作区主目录不在基线文件里（`domain/changed` 后 300 ms 防抖重扫，或每 `discoverIntervalMs` 周期重扫发现；默认 5 s 一次） | 若没有图：延迟 `autoBuildDelayMs` 后后台建图（`code`）；若已有图：做一次挂载新鲜度检查 |
| 会话打开无图工作区 | 新的 `agent/created` 事件，其 cwd 对应的工作区没有图 | 后台建图（`code`）。插件刚挂载/重载时已在运行的旧会话**不会**迫使旧工作区批量建图（避免一次重载触发多个大工程构建）；它们仍会被监听，文件变更后自然建图，或新开会话时建图 |
| 已有图的工作区编辑 | `fs.watch` 收到非忽略路径、非纯目录的变更事件 | `debounceMs` 静默后增量更新（`update`）；运行期间到达的事件合并为一次后续更新 |
| 挂载时发现过期图 | `checkGraphFreshness` 返回 `stale` 且 `autoUpdateEligible !== false` | 自动增量更新（`update`） |
| 挂载时发现仅非代码变更的过期图 | `stale` 且 `autoUpdateEligible === false`（需要 `full` 重建基线） | **不自动 full**；记录日志，页面/状态显示过期并提示运行“全面抽取” |
| 空工作区 | 目录为空 | 推迟建图；首个文件事件到达后再建图 |
| Graphify CLI 不可用 | 解析不到 `graphify`/`uv` | 跳过本次自动任务并记录 warning；不反复快速重试 |
| 超大无图工作区 | 文件数超过 `maxAutoBuildFiles`（默认 30,000，不计 `node_modules`/`.git`/`graphify-out` 等） | 跳过自动建图并记录一次 warning；请手动点「开始构建」，或调大/设为 0 解除上限 |

## 已有工作区基线（避免“一启用就全量重建”）

`auto` 模式第一次成功扫描工作区注册表时，会把当前所有工作区的**主目录**写入：

```
~/.dsh/graphify-workbench/auto-index-state.json   （Windows: C:\Users\<you>\.dsh\graphify-workbench\auto-index-state.json）
```

- 基线里的工作区不会被立刻重建：它们仍然会被监听；当打开会话或发生文件变更时再自动建图/更新。
- 之后新建的工作区（不在基线里）会被判定为“新工作区”，立即排队自动建图。
- 如果状态文件丢失，下一次扫描会重新建立基线；不会把旧工作区当成新工作区批量重建。
- 测试可通过 `runtime.stateFile` 注入临时路径；生产使用 `defaultAutoIndexStateFile()`。

## 后台任务如何执行

自动建图/更新使用插件级的共享 `BuildJobManager`，与工作台页面「开始构建 / 增量更新」共享：

- **自动范围**：建图时与页面构建一样，先做工作区盘点、跳过备份/大体积素材/重复工作树等目录，并把受管排除块写入 `.graphifyignore`，再由 Graphify 执行；`scope.enabled: false` 时不做范围分析。
- **零 LLM 调用**：自动任务在共享任务管理器里标记为 `auto`，关闭 AI 范围复核，并复用缓存的范围计划（即使文件编辑导致目录清单签名变化也不重算）；没有缓存计划时只跑确定性规则。构建日志会写 `[scope] Automatic run: reusing the cached scope plan without AI review.`。手动构建 / “重新分析范围”仍按配置调用 AI。代价：自动任务不会发现并自动排除新增的顶层大目录，需要手动重新分析范围刷新计划。
- **模式**：无图 → `job.mode = "code"`；有图 → `job.mode = "update"`。两者最终都走本地 AST 的 `graphify update`（不耗 LLM Key）。`full` 语义抽取不会自动启动。
- **无超时**：自动任务以 `timeoutMs: 0` 运行（不设 60 秒工具超时），大工作区不会中途被杀；可在工作台日志卡看到同一个任务，或取消它。
- **任务锁**：同一项目同一时间只有一个构建任务；页面构建进行中时，自动触发会复用/附加到该任务；自动任务运行中也不会启动第二个同项目任务。
- **并发**：跨工作区最多同时 `maxConcurrentRuns` 个自动任务（默认 1），其余按先到先得排队；每个工作区内部有独立的防抖与 `minIntervalMs` 冷却。
- **持久化**：`graphify-out/.dsh-graphify-job.json` 与 `graphify-out/.dsh-graphify-build.log` 记录最近一次任务；工作台切走再回来或重启后仍可查看。

## 默认时序

| 参数 | 默认 | 含义 |
| --- | --- | --- |
| `autoIndex.mode` | `auto` | 见上 |
| `autoIndex.autoBuild` | `true` | 无图时是否自动建图 |
| `autoIndex.autoBuildDelayMs` | `1500` | 新工作区/会话触发建图前的短延迟（毫秒） |
| `autoIndex.debounceMs` | `5000` | 文件事件后的静默窗口（毫秒） |
| `autoIndex.minIntervalMs` | `15000` | 同一工作区两次自动任务开始之间的最小间隔（毫秒） |
| `autoIndex.maxConcurrentRuns` | `1` | 跨工作区并发的自动任务上限 |
| `autoIndex.maxAutoBuildFiles` | `30000` | 无图工作区文件数超过此值时不自动建图（`0` = 不限制） |
| `autoIndex.discoverIntervalMs` | `5000` | 注册表轮询兜底间隔（毫秒）；`0` 关闭轮询（仍监听 `domain/changed` 与 `agent/created`） |

示例（想更快刷新可调小防抖）：

```yaml
autoIndex:
  mode: auto
  autoBuild: true
  autoBuildDelayMs: 1000
  debounceMs: 3000
  minIntervalMs: 15000
  maxConcurrentRuns: 1
```

想临时关闭自动索引：

```yaml
autoIndex:
  mode: off
```

## Agent 侧会发生什么

- **提示词**：只要会话工作区存在 `graphify-out/graph.json`，`graphify:guidance` 系统提示会注入；`auto`/`watch` 模式会额外说明「不要为了刷新而调用 `graphify_build`，用 `graphify_status` 检查新鲜度」。图谱从无到有后，下一次提示装配即可看到。
- **先查图守卫**：默认 `soft`（每会话最多 3 次提醒）；**只有图谱处于 `fresh` 时**才拦截/提醒读取源码。自动更新成功后，守卫会在后续步骤恢复生效——这也是自动索引对“少读源码、少耗 token”的直接作用路径。
- **过期时**：`warn` 模式下查询工具会带 `[Notice: Graph may be stale …]`；`graphify_status` 显示原因。非代码文件变更需要 `full` 抽取才能刷新基线，自动模式不会偷偷花 LLM 配额。

## 忽略的路径

`graphify-out`、`node_modules`、`.git`、`.hg`、`.svn`、`.dsh`、`.venv`、`venv`、`dist`、`lib`、`build`、`target`、`.next`、`.nuxt`、`.turbo`、`coverage`、`__pycache__` 这些路径段下的变更不会触发更新；纯目录事件（例如索引器自己改了目录 mtime）也会被忽略。索引器自身对 `graphify-out` 的写入因此不会造成更新循环。

## 限制（如实说明）

- **非代码文件**：`graphify update` 只能增量刷新代码；docs / images / PDF 等变更被 Freshness 模块判定为不可增量刷新（`autoUpdateEligible: false`），自动模式**不会**自动执行 `full`（需要 LLM Key、耗时且计费）。此时需要点一次「全面抽取」或运行 `/graphify build full`。
- **首次建图需要时间**：新工作区会立即排队建图，但小项目约 1–5 秒、大项目可能几十秒到数分钟；在首次构建完成前，Agent 仍可能按“无图”运行（此时尚不会注入读图提示/守卫）。
- **`fs.watch` 能力**：自动模式依赖 Node 的递归 `fs.watch`。若运行环境不支持（或 watcher 创建失败），自动索引会安全降级（不抛错）；没有 watcher 的文件变更不会被感知，需要手动刷新或重启后依赖挂载时的过期检查。
- **空目录**：空工作区不会建房；第一个文件事件到达后才开始。
- **热重载/卸载**：插件卸载时中止在途自动任务（任务标记 cancelled）；重启/重载后，挂载时的过期检查会为过期图重新排队（仅可增量刷新的）。
- **仅本机 DSH 进程内**：自动索引只在宿主运行时工作；DSH 关闭期间的改动会在下次挂载时通过 `checkGraphFreshness` 发现并增量更新（若可增量）。

## 验证

- `test/auto-index.test.ts`：自动模式调度（新工作区建图、基线工作区不急切建图、编辑触发更新、挂载过期刷新/非代码跳过、跨工作区并发队列、CLI 不可用跳过、空工作区推迟、目录事件过滤、`maxAutoBuildFiles` 上限、旧 live agent 不急切建图、共享任务管理器启动的自动任务带 `auto: true`、`registerAutoIndex` 基线/新工作区/会话触发）。
- `test/build-jobs.test.ts`：`waitForJob` 活动/附加/已结束任务；自动任务关闭 AI 范围复核并复用缓存计划（手动任务不受影响）。
- `test/scope.test.ts`：`reuseCachedPlan` 在清单变化后复用缓存计划且不调用模型；手动规则分析仍会重算。
- `test/auto-build-e2e.test.ts`（`GRAPHIFY_E2E=1`）：真实 `graphify 0.9.133` CLI —— 无图临时项目在会话打开后自动建图（`code`，约 1.5 s），修改源码后自动增量更新（`update`），新符号出现在图中。
- 真实宿主验收见 `verify/VERIFICATION-v0.3.0.md`。
