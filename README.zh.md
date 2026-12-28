# dsh-graphify-workbench

把 **Graphify** 代码知识图谱以 DSH 原生插件的方式接进 DeepSeek Harness（DSH）：建图、查询、可视化、导出、自动保鲜，并让 Agent 在 grep 源码前先查图谱。

> 融合了社区 DSH-Graphify 实践（QuantumKuba、clrockrock、Jov3c，MIT）与 Graphify 上游（Apache-2.0；再许可前的部分为 MIT）。署名见 [NOTICE](./NOTICE)。

## 能力

- **原生工具**（模型可调用，按会话工作区解析项目）：
  - `full` 模式暴露 Graphify MCP 全部工具：`graphify_query_graph`、`graphify_affected`、`graphify_get_node`、`graphify_get_section`、`graphify_get_neighbors`、`graphify_get_community`、`graphify_god_nodes`、`graphify_graph_stats`、`graphify_shortest_path`、`graphify_import_cycles`、`graphify_list_prs`、`graphify_get_pr_impact`、`graphify_triage_prs`；`compact` 模式保留六个高频 MCP 工具（`query_graph`、`affected`、`get_node`、`get_section`、`get_neighbors`、`shortest_path`）、常驻的 `graphify_status`/`graphify_capabilities`/`graphify_call`/资源工具以及 `graphify_build`。
  - `graphify_status`：运行时、图谱统计、产物、新鲜度、连接诊断。
  - `graphify_build`：`code` / `update` 走本地 AST（无 LLM）；`full` 走无头 `graphify extract`（AST + 语义抽取，需要 LLM 后端 key）。
  - `graphify_export`：`html`、`svg`、`graphml`、`obsidian`、`wiki`、`callflow-html`、`neo4j`、`falkordb`。
  - `graphify_lookup`：便宜的 `file:line` 查询：`def`、`callers`、`callees`、`chain`、`importers`、`tests`、`outline`。
  - `graphify_advanced`：覆盖其余 CLI 面的受限动作：聚类、社区命名、tree、reflect、save-result、merge-graphs、全局图、git hook、add URL、clone 仓库、PR 面板、benchmark、check-update、diagnose、provider list。
  - `graphify_call` / `graphify_capabilities` / 资源类工具（`graphify_project_resource`、`graphify_resource`）。
- **`/graphify` 命令**：`status`、`build [code|update|full]`、`update`、`export`、`query`、`path`、`explain`、`affected`、`lookup`、`adv` 等由 Host 直接执行，不进模型回合。`build` / `build code` 是本地 AST（与页面按钮同为 `graphify update` 路径）；`full` / `build full` 做语义抽取；`build --code-only` 走 extract 的纯代码扫描，且**不**建立全量新鲜度基线。
- **Web 工作台**：侧栏 **Graphify** 页面，含统计、置信度构成、god nodes、社区 Top、`GRAPH_REPORT.md` 预览、原版交互 `graph.html`、构建/增量更新/全面抽取/导出按钮与日志。自包含 React，跟随 DSH 主题 token。图谱过期时页面会内联解释原因（例如索引后非代码文件有变更，代码增量更新无法刷新，需要运行“全面抽取”重建基线）。
- **工作区整体构建（不用手工挑子目录）**：页面“开始构建/全面抽取”会先对所选工作区做一次轻量全量盘点（只读目录元数据），工程规则自动跳过模型/大体积资源、备份、重复工作树、隐藏配置目录与依赖缓存；拿不准的目录交给 AI 复核。跳过决定写入工作区根目录 `.graphifyignore` 的**托管块**（保留用户已有内容），由 Graphify 的 `update` / `extract` 直接执行。因此一个工作区就是一个构建目标，`_tools`、`_backups`、`_wt-*` 这类型目录不会拖慢或污染图谱。
- **后台构建任务**：页面构建不再绑定一次 HTTP 请求——服务端以任务运行、实时落盘到 `<项目>/graphify-out/.dsh-graphify-build.log` 并暴露当前任务；切到别的会话/页面再回来会自动续看进度与结果，支持**显式取消构建**，长任务不再被 3 分钟/15 分钟硬超时杀掉。最近一次任务快照保存在 `graphify-out/.dsh-graphify-job.json`，DSH 重启后仍可查看上次日志（运行中的任务会标为 interrupted）。
- **Always-on 引导**：只有会话项目存在图谱时才渲染的 prompt 段，加上工具前置守卫：
  - `soft`（默认）：不拦截，按会话限额注入“先查图再读源”的提醒；
  - `strict`：每会话首次源码读取/搜索直接拒绝并重定向到图工具，之后放行。
- **按工作区自动索引（默认 `auto`）**：监听所有已注册工作区。新建工作区、或在没有图的工作区打开会话时，插件会在后台自动建图（自动范围 + `graphify update`，不耗 LLM Key）；文件变更触发防抖的增量更新，与页面构建共用同一套构建任务管理（单项目单任务、全局并发 1）。挂载时发现的过期图在可增量刷新时自动刷新；仅非代码文件变更、必须“全面抽取”的情况会保留过期状态并提示。**自动任务不调用 LLM**：共享任务管理器把它们标为自动任务，关闭 AI 范围复核，并复用缓存的范围计划（即使目录清单已变化）；只有手动构建或“重新分析范围”才会按配置调用 AI 刷新计划。已有工作区会记录在 `~/.dsh/graphify-workbench/auto-index-state.json` 作为基线，因此启用默认值不会一次性重建所有旧工作区。`autoIndex.mode: "watch"` 保持旧版“只监听已有图”的行为，`"off"` 关闭。详见 [docs/AUTO-INDEX.md](./docs/AUTO-INDEX.md)。
- **DSH 版 `graphify` 技能**：按需加载；覆盖全量建图流程，包括没有 API key 时用 DSH 子代理对 docs/PDF/图片做语义抽取。
- **运行时供给**：支持 PATH、`~/.local/bin`（Windows `.exe`）、显式 `cliCommand`、或 `uv run --with graphifyy==<version>`；`autoProvision: true` 时缺失即执行一次 `uv tool install "graphifyy[mcp]==<graphifyVersion>"`。

## 前置条件

- DSH **0.4.0-rc.1**（0.4 线，`engines.dsh: ^0.4.0-rc.1`），Node.js ≥ 22.18（CI 使用 Node 24）。
- Graphify 引擎 **0.9.133**（默认固定版本）：
  ```sh
  uv tool install "graphifyy[mcp]==0.9.133"
  ```
  按需把可选 extras 加到同一次安装里：`svg`（SVG 导出依赖 matplotlib）、`pdf`、`office`、`video`、`leiden`、`watch`；例如本项目验收时使用的是 `uv tool install "graphifyy[mcp,svg,pdf,office]==0.9.133"`。代码图不需要 API key；`graphify_build full` 需要 LLM 后端 key（如 `DEEPSEEK_API_KEY`；`graphify extract --backend` 也接受 Gemini/Kimi/Claude/OpenAI/Ollama）。
- Python 3.11.5–3.14 + uv（仅用于安装/运行 Graphify 引擎）。

## 快速开始

1. 安装 Graphify 引擎：`uv tool install "graphifyy[mcp]==0.9.133"`。SVG 导出还需 `svg` extra 与 `scipy`：`uv tool install "graphifyy[mcp,svg,pdf,office]==0.9.133" --with scipy --force`（超过 5,000 节点的图会跳过 SVG）。
2. 安装本插件（Release tarball 或 `github:lion231226/dsh-graphify-workbench`）：
   `dsh plugin --profile <profile> add -w "https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.3.0/dsh-graphify-workbench-0.3.0.tgz"`。
3. 在会话里运行 `/graphify build code`，或打开 DSH 侧栏 **Graphify** 点 **开始构建**。图谱写入项目的 `graphify-out/`。

## 安装

**DSH Desktop / `dsh web` 插件管理**

1. 插件 → 安装插件 → 填入 GitHub Release tarball 或仓库源：
   - `https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.3.0/dsh-graphify-workbench-0.3.0.tgz`
   - 或 `github:lion231226/dsh-graphify-workbench`
2. 若不开 `autoProvision: true`，先安装上面的 Graphify 引擎。
3. 重启/重载 DSH；对 Agent 说 `graphify_status`，或打开侧栏 **Graphify**。

**CLI**

```sh
dsh plugin --profile <profile> add -w "https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.3.0/dsh-graphify-workbench-0.3.0.tgz"
```

首次使用：让 Agent“给这个项目建图”，或跑 `/graphify build code`，或打开侧栏 **Graphify** 点 **开始构建**。

## 配置

全部可选，在 profile patch 的行 config（或插件配置界面）里改。

| 键 | 默认 | 含义 |
|---|---|---|
| `toolMode` | `full` | `full` 全部工具（22 个）；`compact` 六个高频 MCP 工具 + 常驻 status/capabilities/call/资源 + `graphify_build`（12 个） |
| `toolPrefix` | `graphify_` | MCP / CLI 工具名前缀（`graphify_query_graph`、`graphify_build` 等）。`graphify_status`/`graphify_capabilities`/`graphify_call`/`graphify_resource`/`graphify_project_resource` 为固定插件自有名称 |
| `enablePromptSection` | `true` | 注册按图存在与否渲染的指引段 |
| `autoDetect` | `true` | 在会话项目（含祖先目录）自动发现图谱 |
| `guard.mode` | `soft` | `off` / `soft` / `strict` 工具前守卫 |
| `guard.nudgeCap` | `3` | soft 模式每会话提醒上限 |
| `freshness.mode` | `warn` | `off` / `warn` / `auto`（查询前做增量更新） |
| `freshness.updateTimeoutMs` | `120000` | 合并自动更新的超时 |
| `autoIndex.mode` | `auto` | `off` / `watch` / `auto`。`auto`：监听所有已注册工作区；新建工作区和有新会话的无图工作区自动建图；编辑后自动增量更新；挂载时对可增量的过期图自动刷新。挂载时已在运行的旧会话不会触发旧无图工作区批量建图。`watch`：只监听已有图的工作区。相关：`autoBuild` true、`autoBuildDelayMs` 1500、`maxConcurrentRuns` 1、`maxAutoBuildFiles` 30000、`discoverIntervalMs` 5000、`debounceMs` 5000、`minIntervalMs` 15000 |
| `scope.enabled` | `true` | 构建前自动盘点工作区、跳过无需建图目录，并维护 `.graphifyignore` 托管块 |
| `scope.ai` | `true` | 允许 AI 复核拿不准的目录；优先使用 DSH 宿主当前模型，无宿主模型时用下面的 API key 端点 |
| `scope.aiModel` / `scope.aiBaseUrl` / `scope.aiApiKeyEnv` / `scope.aiTimeoutMs` | `deepseek-chat` / — / `DEEPSEEK_API_KEY` / `20000` | AI 复盘的回退 HTTP 端点与模型（仅当宿主模型不可用时使用；`aiBaseUrl` 默认 `DEEPSEEK_BASE_URL` 或 `https://api.deepseek.com`） |
| `web.enabled` | `true` | 注册工作台 API / 路由 |
| `autoProvision` | `false` | 运行时缺失且有 uv 时自动安装一次固定版本的 `graphifyy[mcp]` |
| `graphifyVersion` | `0.9.133` | uv fallback / 自动安装的固定版本 |
| `command`、`args` | `auto` | 显式指定 MCP server 可执行文件 |
| `cliCommand`、`cliArgs` | — | 显式指定 Graphify CLI |
| `graphPath` | 自动 | 指定 `graph.json` |
| `cwd` | — | 会话没有 cwd 时的回退项目目录 |
| `allowExternalProjects` | `false` | 允许模型工具访问会话工作区之外的项目 |
| `reconnect.enabled` / `initialDelayMs` / `maxDelayMs` / `maxAttempts` | `true` / `500` / `30000` / `10` | MCP 客户端重连策略 |
| `timeoutMs` | `60000` | 单工具超时 |

测试/非标准布局的环境变量覆盖：`DSH_GRAPHIFY_HOME`（查找 `~/.local/bin` 与 Graphify home 时用的用户目录）、`DSH_GRAPHIFY_UV_BIN`（显式 uv tool bin 目录）。

## 使用

- **架构问答**：“哪些模块是枢纽？”“A 怎么连到 B？”“改 X 会影响什么？”
- **建图**：`/graphify build code`（或 `/graphify update`，或页面的 **开始构建** / **构建索引** 按钮）是本地 AST；`/graphify full` 走无头语义抽取（需要后端 key）。没有 key 时加载 `graphify` 技能，让 Agent 用 DSH 子代理驱动抽取。
- **导出**：`graphify_export` 支持全部 8 种格式：`html`、`svg`、`graphml`、`obsidian`、`wiki`、`callflow-html`、`neo4j`、`falkordb`；`/graphify export <format>` 走同一实现。页面下拉提供 `wiki`、`html`、`svg`、`graphml`、`obsidian`。（`neo4j`/`falkordb` 只写 `cypher.txt`，远端推送被有意禁止。）
- **页面**：侧栏 Graphify → 选/填已注册工作区路径 → 查看或构建。
- **大工作区的推荐用法**：工作区直接选整个工作区根目录即可（或任意子目录，按需选择）。首次点“开始构建”，页面先显示自动扫描范围（哪些目录被跳过、为什么；AI 复核结论），随后在后台建图；切走再回来会继续显示进度。代码构建完成后，后续“增量更新”只重抽变更文件。`全面抽取` 会额外对纳入范围的文档/图片调用语义模型，仍可能很耗时/计费，建议先看范围卡里的文档/图片数量。
- **AI 复盘看什么**：只发送目录清单（名称、文件数/大小、代码/文档/图片占比、构建标记、少量示例文件名），**不发送文件内容、不发送绝对路径**；`ai` 关闭、宿主无模型且无 key、或调用失败时自动回退到工程规则，并在日志/范围卡中说明原因。
- **自动范围的安全阀**：`scope.enabled: false` 可完全关闭自动范围（恢复“整个目录照单全收”）；手动点“重新分析范围”会重新盘点并更新 `.graphifyignore` 托管块；它只改动 `.graphifyignore` 中 `# >>> dsh-graphify-workbench auto scope (managed) >>> … <<<` 之间的内容，其余用户规则逐字节保留。

## 界面截图

以下为 DSH Desktop 0.4.0-rc.1 真实宿主实拍——工作台页面直接渲染在 DSH 侧栏槽位中：

![Graphify 知识图谱工作台（有图状态）](assets/screenshots/workbench-populated.jpg)

| 空项目 | 构建完成 |
| --- | --- |
| ![空态](assets/screenshots/graphify-empty-state.jpg) | ![构建完成](assets/screenshots/workbench-build-complete.jpg) |

## 安全与限制

- 插件不修改源码；构建、增量更新与导出产物写在 `<项目>/graphify-out/`；自动范围只维护工作区根目录 `.graphifyignore` 的托管块（可删除该块或设 `scope.enabled: false` 关闭；该文件不影响源码与 git 跟踪，除非你自行提交）。少数显式 `graphify_advanced` 动作按设计会写到别处：`add-url` 会抓取 URL 并把内容写到项目的 `raw/`（或项目内指定的 `dir`）；`tree --output`、`reflect --out`、`merge-graphs --out`、`save-result --memory-dir`、`export obsidian --dir`、`export callflow-html --output` 只写你传入且经校验位于项目内的路径；`hook-install`/`hook-uninstall` 改项目 `.git/hooks`；`global-*` 与 `provider-*` 写 Graphify 自己的全局配置/缓存在 `~/.graphify`；`clone-repo` 写到项目内 `out`，省略 `out` 时用 `~/.graphify/repos` 缓存。`autoProvision: true` 还会执行 `uv tool install` 写入 uv 工具目录。`provider-add` 只保存 provider 的 `base_url`、模型和**环境变量名**，不保存 API key。
- 自动范围 AI 复盘只向 DSH 宿主模型（或回退的 OpenAI 兼容端点）发送目录元数据（目录名、计数、大小、标记、示例文件名），不发送文件内容和绝对路径；`full` 语义抽取仍会将选中文档/图片内容发给所配置的 Graphify LLM 后端。
- 后台构建进程在插件卸载/宿主退出时会被中止；任务日志与快照保存在项目 `graphify-out/` 下，重启后运行中的任务显示为 interrupted。
- 默认模型工具只能访问会话工作区（`allowExternalProjects: true` 可放开）。`graphify_export`/`graphify_advanced` 的项目内路径参数会做包含校验（含符号链接感知），`clone-repo` 默认缓存目录除外。
- Web 路由接受已注册工作区根及其内部目录，以及配置的 `cwd`；`process.cwd()` 仅在既无已注册工作区、也无 `config.cwd` 时作为回退根。读取限于固定的 `graphify-out` 产物并有大小上限；构建/导出只写被访问项目的 `graphify-out/`。由于已注册工作区的子目录可被寻址，请尽量使用范围较窄的工作区以获得最小权限。
- 语义抽取（`full`，或技能模式下的 docs/PDF/图片）会把选中文档内容发给所配置的 LLM 后端；代码抽取完全本地。`add-url` 会对你给出的 URL 发起出站 HTTP(S) 请求（包括你传入的 localhost/内网地址）；`provider-add` + `graphify_build full --backend <name>` 可以把内容发到该 provider 配置的 `base_url`，并使用其环境变量里的 key——请显式、谨慎地调用这些动作。
- 打开交互图时，上游 `graph.html` 会从 `unpkg.com` 加载 `vis-network`；路由以 sandbox CSP 返回（无法读取 DSH 数据），但仍会产生一次外发请求；离线时交互图可能无法渲染，报告、Wiki、SVG、GraphML 导出不受影响。
- SVG 导出使用 networkx spring 布局，需要 Graphify 工具环境里有 `scipy`（`svg` extra 只声明了 matplotlib）；超过 5,000 节点的图会直接跳过并提示改用 HTML、Wiki、GraphML 或 Obsidian。
- 插件依赖外部 Python 的 Graphify 引擎与 uv，不打包 Python。Graphify CLI 输出格式可能随上游版本漂移；默认固定 `0.9.133`。
- 自动构建由插件共享的构建任务管理器持有，插件卸载时会中止在途任务（任务标记为 cancelled；下次插件启动时若工作区过期或打开会话会重试）。仅非代码文件（文档/图片）变更无法通过 `graphify update` 刷新：自动模式会让图保持“已过期”，页面与状态会提示需要“全面抽取”。
- 自动任务在设计上保持零 LLM 调用：复用缓存的范围计划（即使目录清单已变化），没有缓存时只跑确定性规则；因此新增的顶层目录不会被 AI 自动复核排除，直到手动构建或“重新分析范围”刷新计划。

## 验证环境

| 组件 | 已验证 |
| --- | --- |
| DSH Desktop 0.4.0-rc.1，Windows 11 | 侧栏槽位、工作台页面（空态 / 有图 / 构建中 / 构建完成）、真实 `/graphify` 与 `graphify_*` 工具调用、裸 `/graphify build code`；v0.2.1：在 5.5 万文件 / 35 GB 工作区上验证整工作区自动范围 + DSH 宿主模型 AI 复核、166.4 秒后台构建与切页重连、大图统计（39,410 节点 / 66 MiB）；v0.2.2：站内交互图查看器（渲染 2,429 个社区节点）、导出状态条（HTML/Wiki）、大图 SVG 守护、禁用再启用插件后工作台路由仍可用；v0.3.0：真实宿主上的自动模式——新加入的工作区自动建图（任务 `code`，1.9 秒，9 节点 / 11 边），源码编辑后自动增量更新（任务 `update`，1.8 秒，新符号进入图谱），插件挂载时自动刷新过期旧图（任务 `update`，9.0 秒，零 LLM 范围复用），从 GitHub Release 重装后再次自动刷新（任务 `update`，16.9 秒；安装副本 0.3.0，工作台正常加载） |
| graphifyy 0.9.133 | 代码建图 / 增量更新、Wiki 导出、`graph.html` 产物、经 DSH 工具调用 `graphify_export` 与 `graphify_lookup` |
| GitHub Actions `ubuntu-latest`，Node 24 | `pnpm install --frozen-lockfile`、typecheck、build、`pnpm test`（411 个测试：405 通过、6 个真实 CLI 测试按环境跳过、0 失败） |
| 尚未验证 | macOS、Linux 本机手动运行、深色主题、英文界面、≤900px 布局、整工作区的 LLM `full` 语义抽取（大工作区上已验证纯代码建图与宿主模型范围复核，未跑文档/图片抽取） |

## 开发

```sh
pnpm install
pnpm run typecheck
pnpm run build        # tsc → lib/
pnpm test             # node --test test/*.test.ts（先 build）
GRAPHIFY_E2E=1 node --test test/build-e2e.test.ts
GRAPHIFY_E2E=1 node --test "test/*.test.ts"   # 含真实 CLI 测试的完整套件
```

## 研究与评测

这个插件是 Agent-first 的：自动维护的新鲜图谱与“先查图”引导，目标是为 Agent 省 token 与工具调用，而不是把工作台做好看。它到底有没有省，是一个需要协议与实测的问题，不是营销结论：

- [docs/EVALUATION.md](./docs/EVALUATION.md)：配对实证研究的预注册草案——条件（无图 / 过期图 / 新鲜自动图+软引导 / 新鲜图+严格守卫）、任务族（架构问答、依赖影响为主，定位/修复为辅）、独立真值、cache-aware 的 token 与美元核算、建图/更新摊销、盲评、功效与分析计划。**状态：pilot 已按设计完成（24/24 有效）；协议尚未预注册；确认性主实验未开始。**
- [docs/PAPER-PLAN.md](./docs/PAPER-PLAN.md)：发布计划——arXiv（主分类 cs.SE、交叉 cs.AI；需背书，是最长外部依赖）、Zenodo 工件、FSE 2027 Tool Demonstrations（截止 2027-01-26）与 AEE 2027 @ FSE（截止 2027-02-11）、标题与定位、相关工作、风险登记。**状态：尚未投稿。**
- [evaluation/pilot/RESULTS.md](./evaluation/pilot/RESULTS.md)：**仅 pilot；已按设计完成（24/24）**——6 个作者任务 × 4 条件 × 1 次。第一次电池 15 个后因 `ACCOUNT_QUOTA: Insufficient Balance` 失败 9 个；充值后用 `--resume` 只补跑那 9 个，前 15 个结果未改动。报告给出 token 分项、工具/守卫行为、作者按事实表评分与受约束的解读：新鲜 vs 过期（C2 在 5/6 任务更低；中位差 −52,133 tokens，合计 −30.4%）；新鲜+soft vs 无图（方向混合；中位差 +2,974，3 低/3 高）；strict vs soft（C3 在 4/6 任务更高；中位差 +65,055，合计 +42.1%；C3 每次 1 次拒绝；质量天花板 118/120）。**不**给出“省 X%”或美元结论。采集脚本与复现步骤见 [evaluation/README.md](./evaluation/README.md)。

仓库目前**没有任何确证性评测结果数字**。上面的 pilot 是探索性的、作者单人非盲评分、自评仓库、单次重复、无预注册、无 USD 定价；将来出确证结果时会连同原始 trace、任务/rubric 版本、价格表日期与分析脚本一起提交。

`lib/` 已入库，`github:` 安装无需构建步骤。模块地图见 [docs/CONTRACTS.md](./docs/CONTRACTS.md)，工作台 UI/API 见 [docs/UI.md](./docs/UI.md)。

## 署名与许可

本插件为 MIT，见 [LICENSE](./LICENSE)。上游声明与许可全文见 [NOTICE](./NOTICE) 与 [LICENSE-MIT](./LICENSE-MIT)。改编自：

- QuantumKuba/dsh-graphify-plugin（MIT；上游许可声明：`Copyright (c) 2026 DeepSeek`）— Host 基线
- clrockrock/dsh-graphify（MIT）— Web 页面与路由形态
- Jov3c/DSH-Graphify（MIT）— 自动索引与供给思路
- Graphify（Apache-2.0；再许可前部分为 MIT）— 引擎、技能与参考材料（[LICENSE-APACHE-2.0](./LICENSE-APACHE-2.0)、[LICENSE-MIT](./LICENSE-MIT)）
