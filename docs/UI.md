# UI — Graphify workbench 页面与 Web 路由

本文件描述 `dsh-graphify-workbench` 的工作台页面（`client.js`）、Host HTTP 路由（`src/web-routes.ts`）、权限边界与验收要点。页面移植并改写了 clrockrock 的 `dsh-graphify` 自包含页面（MIT，见 `NOTICE`）；路由契约参考了同一仓库的 `registerHttp/handleRoute` 做法，但项目解析、大小限制与错误语义按我们的契约重新实现。

## 1. 文件

| 文件 | 作用 |
|---|---|
| `client.js` | 浏览器侧自包含 React 页面（`window.__ModuleLoader__.load`，只 `require('react')`），注册侧栏条目与主面板 |
| `src/web-routes.ts` | Host 侧前缀路由 `/graphify-workbench`，提供工作区列表、状态、报告、graph.html、构建、导出 |
| `locale/en.json`, `locale/zh.json` | Plugin Manager / Settings 读取的 `meta.title` / `meta.description`（无 `meta.detail`，详情页回退 README） |
| `icon.svg` | 原创图谱节点图标（64×64，无外链、无脚本，≤256 KiB） |
| `test/client.test.ts`, `test/web-routes.test.ts` | 页面静态/加载测试与路由测试（临时目录，不写真实 profile） |

## 2. 客户端模块契约（DSH 0.4.0-rc.1）

- 顶层：`window.__ModuleLoader__.load({ id: 'dsh-graphify-workbench', factory(require) { ... } })`；`id` 必须等于包名 `dsh-graphify-workbench`。
- `factory` 内只调用一次 `require('react')`；不 `import`/`require` 任何 `@deepseek-ai/*` 包，无 CDN、无外链、无动态 `import()`。
- 返回 `{ inject: ['slots', 'locale'], apply }`；`dsh.client.inject`（package.json）声明 `@deepseek-ai/dsh-client-locale`、`@deepseek-ai/dsh-client-ui-slots`，只用于激活排序。
- 槽位（与线上 `Slots.listSubTree` 核实）：
  - `sidebar.panellist`（list）：`{ id: 'graphify-workbench', order: 40, label: () => t('panel') }`，组件为图标（owner props `{ size, active }`），`label` 为 `'Graphify'`（中英文一致）。`id` 与主面板 `key` 相同，侧栏行即打开该主面板。
  - `main`（keyed）：`{ key: 'graphify-workbench', inject: () => ({ t }) }`，组件为 `GraphifyPage`。
- 字典：`ctx.locale.register('graphify-workbench', { zh, en })` 经 `ctx.effect` 注册（卸载自动释放）；`t = ctx.locale.bind(NS)` 经 `inject` 传入页面。zh 为基线主文案，en 全量镜像，两套字典键集合必须完全一致。
- 兜底：`ctx.locale` 不可用时（只会在非标准装配/测试里出现）使用内部 `detectLanguage()`（`navigator.languages/language`、`document.documentElement.lang` 前缀 `zh`）选择 zh 或 en，并支持 `{name}` 占位符。
- 样式：组件内 `<style>` 随卸载移除；CSS 只引用 live Theme 列表里核实过的 `--dsw-alias-*` / `--dsw-specific-sidebar-fill` token，经 `.gwb-page` 上的 `--gwb-*` 变量间接使用；不硬编码十六进制颜色；无全局 DOM 写入、无外部监听器、无定时器。
- 卸载清理：`aliveRef.current = false`；中止在途的 status 与 report `AbortController`；自增 `reportSeqRef` 丢弃迟到响应；boot 任务用 `cancelled` 标志防 setState。

### 2.1 初始项目与切换

1. 首次加载先读取 `GET /api/workspaces`，确定初始项目后再请求 status（顺序执行，不并行）；项目优先级：URL `?path=` → `localStorage['dsh-graphify-workbench:project']` → 第一个已注册 workspace → `defaultProject`（`config.cwd`，或首个允许根）。
2. 输入框保留（绝对路径 + “应用”/Enter）；同时提供“已注册工作区”下拉框（只有服务端允许的目录才会出现在选项里）。手动输入未注册路径会得到 403 JSON 错误与提示（可回到下拉框重选）。
3. status 成功返回后，若 `value.project` 与当前路径不同（realpath、Windows 大小写、尾部分隔符），页面采用服务端规范化后的路径并再次拉取，使下拉框选中态与输入框一致。
4. 切换项目时关闭报告、清空本地日志、停止轮询并中止旧报告请求（不取消服务端后台任务）；同一路径点击“应用”等同刷新。切回原项目时按 `GET /api/build/jobs/current` 重新接上运行中/最近一次任务。

### 2.2 页面结构

- 头部：标题 `Graphify`、副标题、操作按钮 `刷新 / 增量更新(update) / 全面抽取(full) / 构建索引(code)`；`emptyAction` 文案在无图时替代“构建索引”。按钮有 `title=buildHint` 解释三种模式；无图/无 CLI/加载中/执行中相应禁用。
- 项目行：工作区下拉（可选）+ 路径输入（`aria-label=pathLabel`）+ 应用。
- 元信息行：`project`、`graphPath`、运行时命令与版本（可用时）。
- 自动扫描范围卡（每次进入/切换项目时加载 `GET /api/scope`）：显示纳入与跳过的目录/文件/体积统计、AI 复核结论（模型、耗时、结论；无宿主模型且无 key、失败或关闭时显示回退原因）、可折叠的已跳过目录（路径/原因/文件数/体积），以及“重新分析范围”按钮（`POST /api/scope/plan`，构建运行中禁用）。尚未分析时提示下次构建自动分析；`scope.enabled=false` 时显示已关闭说明。
- 提示区：CLI 缺失（显示 `runtime.remediation` 代码块与配置提示）、读取错误（`role=alert`，含重试与越界提示）、graph.json 损坏警告。
- 统计区（有图时）：
  - 5 个 tile：节点、边、社区、图谱体积（`graphBytes` 格式化）、置信度（已提取占比 + 已提取/推断/存疑计数脚注）。
  - 产物徽章：报告 / 交互图 / Wiki；新鲜度徽章（fresh / stale / unknown，tooltip 带 `freshness.reason` 与变更文件数）。
  - 置信度构成 chips：已提取 / 推断 / 存疑，各带百分比与计数（圆点颜色用 success / warn / idle token）。
  - 工具条：打开交互图（`button` 打开站内模态查看器 `.gwb-viewer`，内嵌 `iframe` 指向 `/graphify-workbench/graph.html?path=...`，带 `sandbox="allow-scripts allow-popups allow-downloads allow-forms"`；支持重新加载、关闭与 Esc 关闭。**不使用** `target=_blank`：桌面端会把外链交给系统浏览器，而桌面会话凭证只在 DSH 会话内，受保护的 `graph.html` 路由在外部浏览器会 401）、查看/收起报告、导出格式下拉（wiki / html / svg / graphml / obsidian）、导出按钮（wiki 时文案“生成 Wiki”）。
  - 导出状态条（`.gwb-export-notice`，紧跟工具条；`role=status` 成功/运行中、`role=alert` 失败，`aria-live=polite`）：点击导出后立即显示“正在导出 {format}…”，完成后显示“导出完成/失败：{format}”与摘要行（成功优先取 `written/articles/vault/canvas/exported` 等结果行；失败优先取 `Graphify … failed/skipped` 行），并把完整输出留在日志卡。状态条在导出开始时自动滚入视野，切换项目时清空。
  - 两栏卡片（≤900px 变单栏）：上帝节点 Top 10（label + degree，tooltip 为 id）、社区 Top 8（name + 节点数，tooltip 为 labels）。
  - 报告预览卡：`GRAPH_REPORT.md` 原文 `<pre>`（≤360px 高、可滚动、`tabIndex=0`），loading / 错误+重试两态。
- 空态（无图且 CLI 可用）：图标 + `emptyTitle` + `emptyBody` + `开始构建`（code）。
- 日志卡：标题 + 状态胶囊（运行中/完成/失败/已取消）+ 取消构建按钮（仅任务运行中显示，`POST /api/build/jobs/cancel`）+ 输出 `<pre aria-live=polite>`（≤240px 高，后台任务每 800ms 轮询 `GET /api/build/jobs/current` 更新）。构建与导出共用；CLI 无输出时显示占位文案；网络/校验错误也以失败态展示在日志里。日志卡底部提示后台日志文件 `graphify-out/.dsh-graphify-build.log` 与离页续看行为。取消/切换项目都不会删除已有图谱。
- 页脚提示：`graphify_*` 工具与 `/graphify` 命令的入口说明。
- 加载态：首次加载显示 spinner + `loading`（`prefers-reduced-motion` 时关闭旋转）；已有数据刷新时保留旧内容并显示 `refreshing` 文案，容器 `aria-busy`。

### 2.3 文案与本地化

- 页面文案全部走 `t()`；中文为主，`en` 镜像。`Graphify`、`GRAPH_REPORT.md`、`graphify_*`、`/graphify`、CLI 输出保持原样。
- 字典键：`panel/title/subtitle/refresh/refreshing/update/full/build/buildHint/pathLabel/pathPlaceholder/apply/workspaceLabel/workspacePick/projectLabel/loading/emptyTitle/emptyBody/emptyAction/missingCliTitle/missingCliBody/missingCliHint/errorTitle/errorPathHint/retry/nodes/edges/communities/graphSize/confidence/extracted/inferred/ambiguous/confidenceLine/report/html/wiki/freshness/freshnessFresh/freshnessStale/freshnessUnknown/changedFiles/freshnessNeedFull/freshnessNeedFullUnknown/freshnessCanUpdate/freshnessStaleHint/artifactPresent/artifactMissing/openHtml/htmlMissing/showReport/hideReport/exportLabel/export/exportWiki/formatWiki/formatHtml/formatSvg/formatGraphml/formatObsidian/godNodes/godNodesEmpty/communityList/communityEmpty/communitySize/reportTitle/reportLoading/reportMissing/logTitle/building/buildDone/buildFailed/buildEmptyLog/graphFile/runtimeLabel/version/noData/graphUnreadable/languageNote`。
- DSH 的 `ctx.locale.register(ns, { zh, en })` 基线键是 **`zh` 与 `en`**（不是 `zh-CN`）；语言切换由 DSH 设置页驱动，slot 渲染的文案随 `t` 即时更新，无需重挂。

### 2.4 插件元数据文件命名（实测结论）

DSH 0.4.0-rc.1 的 `dsh-app-boot` 以 `locale/en.json` 为入口，扫描同一目录下所有 `*.json`，按文件名小写后的语言 id 建立字典（如 `zh.json` → `zh`），语言链按前缀回退到 `en`（`zh-CN` → `zh` → `en`）。dsh-doc 与已安装插件（research-board、freellmapi、meeting-studio 等）均使用 `en.json` + `zh.json`。因此本包落盘 **`locale/en.json` + `locale/zh.json`**，不额外创建无用的 `zh-CN.json`。

`meta.title`：`Graphify workbench` / `Graphify 知识图谱工作台`。`meta.description` 只陈述已实现能力（统计/报告/graph.html/三种构建模式/五种页面导出/CLI 依赖/允许的项目范围含已注册工作区及其子目录），无外链、无 HTML，不声明未验证的指标。`meta.detail` 省略 → 详情页回退包 README；README 中的截图位于 `assets/screenshots/`（已随包分发，详见 `screenshots.json`）。若后续添加 `docs/DETAIL*.md`，需同步在两个 locale 中声明并把文件纳入 `files`。

### 2.5 图标

`icon.svg`：深色圆角底 + 蓝绿渐变连线 + 一个中心 hub、三个叶节点（顶部两叶之间带弧线桥）；`<title>Graphify workbench</title>`、`role="img"`，仅内联 SVG（无 `<image>`/`href`/`<script>`/事件属性），在亮/暗背景上由深色底保证对比度。`package.json` 已导出 `./icon → ./icon.svg`。

## 3. Host HTTP 路由契约（`src/web-routes.ts`）

- 注册：`ctx.webServer.register({ kind: 'prefix', path: '/graphify-workbench', handler(req, res) })`，注册返回 disposer。`registerGraphifyWebRoutes(ctx, deps)` 自己通过 `ctx.effect` 托管注册（若宿主也包一层 effect，重复 disposer 幂等）；`config.web.enabled === false` 时不注册；无/坏 `webServer` 只记日志不抛。`index.ts` 在 `ctx.inject(['webServer'], …)` 中、且 `config.web.enabled` 为真时调用。
- 路由按 `new URL(req.url, 'http://localhost').pathname` 全路径匹配（webServer 不会剥前缀），尾斜杠归一化。
- 响应统一带 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`；JSON 响应带 `content-length`。`graph.html` 额外带 `Content-Security-Policy: sandbox allow-scripts allow-popups allow-downloads allow-forms` 与 `Referrer-Policy: no-referrer`（见 §4）。JSON 响应不设 CORS 头；依赖 webServer 默认 `required` 鉴权（需要已认证 Peer；`Connection` 负责来源与凭据校验）。
- JSON 信封：成功 `{ "ok": true, "value": … }`；失败 `{ "ok": false, "error": { "code": "graphify/…", "message": "…" } }`。

| 方法与路径 | 说明 |
|---|---|
| `GET /graphify-workbench/api/workspaces` | 无需参数。返回 `{ projects: [{ id: string \| null, title: string, path: string }], defaultProject: string }` |
| `GET /graphify-workbench/api/status?path=<project>` | `path` 省略/空 → `config.cwd` 或 `process.cwd()`。返回 status 对象（见下） |
| `GET /graphify-workbench/api/report?path=<project>` | 成功：`200 text/markdown; charset=utf-8`（`GRAPH_REPORT.md` 原文）。缺失：`404 graphify/no-report`；>2 MiB：`413 graphify/report-too-large` |
| `GET /graphify-workbench/graph.html?path=<project>` | 成功：`200 text/html; charset=utf-8` + sandbox CSP。缺失：`404 graphify/no-html`；>20 MiB：`413 graphify/html-too-large`；符号链接越出项目：`403 graphify/artifact-outside-project` |
| `POST /graphify-workbench/api/build` | body `{ mode: 'code' \| 'update' \| 'full', path? }`（`mode` 省略默认 `code`）。调用 `runGraphifyBuild(config, { mode, projectRoot, signal })`；HTTP `200`，`value = { ok, text, exitCode, mode, project }` |
| `POST /graphify-workbench/api/build/jobs` | body `{ mode, path? }`。启动/接上项目后台构建任务（同一项目一个活动任务）；立即返回 `value = { job: BuildJobView, attached: boolean }` |
| `GET /graphify-workbench/api/build/jobs/current?path=<project>` | 返回 `value = { job: BuildJobView \| null }`：活动任务，或持久化的最近一次任务（重启后运行中任务标为 `interrupted`）；`job.log` 为最近 128 KiB 日志尾部 |
| `POST /graphify-workbench/api/build/jobs/cancel` | body `{ path? }`。请求取消活动任务（`AbortSignal` → 杀掉 CLI 进程树）；返回 `value = { job }`，最终状态由后续 `current` 轮询显示为 `cancelled` |
| `GET /graphify-workbench/api/scope?path=<project>` | 返回 `value = { plan: ScopePlan \| null, enabled: boolean }`（读取缓存的计划文件） |
| `POST /graphify-workbench/api/scope/plan` | body `{ path? }`。强制重新盘点并运行 AI 复核（如可用），写入 `.graphifyignore` 托管块；返回 `value = { plan, changed }` |
| `POST /graphify-workbench/api/export` | body `{ format, path? }`（`format` 省略默认 `wiki`；允许 `wiki/html/svg/graphml/obsidian/callflow-html/neo4j/falkordb`）。调用 `runGraphifyExport(config, { format, projectRoot, signal })`；HTTP `200`，`value = { ok, text, exitCode, format, project }`。`svg` 在启动 CLI 前检查 `graph.json`：节点数 > 5,000 时直接返回 `ok=false` 并说明改用 HTML/Wiki/GraphML/Obsidian（上游对全图做 networkx spring 布局，无节点上限，39k 节点 4 分钟未完成）；缺失 `scipy` 时在错误文本前附加中英提示与 `uv tool install "graphifyy[mcp,svg,pdf,office]==0.9.133" --with scipy --force` 修复命令。 |

其它：
- 未知路由 `404 graphify/not-found`；已知路径但方法不符 `405 graphify/method-not-allowed`（带 `Allow` 头）。
- 请求体：必须是 JSON 对象，上限 **1 MiB**；畸形 JSON / 数组/标量 → `400 graphify/invalid-json`；超限 → `413 graphify/body-too-large`（不销毁响应，暂停读取后返回）。
- 参数校验：`mode` 非法或非字符串 → `400 graphify/invalid-mode`；`format` 非法或非字符串 → `400 graphify/invalid-format`；`path` 非字符串 → `400 graphify/invalid-path`（`path` 省略/null 等价于默认项目）。
- CLI 结果语义：构建/导出的非零退出是**已完成的请求**——HTTP `200`，`value.ok=false`，`value.text` 为 CLI 合并输出，`value.exitCode` 为退出码（可能为 `null`）；页面把 `value.ok=false` 渲染为日志“失败”。仅当操作函数意外抛错时返回 `500 graphify/build-failed` / `graphify/export-failed`；其它未捕获错误 `500 graphify/internal`（日志记录）。
- 取消：`POST` 期间监听 `res.on('close')`，若响应尚未结束则 `AbortController.abort()`，透传给 cli-ops 终止子进程。
- 测试缝：`WebRoutesDeps` 额外接受可选 `ops?: { build?, export? }`；默认使用 `cli-ops.ts` 的真实函数，测试可注入假实现验证调用参数与失败透传（`index.ts` 不传）。

### 3.1 status 对象（`value`）

```jsonc
{
  "project": "D:\\…\\project",              // canonical realpath
  "graphPath": "D:\\…\\project\\graphify-out\\graph.json",
  "graphDir": "D:\\…\\project\\graphify-out",
  "hasGraph": true,
  "graphError": null,                        // 有图但不可解析/超限/越界时说明
  "graphBytes": 2534032,                     // graph.json 字节数或 null
  "modifiedAt": "2026-…Z",                   // 或 null
  "version": "0.9.133",                      // graph.graphify_version 或 null
  "stats": {
    "nodes": 2778,
    "edges": 3446,
    "communities": 292,
    "confidence": {
      "extracted": 3446, "inferred": 0, "ambiguous": 0, "total": 3446,
      "edges": { "extracted": 3446, "inferred": 0, "ambiguous": 0 },
      "nodes": { "extracted": 0, "inferred": 0, "ambiguous": 0 }
    },
    "godNodes": [{ "id": "…", "label": "…", "degree": 120 }],      // ≤20；优先 .graphify_analysis.json 的 gods，否则按 links 度数现算
    "communitiesTop": [{ "id": 0, "name": "…", "size": 120, "labels": ["…"] }] // ≤10，按 size 降序
  },
  "artifacts": {
    "report": true, "html": false, "wiki": false, "graphJson": true, "analysis": true,
    "reportPath": "…\\GRAPH_REPORT.md", "htmlPath": "…\\graph.html",
    "wikiPath": "…\\wiki\\index.md", "graphJsonPath": "…\\graph.json",
    "analysisPath": "…\\.graphify_analysis.json"
  },
  "freshness": { "state": "fresh", "reason": "…", "changedFilesCount": 0, "…": "…" }, // checkGraphFreshness(project) 原样
  "runtime": { "available": true, "command": "C:\\…\\graphify.exe", "source": "installed", "version": "0.9.133", "remediation": "" },
  "config": { "toolMode": "full", "guard": { "mode": "soft", "nudgeCap": 3 } }
}
```

- 无图：`hasGraph=false`，`stats` 为全零/空列表，`artifacts.*` 全 false，`freshness.state='unknown'`。
- 损坏/超限 graph.json：`hasGraph=true`、`graphError` 为说明、`stats` 为零，页面显示警告并仍允许重建。
- 统计来自 `graph.json` 自行解析（节点/links 或 edges/关系计数；`EXTRACTED/INFERRED/AMBIGUOUS` 大小写不敏感）；`/api/status` **不**调用 MCP、不 spawn 除版本探测外的进程；版本探测 `getDetectedGraphifyVersion()` 带 60 秒进程内缓存。新鲜度来自 `checkGraphFreshness(project, options?)`，异常降级为 `{state:'unknown', reason}`；过期时附带 `autoUpdate` 结构化资格（`kind: eligible | requires-full-refresh | unknown | unsupported-target`、变更数、非代码变更样本），页面据此内联解释“为什么构建完成后仍显示已过期”，不解析英文 reason。
- runtime 来自 `resolveGraphifyCliRuntime(config, { operation:'build', projectRoot, flags: [] })`：`available/command/source`，缺失时给 `remediation`（安装/`cliCommand` 指引）。`version` 取解析结果或缓存探测。

### 3.2 权限边界与路径安全

- **允许的项目**（其余一律 `403 graphify/path-not-allowed`）：每个允许根都同时覆盖**该根及其内部任意子目录**（monorepo 包、工作区内的插件 checkout 等）。
  - `ctx.get('workspaceRegistry')` 注册的 workspace 主目录。DSH 0.4.0-rc.1 实际形状：`Workspace { id, defaultEnvironmentId, title, … }`，主目录通过 `registry.environments.mainDirectory(ws.defaultEnvironmentId)` 取得（`list()` 返回项本身不含目录字段）；兼容 fake/旧形状的 `workspace.mainDirectory` / `workspace.path` 回退。
  - `resolveByPath(canonicalPath)` 返回 workspace 的路径（作为 `list()` 遗漏时的补充）。
  - `config.cwd`（若配置）。
  - `process.cwd()` **仅当**既没有已注册 workspace、也没有 `config.cwd` 时作为回退根；不再无条件加入允许列表，避免宿主启动目录（可能是 home 或盘根）被隐式放开。
- 规范化：`path.resolve` → 必须存在且为目录 → `fs.realpathSync.native`；Windows 下按小写比较；相对路径直接 `400 graphify/invalid-path`；含 NUL 同样 400；不存在/非目录 `404 graphify/project-not-found`；`..` 穿越后若落到非允许目录即 403。
- **产物路径固定**在 `<project>/graphify-out/` 下：`graph.json`、`GRAPH_REPORT.md`、`graph.html`、`wiki/index.md`、`.graphify_analysis.json`。请求不能指定文件名；Web 路由不读取 `config.graphPath` 自定义路径，也不跟随 `graphify-out` 指向项目外的符号链接（realpath 后必须以项目根为前缀，否则 403；graph.json 越界按不可读处理，`graphError` 说明）。
- **大小上限**：报告 2 MiB、graph.html 20 MiB、graph.json 统计读取 256 MiB、分析 sidecar 2 MiB、JSON 请求体 1 MiB。读取前先 `stat` 判断（报告/HTML），避免大文件进内存；超限返回 413 JSON（JSON 路由）或对应错误码。整工作区建图可能产出数十 MB 的 graph.json（实测 7.5k 文件工作区约 69 MB），因此统计读取上限按整工作区规模设定。
- **不执行 shell**：路由只把校验后的 `mode`/`format` 与 canonical `projectRoot` 传给 `runGraphifyBuild`/`runGraphifyExport`；无字符串拼接命令、无 `child_process` 调用、无任意参数透传。构建/导出被限制在允许的项目根内。
- **graph.html 隔离**：`graphify` 生成的 HTML 含内联脚本并会从 `unpkg.com` 加载 `vis-network`。路由以 `Content-Security-Policy: sandbox allow-scripts allow-popups allow-downloads allow-forms` 返回，使页面处于不透明源（无法读取 DSH 源的 API/凭据/存储），同时保留脚本执行与外链脚本加载；工作台通过**同源 iframe**（`.gwb-viewer-frame`，同样带 `sandbox` 属性）在 DSH 窗口内打开它，因此沿用 Electron 会话的认证 Cookie。残余风险：页面仍可在浏览器中向外部发起网络请求（如 CDN）；如需完全离线，请用 graphify 的离线资源版本或联系上游。
- **鉴权**：路由不设 `auth: 'anonymous'`，沿用 webServer 默认 `required`（需已认证 Peer）；未带凭据的请求由 webServer/Connection 拒绝并附 `no-store`。页面 fetch 使用 `credentials: 'same-origin'`。

## 4. 验收要点（视觉与行为）

> 以下为安装到 DSH 0.4.0-rc.1 后的检查清单。**2026-12-28 已在真实 DSH Desktop 0.4.0-rc.1 宿主完成**浅色主题、中文界面、1638×1042 的视觉验收：侧栏 `Graphify` 入口、空态、有图工作台、构建中、构建完成五态实拍见 `verify/screenshots/00–04` 与 `assets/screenshots/`。深色主题、英文界面、≤900px / ≤640px 响应式，以及 `graph.html` 在 CSP sandbox 下的 vis-network 实际交互仍待验证。

功能：
1. 侧栏出现 `Graphify` 图标条目（order 40），点击打开主面板；侧栏 label 恒为 `Graphify`（中英一致），主面板文案随语言即时切换（中文为主、英文镜像）；Plugin Manager 中元数据标题显示为 `Graphify 知识图谱工作台` / `Graphify workbench`。
2. 首次打开：URL 无 `?path` 时选中第一个已注册工作区（或默认项目）；路径输入框显示同一路径；刷新后记住上次项目。
3. 无图项目：空态 + “开始构建”；点击后日志出现运行态→完成/失败；成功后有图项目显示 5 个 tile、徽章、上帝节点/社区、报告开关与交互图链接。
4. 有图项目：数字与 `graph.json` 一致（节点/边/社区/大小/置信度）；God nodes 与社区 Top 按度数/大小排序；`GRAPH_REPORT.md` 可展开/收起并滚动；`graph.html` 在工作台内嵌查看器中打开且交互图可渲染、Esc/关闭返回工作台；缺失时按钮禁用并提示可用 HTML 导出生成。
5. 无 CLI：显示缺失提示与安装命令（`runtime.remediation`）；构建/导出按钮禁用；无图时不显示空态构建按钮。
6. 未注册路径：输入 `D:\Windows` 或其它非工作区绝对路径 → 红色错误提示 + “只能访问已注册的工作区”提示 + 重试；下拉框仍可选已注册项目恢复。
7. 构建/导出失败（如 full 缺 API Key）：HTTP 200 但日志标记“失败”并展示 CLI 文本；不把旧图清空。
8. 切换项目：报告关闭、日志清空、旧请求不覆盖新项目状态。

视觉/主题：
9. 浅色与深色主题下文字、边框、tile、chips、按钮、日志/报告 `pre`、错误提示均有足够对比；页面只用 `--dsw-alias-*` / `--dsw-specific-sidebar-fill` token（测试枚举校验，无未知 token、无 hex 颜色）；图标为唯一自带色彩的美术资源。
10. 宽屏（≥1040px）：内容居中最大 1040px；God nodes / 社区两栏等宽。900px 以下变单栏；640px 以下路径行换行、下拉/输入占满一行、按钮不溢出，无横向滚动条。
11. 长项目路径/长节点名：输入框、元信息行可折行/省略而不撑破布局；列表名称单行省略并带 `title`。
12. 键盘/无障碍：Tab 可达所有按钮/下拉/输入/报告与日志滚动区；可见 `focus-visible` 轮廓；`section[aria-label=Graphify]`、`aria-busy`、错误 `role=alert`、日志 `aria-live=polite`；`prefers-reduced-motion` 下 spinner 不旋转。
13. 组件卸载（切走 main 面板/刷新页面）：`<style>` 被移除、无遗留监听/定时器、无控制台报错。

## 5. 测试与验证

```powershell
cd D:\MyProject\研究学习\DSH插件\dsh-graphify-workbench
node --test test/web-routes.test.ts test/client.test.ts
```

- `test/web-routes.test.ts`：fake `ctx.webServer` 捕获路由与 disposer；临时 workspace + fake `graph.json`/`.graphify_analysis.json`/报告/HTML 验证 `/api/workspaces`（注册表形状、去重、`config.cwd`/`process.cwd` 兜底、registry 抛错降级）、`/api/status`（统计、置信度、god nodes 优先 sidecar 与按 links 计算两种、社区排序、空项目、损坏 JSON 降级、真实 2.5 MB fixture、`resolveByPath` 补充）、越界/不存在/相对路径/穿越 403/404/400、报告/HTML 的 200/404/413、HTML sandbox 头、符号链接越界 403、`POST /api/build` 与 `/api/export` 的模式/格式校验、禁止项目拒绝、1 MiB body 限制、畸形 JSON、405、CLI 结果透传、抛错 500、`signal` 透传与 ops 调用参数。
- `test/client.test.ts`：VM 加载 `client.js`（fake `__ModuleLoader__`）验证 id、只 require `react`、无宿主包/无外链/无 ESM、`inject/apply`、字典经 `ctx.effect` 注册且 zh/en 键集一致、双槽位 id 对齐与 label、侧栏 icon、`ctx.locale` 缺失时的 zh/en 检测与占位符回退、hook shim 下页面首次渲染文案/输入/加载态与 theme token 白名单、API 前缀/6 条路由与服务端一致、关键动作与清理代码存在、locale 元数据与 icon 资源约束。
- 说明：`src/web-routes.ts` 依赖 `src/cli-ops.ts` 与 `checkGraphFreshness`/`resolveGraphifyCliRuntime`；集成后全仓 `pnpm run typecheck` 为 0 错误。
- 真实 CLI 探针（2026-12-28，临时目录；不作为默认测试，避免依赖本机 CLI）：经真实路由 `POST /api/build {mode:'code'}` → `runGraphifyBuild` → `graphify 0.9.133` 成功（约 3.6 s，HTTP 200，`value.ok=true, exitCode=0`），随后 `/api/status` 读出 5 nodes / 7 edges / 2 communities、`freshness.state='fresh'`、`artifacts.report/html=true`；`POST /api/export {format:'wiki'}` 成功且 status 中 `artifacts.wiki=true`；`/api/report` 返回 200 markdown（1090 B），`/graph.html` 返回 200 HTML（31 KB）。`/api/status` 对仓库自带 2.5 MB 真实 fixture 也能正确解析（2778 nodes / 3446 edges / 292 communities，约 1.3 s 首次、含 freshness 扫描）。
- 真实宿主验收（2026-12-28）：在 DSH Desktop 0.4.0-rc.1 中安装并启用后，侧栏出现 `Graphify` 入口并打开工作台；空态项目显示空态与“开始构建”；切到本插件仓库子目录后显示 1,615 节点 / 3,463 边 / 93 社区 / 1.3 MB / 99% 置信度、产物徽章、God nodes、社区 Top；点击“构建索引”后日志显示 `graphify update` 完成、统计刷新为 1,615 节点 / 3,465 边 / 98 社区。首次截图时（修复前）全局 `.gwb-warn`/`.gwb-off` 类缺失，导致“推断/存疑/已过期”圆点同灰；修复后重拍见 `assets/screenshots/`。
- 仍未验证：真实 key 下的 `full` 语义抽取、深色主题、英文界面、≤900/640px，以及 macOS / 本地 Linux 运行（Linux 由 GitHub Actions 覆盖测试）。`graph.html` 在 CSP sandbox 下经站内 iframe 的交互渲染已于 v0.2.2 在真实 DSH Desktop 宿主验证（2,429 个社区节点渲染成功）。
