# dsh-graphify-workbench v0.2.2 — 真实宿主验收记录

- 日期：2026-12-29（Asia/Shanghai）
- 环境：Windows 11 + DSH Desktop 0.4.0-rc.1；验收前期为插件 v0.2.2 工作树热重载于本机 profile（`link:D:\MyProject\研究学习\DSH插件\dsh-graphify-workbench`），最后改为从 GitHub Release 安装 `github:lion231226/dsh-graphify-workbench#v0.2.2` 并复核（见 §2.5）；Graphify 引擎 `C:\Users\81521\.local\bin\graphify.exe` v0.9.133，其 uv 工具环境另装 `scipy 1.18.1`
- 验收工作区：`D:\MyProject\Dokimel AI`（真实在用工作区；`graph.json` 69,289,130 bytes，39,410 节点 / 70,794 边 / 2,429 社区 / 66 MB / 96% 置信度）
- 目的：修复用户报告的「打开交互没反应、导出/Wiki 没反应、导出导出不了」，并在真实 DSH 宿主上逐项复验。

## 1. 结论

| 用户看到的现象 | 根因 | 修复 | 真实宿主复验 |
| --- | --- | --- | --- |
| 点击「打开交互图」没反应 | 按钮是 `<a target="_blank">`；Electron 主进程把 http(s) 外链交给系统浏览器，而桌面会话凭证只在 DSH 会话内，外部浏览器访问受保护的 `graph.html` 路由失败 | 改为站内模态查看器 `.gwb-viewer`：同源 `iframe` 加载 `graph.html`（`sandbox="allow-scripts allow-popups allow-downloads allow-forms"`），带加载遮罩、重新加载、关闭与 Esc 关闭 | 加载遮罩 → 交互图在 DSH 窗口内渲染 **2,429 节点 / 2,519 边 / 2,429 社区**；关闭回到工作台（截图 19、20） |
| 点击导出/Wiki「没反应」 | 导出其实已在后台跑完（Wiki 2,439 篇文章、HTML 1.4 s、GraphML 7.3 s / 60,647,828 bytes、Obsidian 57.6 s / 41,839 篇），但结果只出现在页面最底部日志卡，页面不滚动，工具栏下方没有任何反馈 | 工具栏下方新增 `.gwb-export-notice` 状态条（运行中/完成/失败，`role=status` 或 `role=alert`，`aria-live=polite`），自动滚入视野，显示结果摘要行，完整输出仍留在日志卡；切换项目时清空 | HTML：运行中 →「导出完成：交互 HTML」，摘要 `graph.html written (aggregated: 2429 community nodes, 2519 cross-community edges)`；Wiki：「导出完成：Wiki 文章」，摘要 `Wiki: 2439 articles written to graphify-out/wiki/…`（截图 21–23） |
| SVG 导出「导出不了」 | ① `graphifyy[svg]` 只声明 matplotlib，networkx spring 布局还需要 `scipy`，缺依赖直接失败；② 上游 `export svg` 对全部节点跑 spring 布局且没有节点数上限，39,410 节点图的导出 4 分钟以上仍未完成 | ① 本机工具环境装入 `scipy 1.18.1`，缺依赖报错追加可执行的 `uv tool install "graphifyy[mcp,svg,pdf,office]==0.9.133" --with scipy --force` 提示；② 超过 5,000 节点在启动 CLI 前直接跳过，中英文说明原因并推荐 HTML/Wiki/GraphML/Obsidian（`graphify_export` 工具描述同步） | 小图（1,684 节点）`graph.svg` 4,576,869 bytes，27.5 s 成功；大图点击 SVG 约 2 s 内出现失败状态条，未启动 `graphify export svg` 进程（截图 24） |
| 禁用再启用插件后工作台 404 | 热重载时新模块先挂载、旧模块后释放；同一 `/graphify-workbench` 前缀重复注册会失败，新挂载丢失，旧挂载随后注销路由 | `registerGraphifyWebRoutes` 引入进程级 route hub（按 `webServer` 对象）：只保留一个前缀注册，重挂载时替换 handler，最后一个挂载释放时才注销；注册冲突时重试 | 禁用 → 启用 → F5 → 点击 Graphify：页面正常加载，显示 39,410 / 70,794 / 2,429 / 66 MB / 96%（截图 25） |

## 2. 真实宿主验收过程与实测

### 2.1 站内交互图查看器

- 在 Graphify 工作台（`Dokimel AI`）点击「打开交互图」。
- 约 1 s 内出现模态查看器：标题「交互图」、副标题「在窗口内打开 graph.html 交互视图；关闭后回到工作台。」、右上「重新加载 / 关闭」，中间加载遮罩「正在加载交互图…」，底部提示「加载较慢时请检查网络：交互视图需要从 unpkg.com 获取 vis-network。」（截图 19）。
- 约 9 s 后（vis-network 从 unpkg.com 加载完成）图形渲染完成：2,429 个社区节点、2,519 条跨社区边，含 Light/Dark/System 切换、节点搜索、NODE INFO 与 COMMUNITIES 侧栏；右下角显示 `2429 nodes · 2519 edges · 2429 communities`（截图 20）。
- 点击「关闭」回到工作台，导出格式与状态保持原样。
- 隔离：外层 iframe 与路由响应均带 `sandbox="allow-scripts allow-popups allow-downloads allow-forms"`，页面处于不透明源，无法读取 DSH 源 API/凭据/存储；仍可从 unpkg.com 加载 vis-network。

### 2.2 导出状态条

- 选择「交互 HTML」→ 点击「导出」：工具栏下方立即出现运行中状态条「正在导出 交互 HTML…」+ 提示「大型图谱可能需要数十秒，完成后会在这里显示结果；完整日志保留在页面底部。」（截图 21）；约 4 s 后变为绿色成功状态条「导出完成：交互 HTML」，摘要 `graph.html written (aggregated: 2429 community nodes, 2519 cross-community edges)`，提示「结果已写入项目的 graphify-out/ 目录；详细输出见下方“构建日志”。」（截图 22）。
- 选择「Wiki 文章」→ 点击「生成 Wiki」：运行中状态条随即出现；约 20 s 后成功状态条「导出完成：Wiki 文章」，摘要 `Wiki: 2439 articles written to graphify-out/wiki/…`（截图 23）。
- 选择「SVG 图」→ 点击「导出」：约 2 s 内出现红色失败状态条「导出失败：SVG 图」，正文为中英双语：`Graphify export svg skipped: 39,410 nodes exceed the 5,000-node SVG layout limit; use HTML, Wiki, GraphML, or Obsidian instead.` + `提示：节点数 39,410 超过 5,000，SVG 布局会极慢甚至超时，请改用 HTML、Wiki、GraphML 或 Obsidian。`，提示「完整错误输出见下方“构建日志”。」（截图 24）。随后检查进程表，没有 `graphify export svg` 进程。
- 之前验证过的 GraphML（7.3 s，60,647,828 bytes）与 Obsidian（57.6 s，41,839 篇）走同一状态条；完整输出仍在日志卡。

### 2.3 SVG 依赖与小图实测

- `graphifyy[svg]` 只声明 matplotlib；真实运行 `graphify export svg` 报 `No module named 'scipy'`（networkx `spring_layout` 需要 scipy）。
- 向 uv 工具环境安装：`uv pip install --python "C:\Users\81521\AppData\Roaming\uv\tools\graphifyy\Scripts\python.exe" scipy` → `scipy==1.18.1`。
- 在插件仓库（1,684 节点）运行 `graphify export svg`：exit 0，27.5 s，`graphify-out/graph.svg` 4,576,869 bytes；同时输出上游的 CJK 字体缺字警告（不影响节点/边生成）。
- 大图（39,410 节点）：安装 scipy 后直接运行 `graphify export svg` 4 分钟以上仍未完成（CPU 持续占用；已终止），确认上游没有节点数上限。插件改为在启动前读取 `graph.json` 的节点数，超过 `SVG_EXPORT_MAX_NODES = 5000` 时立即返回上述双语提示。

### 2.4 热重载 / 禁用再启用后的路由

- 复现：在已有 Graphify 页面的 DSH 中反复禁用/启用插件并 F5，旧行为下新模块因前缀重复注册失败，旧模块释放后 `/graphify-workbench` 返回 404。
- 修复后：`set_plugin` 禁用 → 启用 → F5 → 点击侧栏 Graphify，页面完整加载（截图 25）；随后又成功完成一次「打开交互图」和 HTML 导出，证明路由与新模块实例都在工作。
- 单测 `keeps one route across an overlapping remount and releases it only after the last mount` 覆盖：重叠挂载只保留一个注册、旧挂载释放后路由仍返回 200、最后一个挂载释放才注销、之后可重新注册。
- 仍建议：正常升级/安装插件后重启 DSH；热重载是尽力而为，若页面仍是旧版请重启。

### 2.5 GitHub 安装副本复核（v0.2.2）

- 从 profile 移除本地 link，改为安装 `github:lion231226/dsh-graphify-workbench#v0.2.2`：`pnpm` 解析到 `dsh-graphify-workbench 0.2.2`。
- 安装副本核对（`~/.dsh/profiles/desktop/node_modules/dsh-graphify-workbench`）：`package.json` 版本 `0.2.2`；`lib/web-routes.js` 含 `Symbol.for('dsh-graphify-workbench.web-route-hubs.v1')`；`lib/cli-ops.js` 含 `SVG_EXPORT_MAX_NODES = 5000` 与双语跳过提示；`lib/version.js` 回退 `0.2.2`；`client.js` 含 `.gwb-viewer`、`.gwb-export-notice`、`summarizeExportText`。
- `graphify_status`（未 probe）报 `Plugin: dsh-graphify-workbench v0.2.2`。
- F5 后点击侧栏 Graphify：工作台正常加载，显示 39,410 节点 / 70,794 边 / 2,429 社区 / 66 MB / 96%（截图 26）。
- 点击「打开交互图」：模态查看器内渲染 2,429 节点 / 2,519 边 / 2,429 社区，关闭后回到工作台（截图 27）。

## 3. 本轮修复清单（v0.2.2）

| 范围 | 文件 | 变更 |
| --- | --- | --- |
| 站内查看器 | `client.js` | 工具栏「打开交互图」由外链改为 `button` + `openViewer`；新增 `viewer` 状态与 `.gwb-viewer` 模态（iframe、加载遮罩、重新加载/关闭、Esc、滚动锁定）；移除 `target="_blank"` / `window.open`；新增中英文 `viewer*` 字典与样式 |
| 导出反馈 | `client.js` | 新增 `exportNotice` 状态与工具栏下方 `.gwb-export-notice` 状态条（运行中/完成/失败、自动滚入视野、`summarizeExportText` 摘要行、`setExportNotice`）；错误也写入状态条；切换项目时清空；新增中英文 `export*` 字典与样式 |
| SVG 守护 | `src/cli-ops.ts` | `SVG_EXPORT_MAX_NODES = 5000`；`inspectSvgExportGuard` 在 `runGraphifyExport` 与 `/graphify export svg` 启动 CLI 前检查节点数；`looksLikeMissingScipy` / `withSvgExportHint` 为缺 scipy 的失败追加修复命令；`src/cli-tools.ts` 的 `graphify_export` 描述同步 |
| 路由稳定性 | `src/web-routes.ts` | 进程级 `WEB_ROUTE_HUBS_KEY` route hub（`WeakMap<webServer, {handler, unregister, mounts}>`）；单前缀注册、handler 替换、引用计数释放、注册失败重试；每个挂载独立 `ownedJobs` 清理 |
| 文档 | `docs/UI.md` | 工具条/查看器/导出状态条/SVG 守护/iframe 隔离与验证清单更新 |
| 回归测试 | `test/client.test.ts`、`test/cli-ops.test.ts`、`test/web-routes.test.ts` | 查看器与状态条源码/渲染断言；scipy 提示；>5,000 节点跳过且不启动 CLI；重叠挂载路由 |

版本号、README 安装链接/验证行、`docs/CONTRACTS.md`、`CHANGELOG.md` 已更新到 v0.2.2。

## 4. 测试与构建

```
pnpm run typecheck   # tsc --noEmit, pass
pnpm run build       # tsc, pass
node --test "test/*.test.ts"
# tests 397 / suites 68 / pass 392 / fail 0 / cancelled 0 / skipped 5 (env-gated real CLI)
```

与 v0.2.1（394 / 389 pass / 5 skipped）相比新增 3 个测试（cli-ops 2：scipy 提示、大图 SVG 跳过；web-routes 1：重叠挂载），`client.test.ts` 在现有用例中扩展了查看器与状态条断言。

## 5. 已知限制与未验证项

- **交互图仍依赖 unpkg.com**：`graph.html` 从 `unpkg.com` 加载 `vis-network`；离线或网络慢时查看器会停在加载遮罩/提示行。iframe 已 sandbox，无法读取 DSH 数据，但页面仍可发起外发请求。
- **SVG 大图被有意跳过**：5,000 节点上限是插件侧守护（上游无上限）。超过时不会生成 `graph.svg`，而是给出双语提示；小图导出还会有 CJK 字体缺字警告。
- **scipy 装在机器上的 Graphify 工具环境**，不是插件仓库的一部分；在另一台机器上要导出 SVG，需要在其 Graphify 环境执行 `uv tool install "graphifyy[mcp,svg,pdf,office]==0.9.133" --with scipy --force`。
- **导出是同步请求**（单次 HTTP 调用），大图导出期间状态条显示运行中；没有取消按钮。GraphML / Obsidian 等产物很大（GraphML 60.6 MB；Obsidian 41,839 篇），需等待数十秒。
- **热重载**：route hub 解决了禁用/启用与 HMR 的路由重复注册问题；仍建议升级插件文件后重启 DSH，若页面行为仍是旧版请重启。
- **未跑整工作区的 `full` 语义抽取**（本次仍是 `code` 模式构建的图）；`graphify_status` 对会话工作区之外的项目仍受 `allowExternalProjects` 限制（工作台页面不受此限制，可在允许的工作区列表里操作）。

## 6. 证据索引

| 证据 | 位置 |
| --- | --- |
| 站内查看器加载态 | `verify/screenshots/19-v0.2.2-inapp-viewer-loading.jpg` |
| 站内查看器渲染完成（2,429 节点 / 2,519 边 / 2,429 社区） | `verify/screenshots/20-v0.2.2-inapp-viewer-rendered.jpg` |
| HTML 导出运行中状态条 | `verify/screenshots/21-v0.2.2-export-html-running.jpg` |
| HTML 导出完成状态条与摘要 | `verify/screenshots/22-v0.2.2-export-html-done.jpg` |
| Wiki 导出完成状态条（2,439 篇） | `verify/screenshots/23-v0.2.2-export-wiki-done.jpg` |
| 大图 SVG 守护失败状态条（中英双语） | `verify/screenshots/24-v0.2.2-export-svg-guard.jpg` |
| 禁用再启用后工作台路由仍可用 | `verify/screenshots/25-v0.2.2-route-after-reenable.jpg` |
| GitHub 安装副本 v0.2.2 工作台页面（39,410 / 70,794 / 2,429 / 66 MB / 96%） | `verify/screenshots/26-v0.2.2-github-install-page.jpg` |
| GitHub 安装副本 v0.2.2 站内查看器（2,429 节点 / 2,519 边） | `verify/screenshots/27-v0.2.2-github-install-viewer.jpg` |
| 小图 SVG 产物（1,684 节点，4,576,869 bytes） | 插件仓库 `graphify-out/graph.svg`（不入库）；命令输出 `graph.svg written` |
| 修复代码与测试 | `client.js`、`src/cli-ops.ts`、`src/cli-tools.ts`、`src/web-routes.ts`、`test/client.test.ts`、`test/cli-ops.test.ts`、`test/web-routes.test.ts` |
| 设计/契约说明 | `docs/UI.md`、`docs/CONTRACTS.md`、`CHANGELOG.md`（[0.2.2]） |

## 7. 发布记录

- 提交：`a1c2684`（`fix: in-app interactive graph viewer, export status banner, SVG guard, and reload-safe route (v0.2.2)`），已推送 `main`。
- 标签：`v0.2.2`，已推送。
- Release：<https://github.com/lion231226/dsh-graphify-workbench/releases/tag/v0.2.2>
- 资产：`dsh-graphify-workbench-0.2.2.tgz`，720,694 bytes，SHA-256 `91251197ca9abc8d058c82793aad2b59f8f1cec778dc3324cef8e0c13601d741`。
- CI：GitHub Actions `ci` run `52344369107`（push `a1c2684`）**success**；日志确认 `tests 397` / `pass 392` / `fail 0` / `skipped 5`。
- 本机 profile 最终安装源：`github:lion231226/dsh-graphify-workbench#v0.2.2`（不再是本地 link）；安装副本与真实宿主复核结果见 §2.5。
- 市场 PR：awesome-dsh-plugin/awesome-dsh-plugin#27587 的条目 tarball 与描述已更新到 v0.2.2（fork 分支 `add-dsh-graphify-workbench`，提交 `f854d9c8`），PR 正文同步更新。
