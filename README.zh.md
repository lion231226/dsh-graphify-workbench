# dsh-graphify-workbench

把 **Graphify** 代码知识图谱以 DSH 原生插件的方式接进 DeepSeek Harness（DSH）：建图、查询、可视化、导出、自动保鲜，并让 Agent 在 grep 源码前先查图谱。

> 融合了社区 DSH-Graphify 实践（QuantumKuba、clrockrock、Jov3c，MIT）与 Graphify 上游（Apache-2.0）。署名见 [NOTICE](./NOTICE)。

## 能力

- **原生工具**（模型可调用，按会话工作区解析项目）：
  - `full` 模式暴露 Graphify MCP 全部工具：`graphify_query_graph`、`graphify_affected`、`graphify_get_node`、`graphify_get_section`、`graphify_get_neighbors`、`graphify_get_community`、`graphify_god_nodes`、`graphify_graph_stats`、`graphify_shortest_path`、`graphify_import_cycles`、`graphify_list_prs`、`graphify_get_pr_impact`、`graphify_triage_prs`；`compact` 模式保留六个高频 MCP 工具（`query_graph`、`affected`、`get_node`、`get_section`、`get_neighbors`、`shortest_path`）、常驻的 `graphify_status`/`graphify_capabilities`/`graphify_call`/资源工具以及 `graphify_build`。
  - `graphify_status`：运行时、图谱统计、产物、新鲜度、连接诊断。
  - `graphify_build`：`code` / `update` 走本地 AST（无 LLM）；`full` 走无头 `graphify extract`（AST + 语义抽取，需要 LLM 后端 key）。
  - `graphify_export`：`html`、`svg`、`graphml`、`obsidian`、`wiki`、`callflow-html`、`neo4j`、`falkordb`。
  - `graphify_lookup`：便宜的 `file:line` 查询：`def`、`callers`、`callees`、`chain`、`importers`、`tests`、`outline`。
  - `graphify_advanced`：覆盖其余 CLI 面的受限动作：聚类、社区命名、tree、reflect、save-result、merge-graphs、全局图、git hook、add URL、clone 仓库、PR 面板、benchmark、check-update、diagnose、provider list。
  - `graphify_call` / `graphify_capabilities` / 资源类工具（`graphify_project_resource`、`graphify_resource`）。
- **`/graphify` 命令**：`status`、`build [code|update|full]`、`update`、`export`、`query`、`path`、`explain`、`affected`、`lookup`、`adv` 等由 Host 直接执行，不进模型回合。
- **Web 工作台**：侧栏 **Graphify** 页面，含统计、置信度构成、god nodes、社区 Top、`GRAPH_REPORT.md` 预览、原版交互 `graph.html`、构建/增量更新/全面抽取/导出按钮与日志。自包含 React，跟随 DSH 主题 token。
- **Always-on 引导**：只有会话项目存在图谱时才渲染的 prompt 段，加上工具前置守卫：
  - `soft`（默认）：不拦截，按会话限额注入“先查图再读源”的提醒；
  - `strict`：每会话首次源码读取/搜索直接拒绝并重定向到图工具，之后放行。
- **可选自动索引**：`autoIndex.mode: "watch"` 监听活跃项目（防抖、最小间隔、按项目共享队列）并运行 `graphify update`。
- **DSH 版 `graphify` 技能**：按需加载；覆盖全量建图流程，包括没有 API key 时用 DSH 子代理对 docs/PDF/图片做语义抽取。
- **运行时供给**：支持 PATH、`~/.local/bin`（Windows `.exe`）、显式 `cliCommand`、或 `uv run --with graphifyy==<version>`；`autoProvision: true` 时缺失即执行一次 `uv tool install "graphifyy[mcp]==<graphifyVersion>"`。

## 前置条件

- DSH **0.4.0-rc.1**（0.4 线，`engines.dsh: ^0.4.0-rc.1`），Node.js ≥ 22.18。
- Graphify 引擎 **0.9.133**（默认固定版本）：
  ```sh
  uv tool install "graphifyy[mcp]==0.9.133"
  ```
  需要 PDF/Office/视频/Leiden 时追加对应 extras（`pdf`、`office`、`video`、`leiden`）。代码图不需要 API key；`graphify_build full` 需要 LLM 后端 key（如 `DEEPSEEK_API_KEY`；`graphify extract --backend` 也接受 Gemini/Kimi/Claude/OpenAI/Ollama）。
- Python 3.11.5–3.14 + uv（仅用于安装/运行 Graphify 引擎）。

## 安装

**DSH Desktop / `dsh web` 插件管理**

1. 插件 → 安装插件 → 填入 GitHub Release tarball 或仓库源：
   - `https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.1.0/dsh-graphify-workbench-0.1.0.tgz`
   - 或 `github:lion231226/dsh-graphify-workbench`
2. 若不开 `autoProvision: true`，先安装上面的 Graphify 引擎。
3. 重启/重载 DSH；对 Agent 说 `graphify_status`，或打开侧栏 **Graphify**。

**CLI**

```sh
dsh plugin --profile <profile> add -w "https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.1.0/dsh-graphify-workbench-0.1.0.tgz"
```

首次使用：说“给这个项目建图”，或跑 `/graphify build code`，或点页面上的“构建索引”。

## 配置

全部可选，在 profile patch 的行 config（或插件配置界面）里改。

| 键 | 默认 | 含义 |
|---|---|---|
| `toolMode` | `full` | `full` 全部工具（22 个）；`compact` 六个高频 MCP 工具 + 常驻 status/capabilities/call/资源 + `graphify_build`（12 个） |
| `enablePromptSection` | `true` | 注册按图存在与否渲染的指引段 |
| `guard.mode` | `soft` | `off` / `soft` / `strict` 工具前守卫 |
| `guard.nudgeCap` | `3` | soft 模式每会话提醒上限 |
| `freshness.mode` | `warn` | `off` / `warn` / `auto`（查询前做增量更新） |
| `autoIndex.mode` | `off` | `watch` 编辑后自动更新（需已有图）；`debounceMs` 20000，`minIntervalMs` 180000 |
| `web.enabled` | `true` | 注册工作台 API / 路由 |
| `autoProvision` | `false` | 运行时缺失且有 uv 时自动安装一次固定版本的 `graphifyy[mcp]` |
| `graphifyVersion` | `0.9.133` | uv fallback / 自动安装的固定版本 |
| `command`、`args` | `auto` | 显式指定 MCP server 可执行文件 |
| `cliCommand`、`cliArgs` | — | 显式指定 Graphify CLI |
| `graphPath` | 自动 | 指定 `graph.json` |
| `cwd` | — | 会话没有 cwd 时的回退项目目录 |
| `allowExternalProjects` | `false` | 允许模型工具访问会话工作区之外的项目 |
| `timeoutMs` | `60000` | 单工具超时 |

测试/非标准布局的环境变量覆盖：`DSH_GRAPHIFY_HOME`（查找 `~/.local/bin` 与 Graphify home 时用的用户目录）、`DSH_GRAPHIFY_UV_BIN`（显式 uv tool bin 目录）。

## 使用

- **架构问答**：“哪些模块是枢纽？”“A 怎么连到 B？”“改 X 会影响什么？”
- **建图**：`/graphify build code`（或页面按钮）是本地 AST；`/graphify update` 增量；`/graphify full` 走无头语义抽取（需要后端 key）。没有 key 时加载 `graphify` 技能，让 Agent 用 DSH 子代理驱动抽取。
- **导出**：`/graphify export wiki`、`graphify_export` 工具，其余格式走 `graphify_advanced`。
- **页面**：侧栏 Graphify → 选/填已注册工作区路径 → 查看或构建。

## 界面截图

以下为 DSH Desktop 0.4.0-rc.1 真实宿主实拍——工作台页面直接渲染在 DSH 侧栏槽位中：

![Graphify 知识图谱工作台（有图状态）](verify/screenshots/02-workbench-populated.jpg)

| 空项目 | 构建完成 |
| --- | --- |
| ![空态](verify/screenshots/01-graphify-empty-state.jpg) | ![构建完成](verify/screenshots/04-page-build-complete.jpg) |

## 安全与限制

- 插件不改源码；Graphify 只写 `graphify-out/`。
- 默认模型工具只能访问会话工作区（`allowExternalProjects: true` 可放开）；Web 路由只接受已注册工作区（及其内部目录）、固定 `graphify-out` 路径，读取有大小上限。
- 语义抽取（`full` 或技能模式下 docs/PDF/图片）会把选中文档内容发给所配置的后端；代码抽取完全本地。
- 插件依赖外部 Python 的 Graphify 引擎与 uv，不打包 Python。
- Graphify CLI 输出格式可能随上游版本漂移；默认固定 `0.9.133`。已在 Windows 11 + DSH `0.4.0-rc.1` 验证。

## 开发

```sh
pnpm install
pnpm run typecheck
pnpm run build        # tsc → lib/
pnpm test             # node --test test/*.test.ts（先 build）
GRAPHIFY_E2E=1 node --test test/build-e2e.test.ts
```

模块地图见 [docs/CONTRACTS.md](./docs/CONTRACTS.md)，工作台 API 见 [docs/UI.md](./docs/UI.md)。

## 署名与许可

本插件为 MIT，见 [LICENSE](./LICENSE)。改编自：

- QuantumKuba/dsh-graphify-plugin（MIT）— Host 基线
- clrockrock/dsh-graphify（MIT）— Web 页面与路由形态
- Jov3c/DSH-Graphify（MIT）— 自动索引与供给思路
- Graphify（Apache-2.0）— 引擎、技能与参考材料（[LICENSE-APACHE-2.0](./LICENSE-APACHE-2.0)）

完整署名见 [NOTICE](./NOTICE)。
