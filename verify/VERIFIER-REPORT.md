# dsh-graphify-workbench v0.1.0 — 独立验证报告（Verifier Report）

## 结论

**Verdict: PASS WITH NOTES**

按任务要求以缺陷为先做只读独立验证：检查点完整性、构建/类型/测试/标准检查/打包、核心代码安全与生命周期、文档宣称一致性、许可证归属、UI 证据与测试隔离全部核验。整体结论是**架构与安全边界扎实、可交付**：`typecheck` 0 错、`build` 产物与已提交 `lib/` 一致、带真实 CLI 的完整测试 354/354 通过、干净克隆（隐藏 graphify/uv、空 home、无 API key）模拟 CI 得到 349 pass / 5 skipped（环境门控）/ 0 fail、`dsh-standards` 通过 11 项仅 2 条非阻塞 WARN、打包 69 个文件且不含 test/src/verify/graphify-out/node_modules、路径包含与 flag 白名单与上游 0.9.133 CLI 逐条对得上、守卫/自动索引/资源读取均 fail-open 且有清理。

**没有 P0 阻塞项；有 1 个 P1 必须在打 v0.1.0 tag 前修掉**：`/graphify build code`（以及缺省 `/graphify build`）实际执行的是上游 `graphify <path>` = `graphify extract`（语义全量抽取、需要 LLM key），而 README / README.zh / SKILL.md / DESIGN.md 都把它写成"本地 AST、无需 key"的首次构建路径；在含文档的项目里无 key 会直接报 `no LLM API key found`，实测失败。工具 `graphify_build {mode:"code"}`、页面"构建索引"按钮、`/graphify update`、`/graphify build --code-only` 均正常，所以这是命令映射/文档不一致，不是引擎不可用。另有 4 个 P2（子目录项目根的 freshness 路径基准 bug；Web 路由对"已注册根 + 任意子目录 + 宿主 cwd"放宽的边界风险；README 安全声明"Graphify 只写 graphify-out/"不准确；README 指向的 docs/CONTRACTS.md 等已过期）与若干 P3 文档/测试覆盖备注，均不阻塞发布但建议在 tag 前顺手处理。

- 检查点：`ab6b187a3aeff363d4c91b015ba67422bb279d5e`（`main`，2026-12-28，作者 lion231226）。运行时结论同时适用于其父提交 `308fe72973e0689408542e8b2d55cfbf51227c29`：两者之间 **src/lib/client.js/package.json/cordis.patch.yml/locale/icon.svg/skills/docs 零改动**，仅测试隔离（3 个 test 文件）、README 截图段、assets 与 `screenshots.json`。
- 环境：Windows 11；Node `v24.12.0`；pnpm `11.22.0`；DSH `0.4.0-rc.1`（`dsh --version`）；真实 `graphify 0.9.133`（`C:\Users\81521\.local\bin\graphify.exe`）与 `uv`（Python313 Scripts）；仓库 `D:\MyProject\研究学习\DSH插件\dsh-graphify-workbench`；审计日期 **2026-12-28（Asia/Shanghai）**。
- 审查者：verifier（独立只读子代理）。

> **复验处置状态（2026-12-28，检查点 `f3587303ff898a6afbec7726a5c21d9e3b699d5d`，父 `dcecb4b`）** — 原报告正文与原始发现保持不变，仅在此更新每条发现的处置状态；复验命令、证据与新增观察见文末「6. 复验 Addendum（f358730）」。
>
> | ID | 原级别 | 处置状态 | 一句话 |
> |---|---|---|---|
> | V-01 | P1 | **fixed** | `/graphify build`、`/graphify build code` 改走 `runGraphifyBuild({mode:'code'})` → `graphify update`；真实 CLI 无 key 探针：success、写 `graph.json`、freshness=`fresh`（metadata v3） |
> | V-02 | P2 | **fixed** | 4 处 `git diff` 加 `--relative`；子目录探针：修改跟踪文件→stale 且 sample=`src/a.ts`；脏基线→`baselineComplete:true` 且后续改动可检测 |
> | V-03 | P2 风险 | **accepted-with-note** | `process.cwd()` 仅在无 workspace 且无 `config.cwd` 时成根；仍保留"根+子目录"；README/docs/UI/locale/测试已一致披露，残余风险可接受（见 Addendum §2） |
> | V-04 | P2 文档 | **fixed** | README/README.zh 重写写路径与网络风险，逐项与上游源码核对一致 |
> | V-05 | P2 文档 | **fixed**（残留 2 个 P3 小疵：V-17、V-18） | `docs/CONTRACTS.md` 重写为公开架构契约；`docs/UI.md` 更新到真机验收状态 |
> | V-06 | P3 | **fixed** | `locale/en.json`、`locale/zh.json` 描述已含子目录与 `cwd` 回退 |
> | V-07 | P3 | **fixed** | `LICENSE-MIT` 与上游逐字一致（SHA-256 相同）；`NOTICE` 含各上游版权原文；`LICENSE` 纯 MIT 且 GitHub 识别为 MIT；`ATTRIBUTION.md` 更新 |
> | V-08 | P3 | **accepted-with-note** | `screenshots.json` 仍不在 npm `files`（设计为仓库级市场清单）；`assets/screenshots/` 4 张已入包且清单路径可解析；市场 PR 时确认 |
> | V-09 | P3 | **fixed** | 按子命令收窄 flag（update 仅 `--force/--no-cluster`；build/full 加 `--code-only`；`--no-viz` 移除） |
> | V-10 | P3 | **fixed** | `config.ts`、`version.ts`、`commands.ts` 过期注释/计数已更新 |
> | V-11 | P3 | **accepted-with-note** | 代码未改；README 安全节已明确"watch 在途更新不随插件 dispose 取消" |
> | V-12 | P3 | **still-open**（P3，低风险，未改） | `guard.ts` 对下游 `next()` 抛错仍返回 allow；有意 fail-open，不阻塞 |
> | V-13 | P3 | **still-open**（P3，低风险，未改） | 工具侧 report/wiki 符号链接校验仍弱于 Web 路由；不阻塞 |
> | V-14 | P3 风险 | **accepted-with-note** | 代码未改；README 安全节已显式披露 `add-url` 出站抓取（含 localhost/内网）与 `provider-add`+`full --backend` 外发路径 |
> | V-15 | P3 | **fixed** | 新增 `test/build-freshness.test.ts`（5 条确定性测试，CI 常跑）+ 子目录 freshness / argv / autoUpdate 测试；仓库图 stale 现由页面内联解释 |
> | V-16 | P3 UX | **still-open**（P3 外观，未改） | 手动输入子目录时下拉显示"选择工作区…"、空态下拉文字截断；观感问题，可后续打磨 |
> | V-17 | P3 文档（新） | **still-open**（非阻塞） | README.md:139、README.zh.md:122、docs/CONTRACTS.md:104 仍写 354 个测试；`f358730` 实为 364（359 pass + 5 skipped） |
> | V-18 | P3 文档（新） | **still-open**（非阻塞） | docs/CONTRACTS.md:109 引用 `verify/VERIFICATION.md`，该文件不存在 |
> | V-19 | P3 观察（新） | **accepted-with-note / 非缺陷** | `FreshnessNote` 对 `autoUpdate.kind='unknown'` 回退通用"增量更新或全面抽取"文案；常见子情形（缺 metadata/旧版）页面 Update 实际会写新基线而转 fresh，仅 inventory 不完整等边缘下提示略宽；无发布影响 |
>
> **复验总评（2026-12-28）**：**可发布 v0.1.0**。原 1 个 P1 与 4 个 P2 已全部关闭（fixed / accepted-with-note），无 still-open 的 P0/P1/P2；未发现修复批次引入的新回归。仍余 P3 级文档/测试/外观备注（V-12、V-13、V-16、V-17、V-18 等），均不阻塞 tag；建议发布前顺手把 README/CONTRACTS 的测试计数改为 364、并处理 `VERIFICATION.md` 悬空引用。

---

## 1. 执行的命令与结果

| # | 命令 / 操作 | 作用域 | 结果 |
|---|---|---|---|
| 1 | `git rev-parse HEAD`、`git status --short`、`git log --oneline -3` | 仓库；开始时 / 结束时 | 开始：`308fe72…`，tracked 树干净（Lead 随后推送 `ab6b187…`，结束时 HEAD=`ab6b187…` 且 `git status --short` 为空） |
| 2 | `git diff --name-only 308fe72 ab6b187 -- src lib client.js package.json cordis.patch.yml locale icon.svg skills docs .github` | 仓库 | `(none)` — 仅 `README.md`、`README.zh.md`、`assets/dsh-graphify-overview.png`(删)、`assets/icon-180.png`(增)、`screenshots.json`(增)、`test/{freshness,mcp-client,status}.test.ts` 变化 |
| 3 | `pnpm run typecheck` | 仓库（308fe72）与干净克隆（ab6b187） | exit 0，`tsc --noEmit` 无错误 |
| 4 | `pnpm run build` + `git diff --stat -- lib client.js` | 仓库（308fe72）与干净克隆（ab6b187） | exit 0；仓库：**无任何 tracked 变更**；干净克隆：仅 LF/CRLF 归一化警告，`git diff --stat -- lib` 为空（内容一致） |
| 5 | `GRAPHIFY_E2E=1 node --test "test/*.test.ts"` | 仓库（ab6b187，真实 graphify 0.9.133） | **354 tests / 60 suites / 354 pass / 0 fail / 0 skipped / 0 cancelled**，57.6 s |
| 6 | `git clone --no-hardlinks` 到 `%TEMP%\gwb-verify-*`；`pnpm install --frozen-lockfile`；`pnpm run typecheck`；`pnpm run build`；`node --test "test/*.test.ts"`（PATH 移除 graphify/uv，`DSH_GRAPHIFY_HOME`=空临时目录，`DSH_GRAPHIFY_UV_BIN` 未设，API key 全清，`GRAPHIFY_E2E` 未设） | 干净克隆（ab6b187），模拟 Linux CI 的"无 graphify/uv"条件（Windows 主机） | 安装 exit 0（6.8 s）；typecheck 0；build 0；测试 **354 tests / 60 suites / 349 pass / 5 skipped / 0 fail / 0 cancelled**，53.3 s。5 个 skip = `build-e2e` 2 个 + `graphify-e2e` 3 个（均 `GRAPHIFY_E2E=1` 门控） |
| 7 | 同上但 checkout `308fe72`（修正我自身 harness 两个伪失败后：把 pnpm 加回 PATH、不设 `DSH_GRAPHIFY_UV_BIN`） | 干净克隆（308fe72） | 复现 Lead 所述 4 个环境耦合失败：freshness 2 个 coalescer 测试、mcp-client 自动发现测试、status missing 测试；ab6b187 已修复并通过（见 #6） |
| 8 | `npx -y dsh-standards@1.7.0 check . --scope entry --entry-claim static --no-exec --host-version 0.4.0-rc.1` | 仓库（ab6b187） | exit 0；**Passed 11**（DSC-01,02,04,05,06,07,08,09,10,12,13）；**NA 2**（DSC-03 install spec 未提供、DSC-14 静态声明无运行时证据）；**非阻塞 WARN 2**（C-11.2 / C-11.5，DSC-11 能力触发）；安全小节为 advisory/incomplete（非安全证明） |
| 9 | `npm pack --dry-run --ignore-scripts --json` | 干净克隆（ab6b187） | **69 个文件**；顶层：`assets/icon-180.png`、`CHANGELOG.md`、`client.js`、`cordis.patch.yml`、`docs/{CONTRACTS,DESIGN,UI}.md`、`icon.svg`、`lib/`（21 js + 21 d.ts，共 42）、`LICENSE`、`LICENSE-APACHE-2.0`、`locale/{en,zh}.json`、`NOTICE`、`package.json`、`README.md`、`README.zh.md`、`skills/graphify/{SKILL.md,references/10 个 md}`；**不含** `test/`、`src/`、`verify/`、`graphify-out/`、`node_modules/`、`screenshots.json`；已删除的旧图 `assets/dsh-graphify-overview.png` 不再打包 |
| 10 | 真实 CLI 探针（临时目录 + 导出的 `registerGraphifyCommand` handler，清空 `*_API_KEY`） | 临时 git 项目（`hello.ts` + `README.md`） | `/graphify build code` → **error: `no LLM API key found (1 doc/paper/image file(s) need semantic extraction) … Or pass --code-only …`**，`graph.json` 未生成；`/graphify update` → success（`Updating code graph … (no LLM needed)`，生成 5 nodes/4 edges，未写 metadata：提示 "predates source-state tracking…"）；`/graphify build --code-only` → success（`--code-only: skipping 1 non-code file(s) … no LLM extraction`） |
| 11 | 真实 CLI：`graphify update <tmp> --no-viz`、`--code-only`、`graphify extract <tmp> --no-viz --code-only` | 上述临时项目 | update 对 `--no-viz`/`--code-only` 返回 `error: unknown update option` exit 2；extract 接受 `--code-only` 并忽略未知 `--no-viz` 继续执行 |
| 12 | 子目录项目根 freshness 探针（真实 `lib/freshness.js`，临时 git 仓库，项目根 `packages/pkg`） | 临时目录 | 干净基线：fresh；**仅修改已跟踪的 `packages/pkg/src/a.ts` 后仍报 fresh（`Graph matches current Git HEAD … working tree content baseline`，changed=0）**；新增未跟踪文件 → stale；删除已跟踪文件 → stale；在脏跟踪文件状态下写 metadata → `baselineComplete:false` → 永久 stale（"incomplete or untrusted … baseline"） |
| 13 | 只读调用 `getChangedSourceInventory` / `checkGraphFreshness` / `evaluateAutoUpdateEligibility` 于仓库本身 | 仓库（ab6b187） | metadata v3，head=`9eae562`，baselineComplete=true；inventory 完整 16 个文件，其中 **10 个非代码变更**（README.md、README.zh.md、assets 旧图删/新图增、screenshots.json、verify/screenshots 5 张）；freshness=`stale`（`Git HEAD changed from 9eae562 to ab6b187`）；auto-update 资格=`requires-full-refresh` |
| 14 | `dsh --version`；`dsh plugin --help` | 本机 CLI（只读） | `0.4.0-rc.1`；`plugin` 把参数原样转发给 profile 目录的 pnpm（`add <pkg>`、`-w` 为 pnpm 合法参数），README 的 `dsh plugin --profile <profile> add -w "<spec>"` 与帮助一致 |
| 15 | 读取已安装副本 `~/.dsh/profiles/desktop/node_modules/dsh-graphify-workbench` | 只读 | 是 **SymbolicLink**，target=`D:\MyProject\研究学习\DSH插件\dsh-graphify-workbench`；`lib/index.js` SHA-256 与仓库一致（`14AEC80A…776511F`）；package version `0.1.0` |
| 16 | 逐张查看 `verify/screenshots/00…04`（read_image） | 5 张 jpg，均 1638×1042 | 见 §5 UI 证据；图片 SHA-256 前 16 位：`E92D5CE0C298CA39` / `1EF234B9492C26F4` / `FB7561E7204BFFBD` / `95379D24EF0E9D53` / `1F0F3CF24D62F841` |

> 说明（#7）：我在 308fe72 上的首次干净运行因我把 `DSH_GRAPHIFY_UV_BIN` 指向不存在的目录、且 PATH 去掉了 pnpm，多出 `host.test.ts` 的 `uv tool dir --bin` 与 `packed-install` 2 个伪失败（干净克隆里 `node_modules` 用 junction 时 pnpm 拒绝执行 `pnpm run build`）；把 pnpm 加回 PATH、改用真实 `pnpm install --frozen-lockfile` 后，ab6b187 上全部通过。这不是项目缺陷，已排除。

---

## 2. 发现清单（缺陷 / 风险 / 备注）

### 2.1 汇总表

| ID | 级别 | 领域 | 证据（file:line） | 影响 | 复现 |
|---|---|---|---|---|---|
| V-01 | **P1 必须修** | `/graphify build code` 语义与文档不一致 | `src/commands.ts:112-145`（`code` 被丢弃）、`src/commands.ts:83,86-103`、`src/commands.ts:319-321,436-440`、`src/server-process.ts:156-196`；上游 `_repos/graphify/graphify/cli.py:6791-6796`；`README.md:52,98`、`README.zh.md:52,81`、`skills/graphify/SKILL.md:89`、`docs/DESIGN.md:36` | 无 key 的 "首次建图/只做 AST" 承诺失败：含文档/论文/图片的项目直接报 `no LLM API key found`；`/graphify build` ≡ `/graphify full`；SKILL.md 还会引导 Agent 走这条失败路径 | 见 §2.2 V-01 |
| V-02 | **P2 应修** | 子目录项目根的 freshness git 路径基准错位（假 fresh + 永久 stale） | `src/freshness.ts:391-425`、`src/freshness.ts:1136-1145`、`src/freshness.ts:1173-1185`、`src/freshness.ts:1217-1278`、`src/freshness.ts:805-828` | 项目根是更大 git 仓库的子目录（monorepo package，无独立 `.git`）时：已跟踪文件被修改 → 报 **fresh**；建图时已有脏跟踪文件 → `baselineComplete:false` → 永远 stale。守卫/自动更新/提示都会信任错误的新鲜度 | 见 §2.2 V-02 |
| V-03 | **P2 风险/需决策** | Web 路由允许"已注册根下任意子目录" + `process.cwd()`/`config.cwd` 也自动成为根 | `src/web-routes.ts:242-246,291-294`（对比 `docs/UI.md:136-141` 仍写只允许根目录） | 已注册工作区若为宽目录（本机"DSH 插件"=`D:\MyProject\研究学习\DSH插件`，其下含 `_repos/*`、其他插件、`_deepseek-index` 等），这些嵌套目录全部可被 `/api/status|report|graph.html` 读取，并可被 `POST /api/build|export` 在其中写 `graphify-out/`；若宿主 `process.cwd()` 是 home/盘根，范围更大。属边界放宽而非已证实漏洞（路由需已认证同源 Peer、无 CORS、`no-store`、只写固定产物名），但超出 README"只接受已注册工作区"的表述 | 见 §2.2 V-03 |
| V-04 | **P2 应修（文档安全声明）** | README 宣称 "Graphify writes under `graphify-out/`" 不准确 | `README.md:104`、`README.zh.md:97`；`src/cli-ops.ts:96-123,1333-1342,1356-1362,740-743,1184-1188`；上游 `cli.py:3361-3395`（add 写 `raw/`）、`4276-4298`（clone `--out` / 默认 `~/.graphify/repos`）、`2277-2292`（hook 写 git hooks）、`2167-2250`（provider 写 `~/.graphify`） | 用户/审计会误以为插件所有操作只写 `graphify-out/`；实际 `graphify_advanced` 的 add-url / clone-repo --out / tree --output / reflect --out / export obsidian --dir / export callflow-html --output / hook-install / provider-add 会写到项目内指定路径或 `~/.graphify`、`.git/hooks`。这是文档准确性问题（"不改源码"仍成立），不是运行时缺陷 | 静态对照 + 上游实现 |
| V-05 | **P2 应修（文档）** | `docs/CONTRACTS.md`（及 `docs/UI.md` 末节）过期，却被打包并被 README 称为 "the module map" | `README.md:120`、`package.json:40-55`（`docs` 入包）；`docs/CONTRACTS.md:22-24`（`tsdown.config.ts`、`python/**`、已删除的 `src/web-client.ts`/`src/web-command.ts`）、`:78`（只允许 workspace 根）；`docs/UI.md:136-141`（允许根列表）、`:149`（"尚未在真实 profile 挂载验收"） | 新开发者按 README 指引读到的模块图、职责表与权限规则都是重构前的计划稿；`docs/UI.md` 与 308fe72 的子目录放宽和已完成的真机验收相矛盾 | 静态对照 |
| V-06 | P3 | locale 元数据描述与子目录放宽不一致 | `locale/en.json:4`、`locale/zh.json:4`（"only opens registered workspaces and the current working directory" / "只允许打开已注册工作区和当前工作目录"） | 安装页/详情页描述略窄于实际（含子目录） | 静态对照 |
| V-07 | P3 | MIT 归属：上游 baseline 的版权行未逐字保留 | 本仓 `LICENSE:4`、`NOTICE:10-13`；上游 `_repos/_market-graphify/dsh-graphify-plugin/LICENSE:3` 写的是 `Copyright (c) 2026 DeepSeek`；该原始 LICENSE 只存在于本仓 git 历史 `06b37b2`，不在发布 tarball 中 | MIT 要求保留原版权/许可声明；本仓把 "DeepSeek" 改写成 "QuantumKuba"，严格看归属不准确。无许可不兼容（MIT 融合 MIT/仅调用 Apache-2.0 引擎与 skill 文本均有 NOTICE/ATTRIBUTION） | 静态对照 + `git show 06b37b2:LICENSE` |
| V-08 | P3 | `screenshots.json` 不在 npm `files` 中 | `package.json:40-55`；`screenshots.json`（根，ab6b187 新增）；`verify/screenshots/*.jpg` 亦不入包 | 若 DSH 市场从已安装 tarball 解析截图清单会找不到（若市场读 GitHub 仓库则无碍）。外市场步骤未在本次验证范围 | `npm pack --dry-run` 清单 |
| V-09 | P3 | `/graphify` 的 flag 白名单对 update 过宽 | `src/commands.ts:83,86-103`；上游 `cli.py:3852-3869` | `/graphify update --no-viz`、`/graphify update --code-only` 被解析器接受，但上游 `graphify update` 报 `unknown update option` exit 2；帮助提示把四种 flag 统一列出 | 真实 CLI 探针（§1 #11） |
| V-10 | P3 | 过期注释 / 标识 | `src/config.ts:66`（"all 10 native tools, doctor"）、`src/version.ts:6`（"dsh-graphify"）、`src/commands.ts:105-110,209-213`（`build [code|update|full]` 仍暗示 code 有独立语义） | 开发者误读；不影响运行 | 静态阅读 |
| V-11 | P3 | auto-index 生命周期/忽略项 | `src/auto-index.ts:412-438`（dispose 只清 timer/watcher，不取消在途 `runGraphifyBuild`，最坏多跑 180 s）、`:64-82`（忽略 `lib`/`build`/`dist`/`target` 等段） | 插件卸载/重载后旧 update 可能仍在写 `graphify-out/`；`lib/` 为源码的仓库编辑不触发自动更新。均已 fail-safe、不会抛错 | 代码阅读；测试覆盖见 `test/auto-index.test.ts` |
| V-12 | P3 | 守卫对下游异常的 fail-open 语义 | `src/guard.ts:747-760`（`next()` 抛错 → 返回 `{kind:'allow'}`） | 其他策略监听器若抛错，原本应中止工具执行；这里被吞掉并变成 allow。符合"永远 fail open"的设计，但等于替其他策略做决定，建议文档注明或改为 rethrow | 代码阅读 |
| V-13 | P3 | 工具侧产物符号链接校验弱于 Web 路由 | `src/tools.ts:648-661`（report/wiki 以 `realpath(graphDir)` 而非项目根做边界）、`src/status.ts:52-80`（`graphify_status` 直接读 `graph.json`，无 realpath 包含检查） | 若项目里 `graphify-out` 本身是指向外部的符号链接，`graphify_project_resource` 会跟随它读 report/wiki；Web 路由对同样布局会 403。需要恶意/异常项目布局，风险低 | 代码阅读对比 `src/web-routes.ts:330-365` |
| V-14 | P3 风险 | `provider-add` + `full --backend` 的数据外发路径；`add-url` 任意 http(s) 抓取 | `src/cli-ops.ts:1457-1474`、`:1327-1343`；`src/cli-ops.ts:564-574`（`--backend` 任意小写名）；`src/cli-ops.ts:566-574` + 上游 `cli.py:5313-5335`（extract 用 env key 发内容） | 被提示注入的模型可先 `graphify_advanced provider-add` 注册任意 `base_url`（持久化到 `~/.graphify`）再 `graphify_build full --backend <name>`，把文档内容与宿主环境变量里的 key 发到该 URL；`add-url` 可打内网/localhost。**注意：`provider-add` 只存 env 变量名、不存 key 字面量**；且模型本就有 bash/网络能力，故只算增量风险。建议：默认不暴露 `provider-add`/`add-url` 或在 README 安全节明确写清 | 规划函数 + 上游行为推理（未做外发实测） |
| V-15 | P3 观察 | 新增 `recordBuildFreshness` 缺 CI 必跑的单测；仓库自身图状态说明 | `src/cli-ops.ts:35-58,2340-2350`；`test/cli-ops.test.ts:1015-1035`（fake CLI 不写 `graph.json`，函数在 `existsSync` 早退）；`test/build-e2e.test.ts:92`（被 `GRAPHIFY_E2E` 门控，CI 跳过） | 308fe72 新增的"构建后写基线"语义（缺失基线→写；可信基线+非代码变更→不推进；full→推进）无 CI 常驻测试保护，回归不易被发现。建议用 fake CLI 写最小 `graph.json` + 临时 git 仓库补 3 条确定性单测 | 代码+测试阅读 |

### 2.2 P1 / P2 详情与复现

#### V-01（P1）`/graphify build code` 实际跑 `extract`，与文档/技能承诺相反

- **根因链**：`parseGraphifyAction('build code .')` 把 `code` 当模式名消费掉后返回 `{kind:'build', flags:[]}`（`src/commands.ts:131-145`；测试 `test/commands.test.ts:56-60` 也只断言 `kind:'build'`）。`handleBuildOrUpdate('build', …)` 走 `resolveGraphifyCliRuntime(config,{operation:'build',…})`，该函数 `operation = request.operation === 'update' ? ['update'] : []`（`src/server-process.ts:160`），于是 argv 为 `[projectRoot, ...flags]`。上游对裸路径的兜底是 `graphify <path>` → `extract <path>`（`_repos/graphify/graphify/cli.py:6791-6796`）。`extract` 只要 `semantic_files` 非空（项目里有 `.md/.pdf/图片`）就强制要 LLM key（`cli.py:5306-5331`），否则 exit 1。
- **文档承诺**：`README.md:98` "`/graphify build code` (or the page button) is local AST only; `/graphify full` runs headless semantic extraction (needs a backend key)"；`README.md:52` 首次使用让用户跑 `/graphify build code`；`README.zh.md:52,81` 同义；`skills/graphify/SKILL.md:89` "`graphify_build {mode:"code"}` (or `/graphify build code`). AST extraction only; no API key…"；`docs/DESIGN.md:36` 明确表格 "`code` → `graphify update <root>`"。
- **实测复现**（临时 git 项目：`hello.ts` + `README.md`，清空所有 LLM key）：
  ```
  /graphify build code  → kind: error
  Graphify failed: error: no LLM API key found (1 doc/paper/image file(s) need semantic extraction).
  ... Or pass --code-only to index just the code (local AST, no key) and skip the non-code files.
  graph.json exists: false
  /graphify update      → kind: success  ("Updating code graph ... (no LLM needed)")
  /graphify build --code-only → kind: success ("--code-only: skipping 1 non-code file(s) ...")
  ```
- **说明**：页面"构建索引"按钮（`client.js` → `POST /api/build {mode:'code'}` → `runGraphifyBuild` → `graphify update`，见截图 04 日志 "Updating code graph … (no LLM needed)"）与 `graphify_build {mode:"code"}` 都是对的；只有 Host 命令 `/graphify build [code]` 错。另外 `test/commands.test.ts` 只覆盖 `/graphify build . --code-only`、`/graphify full`、`/graphify update`，没有 `/graphify build code` 的 argv 断言，所以 CI 未暴露。
- **建议修复（优先改行为，保持文档/工具/UI 一致）**：在 `handleBuildOrUpdate` 的 `build` 分支把 `parseGraphifyAction` 解析出的"code 模式"映射到 `graphify update`（或等价地让 `resolveGraphifyCliRuntime` 在 operation=`build`+无未支持 flag 时产出 `['update', projectRoot, ...flags]`；若要保留 `graphify <root>` 的 extract 语义，则新增显式 `extract`/`full` 等价路径），并为 `/graphify build code` 增加 argv 测试。若坚持不改行为，则必须同步改 `README.md:52,98`、`README.zh.md:52,81`、`skills/graphify/SKILL.md:89`、`docs/DESIGN.md:36`、命令描述与 hint，明确 `/graphify build`/`build code` = 语义 `extract`（需 key），无 key 请用 `graphify_build {mode:"code"}`、页面按钮、`/graphify update` 或 `/graphify build --code-only`。**不要在 v0.1.0 原样发布现状。**

#### V-02（P2）子目录项目根的 freshness 假 fresh / 永久 stale

- **场景**：项目根是更大 git 仓库的子目录（如 monorepo 的 `packages/pkg`，自身没有 `.git`，`graphify-out/` 在 `packages/pkg/`）。本次 308fe72 恰好把 Web 路由放宽到"已注册工作区内部任意目录"，理由写明 "monorepos, packages"，ProjectResolver 也会在会话 cwd 为子目录且有本地图时返回该子目录为 `projectRoot`，所以这是被显式支持并被鼓励的布局。
- **根因**：`captureIndexedPathStates` 与 `getChangedSourceInventory` 在 `cwd=projectRoot` 下运行 `git diff --name-status -z -M … -- .`，git 输出的路径是**仓库根相对**（`packages/pkg/src/a.ts`），而 `git ls-files --others …` 在同一 cwd 输出的是 **cwd 相对**（`src/new.ts`）。代码统一用 `path.join(projectRoot, relPath)` 拼接（`freshness.ts:413-414,443-444,1221-1222`），跟踪文件路径被拼成 `packages/pkg/packages/pkg/src/a.ts` → 不存在；`getChangedSourceInventory` 的 `existsNow=false` 分支只在 `diffEntry.status==='deleted'` 时记账（`:1232-1238`），`modified` 被静默忽略 → `files:[]` + `complete:true` → `checkGraphFreshness` 走"content baseline 无变化"分支返回 **fresh**（`:805-814`）。
- **实测复现**（临时仓库 `root`，项目根 `root/packages/pkg`，`.gitignore` 含 `**/graphify-out/`）：
  1) 干净提交后 `writeGraphifyIndexMetadata(projectRoot)` → `baselineComplete:true`，freshness `fresh`（正确）。
  2) 仅修改已跟踪 `packages/pkg/src/a.ts` → freshness **`fresh`**（错误），reason `"Graph matches current Git HEAD (c374051) and working tree content baseline"`，`getChangedSourceInventory` 返回 `complete:true, files:[]`。
  3) 新增未跟踪 `packages/pkg/src/new.ts` → `stale`（正确，cwd 相对路径碰巧对）。
  4) 删除已跟踪 `src/b.ts` → `stale` 但样本路径是仓库根相对的 `packages/pkg/src/b.ts`。
  5) 若建图时已有脏跟踪文件：`writeGraphifyIndexMetadata` 的 diff 路径被重复拼接 → hash 失败 → `baselineComplete:false`、`indexedPaths:{}` → freshness 永久 `stale`（`"incomplete or untrusted source-state baseline"`）；`recordBuildFreshness` 因 prior 不可信跳过门禁后再次写入 `baselineComplete:false`，循环保持 stale。
- **影响**：修改了跟踪文件却报 FRESH → 守卫按"fresh"注入提醒/严格拒绝、prompt 声称图谱最新、`freshness.mode:"auto"` 不触发更新、页面"新鲜度"显示正常；用户会信任过期图。只影响"项目根为父 git 仓库子目录"的布局；仓库根=项目根时路径一致（本次 354 测试与仓库自身探针均正常）。
- **建议修复**：在 `projectRoot` 下取 `git rev-parse --show-prefix`（或对 diff/ls-files 传 `--relative` / `-c core.quotepath=false` 后按前缀裁剪），把 git 输出统一成"项目根相对"再拼接/记账；`ls-files` 用 `--full-name` 或同样裁剪；补子目录项目根的单测（修改/新增/删除/脏索引/false-fresh 拒绝）。若不想改 freshness，则应限制 metadata 方案只用于 git 仓库根项目（子目录项目退回文件系统启发式或标记 unknown），并在文档说明。
- **备注**：这段 git 路径逻辑来自基线 `freshness.ts`，但本次交付把"工作区子目录/包"作为卖点之一并放宽了 Web 路由，因此现在应视为本交付的可交付缺陷；改法很小，建议 v0.1.0 一并修。

#### V-03（P2 风险/决策）Web 路由允许已注册根下任意子目录 + 宿主 cwd 作根

- **现状**：`allowedProjects` = 已注册 workspace 根 ∪ `config.cwd` ∪ `process.cwd()`（`web-routes.ts:242-246`）；`resolveAllowedProject` 在 308fe72 后 `allowed = 根相同 || isInsideRoot(root, canonical)`（`:291-294`）。页面的 `/api/workspaces` 列表只列根，但 `GET /api/status|report|graph.html?path=` 与 `POST /api/build|export` 的 `path` 都是客户端可传的绝对路径；只要 realpath 后是某允许根的子目录即通过。
- **本机可证的条件**：桌面 profile 的已注册工作区之一是 "DSH 插件"（`D:\MyProject\研究学习\DSH插件`，截图 00–04 左侧可见）；其下包含 `_repos\graphify`、`_repos\_market-graphify\*`、`_deepseek-index\*`、其他插件目录等。放宽后这些全部成为可寻址项目——这是为了允许"在更大的工作区里操作插件自身 checkout"（截图 02 的路径输入就是该子目录）。同理，若某个工作区根是 `D:\MyProject` 或用户 home，则其下所有目录可寻址；若 DSH 宿主进程的 `process.cwd()` 是 home/盘根（本次未确认其值），`process.cwd()` 自动成为允许根会进一步放大范围。
- **实际暴露面评估**：路由挂在 DSH webServer `required` 鉴权下、无 CORS 头、`no-store`、`path` 必须存在且为目录、只读写固定产物名（`graphify-out/{graph.json,GRAPH_REPORT.md,graph.html,wiki/index.md,.graphify_analysis.json}`）并做 realpath 包含与大小上限；`build` 只允许 `code|update|full`、`export` 只允许 8 种格式，无任意 flag/命令。所以不是"任意文件读取/命令执行"，而是：**任意嵌套目录可被写入 `graphify-out/`（build/update/full）与导出产物；可读取嵌套目录里既有的 `graphify-out/` 报告/HTML**；`full` 还会把该目录的文档发给已配置的 LLM 后端。触发者需要是已认证的同源页面/脚本（或能驱动页面的用户输入），而模型本身有 bash，故不构成提权；但违背最小权限与 README "web routes only accept registered workspaces" 的旧表述（README 已改为"(and directories inside them)"，docs/UI.md 未改）。
- **建议**：把"写操作（build/export）"限制为**精确等于已注册根**（或仅允许显式登记的 `subProjects` 列表）；子目录如确有需要（本插件自身 checkout 场景）可只对只读 `status/report/graph.html` 开放，或加 `web.allowSubdirectories`（默认 false）并在 README 安全节写清"含子目录与宿主 cwd"及风险；同时把 `process.cwd()` 从自动根改为只在 `config.cwd` 显式配置时启用（或在文档中说明）。若产品决定保留现状，请至少更新 `docs/UI.md:136-141`、`locale/*.json:4` 并在此安全节写清边界（属风险决策，不是自动 fail）。

#### V-04（P2 文档）"Graphify writes under `graphify-out/`" 不准确

`README.md:104` / `README.zh.md:97`。实际写入点（均已核对上游 0.9.133 源码）：
- `graphify_advanced add-url` → `graphify add <url> [--dir]`：默认写 `<cwd>/raw/`（上游 `cli.py:3361-3395`；插件把 `--dir` 限制在项目内，见 `cli-ops.ts:1333-1342`）。
- `clone-repo` → 显式 `--out` 在项目内；缺省写 `~/.graphify/repos/<owner>/<repo>`（`cli-ops.ts:1356-1362`；README 已在工具描述里注明默认缓存）。
- `tree --output` / `reflect --out` / `merge-graphs --out` / `save-result --memory-dir` → 项目内指定路径（缺省在 `graphify-out/`）。
- `export obsidian --dir` / `export callflow-html --output` → 项目内指定路径（缺省在 `graphify-out/`）。
- `hook-install` / `hook-uninstall` → 写/删项目 git hooks（`.git/hooks` 或 `.githooks`，上游 `hooks.py`）。
- `provider-add` / `provider-remove` → `~/.graphify` 自定义 provider 配置（只存 `base_url`、`env_key` 名称、价格，不含 key 值）。
- 另外 `graphify extract --code-only` 等可能按上游在 `graphify-out/` 写 `manifest.json`、`cache/` 等（在 `graphify-out` 内）；本次未逐一验证上游全部写点。
- "The plugin never edits your source" 成立（插件代码不写源码；但 `hook-install` 会改 `.git/hooks`，`add-url` 会把抓取内容写进 `raw/`）。
- 建议改为："The plugin never edits your source files. Graphify writes its graph and reports under `graphify-out/`; `graphify_advanced` actions (`add-url` → `raw/`, `clone-repo --out`, `tree --output`, exports, git hooks, provider config in `~/.graphify`) write only to the paths you explicitly target inside the project or to Graphify's own caches/hooks."

#### V-05（P2 文档）CONTRACTS.md / UI.md 过期且入包

- `README.md:120` 写 "See [docs/CONTRACTS.md](./docs/CONTRACTS.md) for the module map"；`package.json` 的 `files` 包含 `docs`（打包清单确认 3 个 docs 均入包）。
- `docs/CONTRACTS.md:22-24` 仍写 Lead 写 `tsdown.config.ts`、feature-dev 写 `python/**`、host-dev "delete `src/web-client.ts`, `src/web-command.ts`"（这些文件/目录从未存在或已删除）；`:78` 写 web 路由 "only allow registered workspace roots"（308fe72 起还允许子目录）；`:96` 忽略列表与实现不一致（实现还忽略 `lib/build/dist/target/coverage/...`）。
- `docs/UI.md:136-141` 允许根列表未含子目录；`:149` 仍写"尚未在真实 profile 的 Web GUI 中挂载验收"（现已由 `verify/screenshots/00–04` 与真机调用证明）。
- 建议：把 `docs/CONTRACTS.md` 更新为当前模块图/权限规则，或改名为历史计划稿并在 README 指向 `docs/DESIGN.md`；更新 `docs/UI.md` 的 §3.2 与 §4 状态。属文档清理，不阻塞发布。

---

## 3. 已核验通过的面（未发现缺陷）

- **检查点完整性**：`ab6b187` tracked 树干净；`verify/screenshots` 5 张已跟踪且在 308fe72..ab6b187 间未变；`graphify-out/` 被 `.gitignore:49` 忽略、本次未被测试改动（mtime 仍为 19:13/19:14，早于验证开始）；已提交 `lib/`（21 js + 21 d.ts）与 `src/`（21 ts）一一对应，源码导入关系（20 个相对模块）在 `lib/` 中全部可解析，无缺失；干净克隆中 `tsc` 产物与已提交内容一致（仅行尾）。
- **清单/打包**：`package.json` 的 `main`/`types`/`exports`（`.`、`./client`、`./locale/*.json`、`./icon`、`./package.json`）指向的文件都在包内；`dsh.capabilities`（fs:read、fs:write、subprocess、network:ingress、system-prompt:write、tools:register）、`dsh.labels`（prompt-modification、remote-access）、`dsh.bundle.patch: ./cordis.patch.yml`、`dsh.client.inject`（locale/slots，platform web）齐全；`files` 覆盖 `lib`、`client.js`、`cordis.patch.yml`、`locale`、`icon.svg`、`skills`、`assets`、`docs`、README*、CHANGELOG、LICENSE*、NOTICE；`cordis.patch.yml` 的默认项（autoDetect/enablePromptSection/timeoutMs=60000）与 `Config` 默认一致；`engines.dsh ^0.4.0-rc.1` 与 `dsh --version` 0.4.0-rc.1 对齐；peer `@deepseek-ai/cordis ~4.3.0` 为 optional，devDeps 固定 0.4.0-rc.1，`pnpm-lock.yaml` 在干净克隆 `--frozen-lockfile` 下可复现安装。
- **工具面与计数**：`docs`/README 的 "22 tools full / 12 compact" 经代码与测试双重确认：`createGraphifyToolDefinitions` full 18（13 MCP + `graphify_status` + `graphify_capabilities` + `graphify_call` + `graphify_resource` + `graphify_project_resource`，`test/compact-mode.test.ts:52-90`）+ CLI 4 = 22（`test/plugin.test.ts:91` 断言 22）；compact 11（6 MCP + 5 常驻，`test/compact-mode.test.ts:37-49`）+ `graphify_build` = 12；13 个 MCP 工具名与上游 `graphify/serve.py` 对照一致（schema-drift 测试 + e2e 的 schema 校验）。
- **`src/cli-ops.ts` 安全**：全部子进程 `spawn(command, argv, {shell:false})` 或 `exec` 不经过 shell；Windows 终止用 `taskkill /pid <n> /T /F`（无 shell 拼接）→ 失败回退 `child.kill()`；超时/中止 3.5 s 兜底 settle；`withProjectQueue` 按 canonical realpath（Windows 小写）串行、异常不毒化队列；`runGraphifyCli` 校验参数为字符串且无 NUL、cwd 必须存在且为目录、`env` 只接受字符串值；`resolvePathInsideProject` 用"存在祖先 realpath + 缺失后缀"规范化后做 `path.relative` 包含判定（可防 `..`、绝对路径、已存在符号链接逃逸）；导出格式与各 flag 白名单逐项对照上游 0.9.133 `cli.py`（html/callflow-html/obsidian/wiki/svg/graphml/neo4j/falkordb 的 `--graph/--labels/--report/--sections/--output/--lang/--max-*/--diagram-scale/--node-limit/--no-viz/--no-hulls/--dir` 全部对应；`--push/--user/--password` 显式拒绝），`--output/--dir/--graph/--labels/--report/--sections` 均强制在项目内；高级动作 `cluster/label/tree/reflect/save-result/merge-graphs/global-*/hook-*/add-url/clone-repo/prs/benchmark/check-update/diagnose/provider-*/section/cycles` 的参数形状逐一对照上游（`prs` 位置参数 PR 号、`save-result --nodes` 多值+`--memory-dir`、`reflect --if-stale`、`check-update <path>`、`add`/`clone`/`provider add` 等均匹配；`clone-repo` 仅接受 github.com/SSH 形式 URL，`--branch` 禁 `..` 与 `-` 开头）；`provider-add` 只传 `--env-key <变量名>` 不传 key 值；`lookup`/`query`/`path`/`explain`/`affected`/`god`/`export` 的 `/graphify` 规划与上游子命令参数一致；`tokenizeCliInput` 保留 Windows 反斜杠、拒绝未闭合引号；`runGraphifyCliCommand` 对 build/update/status 返回宿主提示、其余按白名单规划。
- **`src/cli-tools.ts`**：4 个工具 schema/描述准确，`path` 显式路径先经 `isPathInside(workspace, explicitPath)`（realpath）拒绝外部项目并给出 `allowExternalProjects` 指引；`mode`/`format`/`action`/`flags` 均在生成 argv 前校验；`resolveTarget` 要求目录存在；`timeoutMs` 与信号透传；错误统一 `{text, isError}`，不向管线抛异常；compact 只注册 `graphify_build`。
- **`src/web-routes.ts`（除 V-03 风险）**：路径必须绝对、无 NUL、存在且为目录、经 `fs.realpathSync.native` 规范化并与允许根比较（Windows 小写）；产物路径固定；`readArtifact` 先 realpath 再判断是否越出项目根（403 `artifact-outside-project`），再 stat 限额（报告 2 MiB、HTML 20 MiB、graph.json 64 MiB、analysis 2 MiB），超限 413；`graph.html` 用 `Content-Security-Policy: sandbox allow-scripts allow-popups allow-downloads allow-forms` + `Referrer-Policy: no-referrer` 使其处于不透明源（不能读 DSH 源存储/API），该残余风险（仍可请求 CDN）已在 `docs/UI.md:144` 披露；所有响应 `Cache-Control: no-store` + `X-Content-Type-Options: nosniff`，JSON 错误信封统一；POST body 上限 1 MiB（超限 413、畸形/非对象 400、空体 `{}`）、`mode`/`format`/`path` 类型校验、未知格式 400；`build/export` 只把校验后的 `mode`/`format` 与 canonical `projectRoot` 传给 `runGraphifyBuild/Export`，无 flag 透传；`res.on('close')` 在未 `writableEnded` 时 abort 并透传 signal；`405` 带 `Allow`；`registerGraphifyWebRoutes` 自持 effect（幂等清理，无 `webServer` 不抛）；测试 `test/web-routes.test.ts` 覆盖 200/400/403/404/405/413/500、越界符号链接等。
- **`src/guard.ts`**：只监听 `tools/pre-execute` 且先 `await next()`，非 `allow` 的决定（deny/cancel/ask）原样返回；仅在 `read|grep|glob|bash|pwsh`、目标位于解析出的项目内且不在 `graphify-out`、shell 命令是保守读写单命令、且 `checkGraphFreshness === 'fresh'` 时触发；soft 模式只通过 `agent.inject` 注入 notice、按 `nudgeCap` 限次、注入不可用即永久停用；strict 每会话仅第一次命中置位后 deny 一次；状态按 `agent.id`/session 隔离并在 `agent/disposed` 清理；`toolStep` WeakMap 缓存每步每项目只跑一次 freshness；`dispose` 释放两个监听、清空 Map/WeakMap；解析器对 `; | & > < \` $( ${`、换行、`~ $ %` 展开一律拒绝，`find -delete/-exec/-fprint*`、`rg --pre/--output` 等写/执行选项拒绝，`--opt=value`/`-Path:value` 内联路径也做包含检查；`write`/`edit` 等工具不在集合内（永不拦截写）；失败全部 fail-open。
- **`src/auto-index.ts`**：默认 `off`；`watch` 时仅对有 `graphify-out/graph.json` 的根建 watcher；按根单 watcher、单在途 run；debounce 与 `minIntervalMs` 取 `max(lastChange+debounce, lastRunStarted+minInterval)`；运行中事件置 `pending` 合并为一次后续 run；忽略 `graphify-out/node_modules/.git/.hg/.svn/.dsh/.venv/dist/lib/build/target/...`；无名事件在自身运行中忽略防自触发；watcher error 关闭并允许后续重试；`dispose` 清 timer/关 watcher/丢弃迟到回调且幂等；`registerAutoIndex` 订阅 `agent/created` 时同步不抛；`observeWorkspaceRegistry`/`observeAgents` 对缺服务/异常降级。
- **`src/freshness.ts`（除 V-02）**：`writeGraphifyIndexMetadata` 原子写（临时文件 → `openSync(r+)` → `fsyncSync` → `closeSync` → `renameSync`，失败清理临时文件），修复了 Windows 上 fsync 句柄导致 rename EPERM 的问题；`readGraphifyIndexMetadata` 接受 v1/v2/v3；v3 不完整基线绝不报告 fresh（`:783-789`）；`getChangedSourceInventory` 用 per-path 基线哈希比较，能识别 revert/重命名/删除；`recordBuildFreshness`（`cli-ops.ts:35-58`）语义符合注释：缺失/不可信基线 → 成功后写新基线；可信基线 + 存在非代码变更或 inventory 不完整 → 不推进（保持 stale）；`full` 始终推进；`performPostUpdateValidation` 验证 `nodes` 与 `links|edges` 后才写；失败/异常一律 best-effort 不抛。仓库自身状态：因 10 个非代码文件在基线（9eae562）后变更，**状态保持 STALE 是设计正确行为**（非缺陷，见 V-15 备注）。
- **`src/index.ts` 接线/清理**：prompt（仅 `enablePromptSection`）、tools、cliTools、guard、autoIndex 用 `track()` 隔离注册失败；disposer 逆序调用并全部 try/catch，随后 `resolver.invalidate()` + `await client.dispose()`；`commands`、`skills`、`webServer` 通过 `ctx.inject` 子作用域 + 自身 effect 托管（缺失/异常均 warn 不抛）；`web.enabled === false` 不注册；`startAutoProvision` 失败被吞且默认 `autoProvision:false` 实际 no-op；`GraphifyMcpClient.dispose()` 清 reconnect/healthy timer 并关闭 client+transport；断开重连状态机有 generation 防旧子进程事件污染。
- **`src/skill-provider.ts` / `src/prompt.ts`**：`SKILL.md` frontmatter（name=`graphify`、description、whenToUse、正文非空）解析通过，`skills.register({name, description, whenToUse, source:'runtime', content, path, resourceBase:{kind:'directory', path:skills/graphify}})` 与 DSH 0.4.0-rc.1 契约一致，失败 fail-soft 返回 no-op disposer，重复 dispose 幂等；prompt section `name:'graphify:guidance', order:250`，`text(context)` 仅在 session cwd（或 config 回退）解析出 `hasGraph` 时返回文本，无图返回 `''`；文本按 `toolPrefix` 与 compact/full 动态列真实工具名（`graphify_build/export/lookup/advanced` 等）。
- **`src/commands.ts`（除 V-01/V-09）**：`status` 不 spawn MCP 除非共享 client 且 probe；`/graphify update` 只对可信 v3 基线 + 仅代码变更推进 checkpoint（`.md`、混合变更均不推进，有测试 `test/commands.test.ts:248-364`）；`/graphify full` 走 `runGraphifyBuild('full')` 并在校验后写元数据（测试 `:666-711`）；`--code-only` 成功后会删除旧 metadata 并提示不建立全量基线；委派子命令支持 query/path/explain/affected/god/lookup/export/adv/tree/reflect/cluster/label/prs/section/cycles/benchmark/diagnose/hook；取消/超时会终止子进程（有测试）。
- **`src/status.ts` / `src/server-process.ts` / `src/detector.ts` / `src/project-resolver.ts`**：`collectGraphifyStatus` 各指标独立降级（git 失败/大图/JSON 坏均不抛）；`overall` 语义（error > unavailable > missing > connected 下 stale/fresh/unknown → healthy/stale/unknown，未探测 → unprobed）自洽；运行时发现覆盖 `cliCommand`、自定义 `command`、PATH、`~/.local/bin`、`uv tool bin`（`uv tool dir --bin` 解析末行）、`uv run --with` 兜底；`DSH_GRAPHIFY_HOME`/`DSH_GRAPHIFY_UV_BIN` 隔离钩子；`findInDirs` 在 Windows 大小写不敏感且按 PATHEXT；`detector` 向上遍历 + `.graphify_root` 标记；`ProjectResolver` 缓存按 `graph.json` mtime/report/wiki 存在性失效、支持 `invalidate`、多会话隔离有测试。
- **`src/tools.ts`**：MCP 工具参数与上游一致，`project_path` 显式路径经 `validateProjectPathAccess`；`graphify_resource` 直读 MCP 默认项目（描述已注明可能与会话项目不同，建议用 `graphify_project_resource`）；`graphify_project_resource` 的 report/wiki/stats 做 realpath 且要求在 `graphDirectory` 内、`stats` 限 50 MiB；`graphify_call` 仅转调 MCP。
- **文档计数与默认值**：README/README.zh 的工具数（22/12）、4 个 CLI 工具、`/graphify` 子命令列表、`graphify_advanced` 动作列表、`/graphify build --code-only` 与 `graphify_build` 的 flag 描述、配置表默认值（toolMode full、enablePromptSection true、guard soft/3、freshness warn/120000、autoIndex off/20000/180000、web enabled、autoProvision false、graphifyVersion 0.9.133、timeoutMs 60000）与 `src/config.ts` 实际默认逐项一致；`/graphify build code` 与"只写 graphify-out"两处除外（V-01/V-04）。
- **许可证/归属（除 V-07）**：本仓 `LICENSE` 为 MIT 且致谢三方 MIT 项目；`LICENSE-APACHE-2.0` 为 Apache 2.0 全文；`NOTICE` 列明 4 个来源及 Graphify 的 NOTICE 原文；`skills/graphify/references/` 每个上游引用文件头部都带 `Adapted from Graphify …, Copyright 2026 Safi Shamsi and the Graphify contributors. Licensed under Apache-2.0. Upstream version: graphifyy 0.9.133` 注释；`dsh-no-key-pipeline.md` 标明新写；`ATTRIBUTION.md` 说明改动范围。上游三方均为 MIT（QuantumKuba LICENSE 版权行另见 V-07），Graphify 为 Apache-2.0 + 历史 MIT 部分，融合无许可冲突。原始 `assets/dsh-graphify-overview.png`（旧品牌）已在 ab6b187 删除。
- **UI 证据（5 张截图逐张查看）**：
  - `00-original-session.jpg`：安装后原始 DSH 会话（侧栏已出现 **Graphify** 条目），主区域为普通对话，证明插件挂载前基线。
  - `01-graphify-empty-state.jpg`：Graphify 页空态（项目 `D:\MyProject\Dokimel AI` 无图）：标题/副标题、`刷新/增量更新/全面抽取/开始构建`、工作区下拉 + 路径输入 + 应用、项目/图谱文件/运行时（`C:\Users\81521\.local\bin\graphify.exe · v0.9.133`）、空态图标与"这个项目还没有知识图谱 / 索引只做本地 AST 解析，不消耗 API Key，也不会修改源码。"、开始构建按钮、底注工具入口。版面无溢出/错位；小瑕疵：工作区下拉文本被截断为 `Dokimel AI — D:\MyProject\Doki`（无省略号），且路径是子目录时下拉显示占位"选择工作区…"（见 02）。
  - `02-workbench-populated.jpg`：有图工作台（本项目仓库）：节点 **1,615**、边 **3,463**、社区 **93**、图谱体积 **1.3 MB**、置信度 99%（已提取 3430 / 推断 34 / 存疑 0）、版本 0.9.133；徽章 报告/交互图/Wiki + 新鲜度"已过期"；操作条 打开交互图/查看报告/Wiki 文章下拉/生成 Wiki；上帝节点 Top10（cli-ops.ts 123、cli-ops.js 92、index.ts 73 …）与社区 Top8；底部工具入口提示。布局对齐、对比度正常、无横向溢出；"已过期"与仓库当前 metadata（head=9eae562）一致（非缺陷）。
  - `03-page-build-running.jpg`：构建进行中：顶部按钮置灰、"正在执行…"状态、打开交互图/Wiki/生成 Wiki 禁用、构建日志卡片出现"正在执行…"与占位日志。状态可见性清楚；"查看报告"仍可点（合理，旧报告仍有效）。
  - `04-page-build-complete.jpg`：构建完成：节点 1,615 / 边 **3,465** / 社区 **98** / 置信度 99%（3432 提取 + 34 推断）/ 版本 0.9.133；日志胶囊"完成"，CLI 输出 `Updating code graph in … (no LLM needed)… [graphify watch] Incremental: re-extracting 4 of 123 scanned files …`，证明页面"构建索引"确实走 `graphify update`（AST-only）；日志滚动区内文本清晰可读。观察：构建完成后新鲜度徽章仍显示"已过期"（因当时存在 `.gitignore/LICENSE/NOTICE` 等非代码变更，`recordBuildFreshness` 按设计不推进基线；与 §1 #13 一致），发布用截图如希望展示"新鲜"，需在无未覆盖非代码差异的仓库或 full 重建后另拍；不属缺陷。
  - 结论：5 张截图覆盖"原会话 → 空态 → 有图 → 构建中 → 构建完成"，内容真实（数字与仓库 `graphify-out/graph.json` 的 1,615 nodes / 3,465 edges / 98 communities 对得上），无破版、遮挡、不可读文字或溢出等可见缺陷；小 UX 备注见 V-16。
- **测试隔离/回归扫描**：干净克隆（无 `graphify-out/`、无 verify 之外未跟踪文件、`DSH_GRAPHIFY_HOME` 空、PATH 无 graphify/uv、无 API key）下 349 pass / 5 skip / 0 fail，证明当前测试**不依赖**仓库根 `graphify-out/`、真实 `~/.local/bin`、真实 home、网络或 `~/.dsh` profile；测试写入均用 `os.tmpdir()` 临时目录（`freshness`、`web-routes`、`commands`、`auto-index`、`mcp-client` 等）；`marketplace-resilience` 用空 PATH/空 home 验证无运行时挂载；`packed-install` 在干净克隆中真实 `pnpm run build` + `pnpm pack` + `tar` 验证包内容；`graphify-e2e`/`build-e2e` 的 5 个真实 CLI 测试被 `GRAPHIFY_E2E=1` 门控（CI 跳过，符合预期）；未发现依赖真实 home 目录、网络或 `gh` 登录的测试（`gh` 相关用 fake）。
- **已安装副本**：当前是 `link:` 符号链接（profile `package.json` 中 `"dsh-graphify-workbench": "link:D:/…/dsh-graphify-workbench"`），已安装内容与仓库工作树同一 inode，`lib/index.js` 哈希一致；profile 的 `cordis.patch.yml` 中没有 graphify 覆盖行（由插件自带 `cordis.patch.yml` 作为 bundle patch 注入默认 `autoDetect/enablePromptSection/timeoutMs`），因此当前行为=默认配置（toolMode full、guard soft、autoIndex off、web on）。Lead 后续改为 GitHub 源安装后此符号链接关系会变，不在本次只读验证内。

---

## 4. 未验证 / 残留未知

1. **未在真实 DSH 宿主重放工具/命令/UI 交互**：按只读约束未调用 `graphify_status`/`graphify_build`/`graphify_query_graph` 等真机工具，未在桌面 Web GUI 点击按钮或打开 `graph.html`；依赖 Lead 的真机调用记录 + 5 张截图 + 本报告对代码/测试/真实 CLI 的独立核验。`/graphify build code` 的缺陷用导出的真实 `registerGraphifyCommand` handler + 真实 CLI 在临时项目复现，未在 DSH 会话里复跑（行为等价）。
2. **LLM 语义链路未实测**：`graphify_build {mode:"full"}` / `/graphify full` 的成功路径（需 LLM key）、skill 的无 key 子代理语义流水线（`dsh-no-key-pipeline.md`）、`cluster`/`label` 的 LLM 命名、`graphify extract --backend` 真实外发——本机无 API key，我只验证到"无 key 时正确报错 + 提示"以及参数规划对照上游。`full` 的真实耗时/超时（900 s）与页面长请求在 DSH webServer 超时下的表现未验证。
3. **未实跑的高级动作/导出**：`callflow-html`、`obsidian`、`svg`、`graphml`、`neo4j`、`falkordb` 的真实导出、`tree`、`reflect`、`save-result`、`merge-graphs`、`global-*`、`hook-*`、`clone-repo`、`add-url`、`prs`（需 `gh` 登录）、`benchmark`、`diagnose`、`provider-*`；只核对了规划 argv 与上游 0.9.133 解析器一致 + 单测（fake CLI）。`svg` 依赖 matplotlib、`prs` 依赖 `gh` 等环境前提未实测。
4. **`autoProvision: true`、`autoIndex.mode: "watch"`、`guard.mode: "strict"`、`freshness.mode: "auto"` 在真机 DSH 会话中的端到端行为**未实测（默认关闭/soft；分别由 `host.test.ts`、`auto-index.test.ts`、`guard*.test.ts`、`tools`/e2e 单测覆盖到逻辑层）。
5. **`graph.html` 在 CSP `sandbox` 下的真实浏览器交互**（vis-network 自 `unpkg.com` 加载）未在本次重测；`docs/UI.md:144` 已披露需外网 CDN 的残余风险。`screenshots` 未包含 graph.html 视图。
6. **Node 22.18 未实跑**（仅 Node 24.12.0；`engines` 要求 ≥22.18，CI 矩阵只跑 Node 24）；Linux 原生路径（`~/.local/bin`、`:` 分隔、POSIX 进程组终止）只由带 platform 注入的单测和 Lead 的 ubuntu CI 覆盖，我未在 Linux 上实跑。
7. **GitHub Actions 结果**：Lead 告知 `ab6b187` 的 ubuntu-latest 已 SUCCESS（354 tests / 345 pass / 5 skipped / 0 fail）；我未直接查询 `gh run` 验证，且我的干净克隆模拟得到 349 pass + 5 skipped = 354（与 Lead 消息的 345 有 4 的差异，可能为口径/统计差异；以我实际观察的 349 为准），但"无失败、仅 5 个环境门控跳过"的结论一致。
8. **市场/发布外部步骤**：GitHub Release tarball URL（`releases/download/v0.1.0/dsh-graphify-workbench-0.1.0.tgz`）尚未存在/未验证；awesome-dsh-plugin 条目、市场对 `screenshots.json` 的读取位置（仓库 or tarball，见 V-08）、`dsh plugin add -w <tarball>` 的真实安装过程均未执行（只确认 `dsh plugin --help` 转发 pnpm、`-w` 为 pnpm 合法参数）。
9. **已注册工作区集合与宿主 `process.cwd()` 的实际取值**未直接从 DSH 运行时读出（推断依据为截图侧栏与 profile `package.json`）；因此 V-03 的实际暴露范围取决于当时注册表内容，本报告按"已注册根及其全部子目录 + 宿主 cwd 子目录"上界评估。
10. **上游 Graphify 0.9.133 对非代码文件语义层的全部写点**（如 `.graphify_detect.json` 等是否落项目根）未逐一穷举；V-04 只列已核对源码的确定写点。

---

## 5. 变更声明

- 本次验证遵守只读约束：**除本报告 `verify/VERIFIER-REPORT.md` 外，未修改、创建、删除仓库内任何文件**；未 commit、未 push、未改 tag/分支；未修改 DSH profile、已安装副本、`~/.dsh`、`~/.graphify` 或任何用户配置；未安装任何全局包（`npx -y dsh-standards@1.7.0` 仅用 npx 缓存执行只读检查；`pnpm install --frozen-lockfile` 仅发生在 `%TEMP%` 的干净克隆中）。
- 仓库状态：验证结束时 `git status --short --untracked-files=all` 仅会出现本报告 `?? verify/VERIFIER-REPORT.md`（撰写前为空）；HEAD=`ab6b187a3aeff363d4c91b015ba67422bb279d5e`。
- 验证产生的临时文件全部位于 `%TEMP%`（干净克隆 `gwb-verify-a08bd296`、探针项目/脚本 `gwb-*`、日志 `gwb-*.log`），可随时删除；仓库内 `graphify-out/` 未被读写（mtime 保持 2026-12-28 19:13/19:14）。
- 说明：在验证过程中 Lead 更新了检查点（`308fe72` → `ab6b187`，仅测试隔离 + 资产 + README 截图段，运行时零改动）；本报告结论基于 `ab6b187`，并记录了 `308fe72` 上的干净克隆复现结果。

---

## 6. 复验 Addendum（f358730）

> 复验日期：2026-12-28（Asia/Shanghai）；复验对象：`f3587303ff898a6afbec7726a5c21d9e3b699d5d`（父 `dcecb4b`）；复验方式：只读独立复核 + 临时目录探针；本节仅为追加，不改写原报告与原始发现。

### 6.1 检查点与改动范围

- **检查点**：`f3587303ff898a6afbec7726a5c21d9e3b699d5d`（`main`）。`f358730` 仅新增/更新 `assets/screenshots/*`、`verify/screenshots/05-restored-original-session.jpg` 与 `screenshots.json`；运行时/文档修复在父提交 `dcecb4b`，相对 `ab6b187`。
- **工作树**：复验开始时 `git status --short --untracked-files=all` 为空；`ab6b187..f358730` 共 43 个文件变化（见 `git diff --stat ab6b187 f358730`），其中运行时代码：`src/{commands,freshness,cli-ops,web-routes,config,version}.ts`、`client.js`、`lib/*`（已重新构建并提交）、`locale/{en,zh}.json`；文档/许可：`README.md`、`README.zh.md`、`CHANGELOG.md`、`docs/{CONTRACTS,UI}.md`、`LICENSE`、`LICENSE-MIT`(新)、`NOTICE`、`skills/graphify/references/ATTRIBUTION.md`；打包：`package.json`（`files` 增 `LICENSE-MIT`）、`screenshots.json`、`assets/{icon-180.png,screenshots/*}`；验证资产：`verify/{UI-REVIEW.md,VERIFIER-REPORT.md,screenshots/05-*.jpg}`；测试：`test/build-freshness.test.ts`(新)、`commands`、`freshness`、`web-routes`、`client`、`graphify-e2e`、`manifest`、`packed-install`。
- **环境**：同原报告（Windows 11、Node `v24.12.0`、pnpm `11.22.0`、真实 `graphify 0.9.133`、DSH `0.4.0-rc.1`）。

### 6.2 复验命令与结果

| # | 命令 / 操作 | 作用域 | 结果 |
|---|---|---|---|
| 1 | `git rev-parse HEAD`、`git status --short --untracked-files=all` | 仓库 | HEAD=`f358730…`；工作树空（仅本报告追加后变为 `M verify/VERIFIER-REPORT.md`） |
| 2 | `pnpm run typecheck`；`pnpm run build`；随后 `git status --short` / `git diff --stat` | 仓库（f358730） | typecheck exit 0；build exit 0；**build 后工作树仍 clean、`git diff --stat` 为空**（`lib/` 与已提交一致） |
| 3 | `GRAPHIFY_E2E=1 node --test "test/*.test.ts"` | 仓库（f358730，真实 graphify 0.9.133） | **364 tests / 62 suites / 364 pass / 0 fail / 0 skipped / 0 cancelled**，57.2 s（与 Lead 预期 364/364 一致） |
| 4 | `git clone --no-hardlinks` 到 `%TEMP%\gwb-reverify-fec9f385` → `git checkout f358730` → `pnpm install --frozen-lockfile` → typecheck/build → `node --test "test/*.test.ts"`（PATH 移除 graphify/uv 与 gh，`DSH_GRAPHIFY_HOME`=空临时目录，无 `DSH_GRAPHIFY_UV_BIN`，API key 全清，`GRAPHIFY_E2E` 未设） | 干净克隆（f358730），CI 模式 | install exit 0（2 s）；typecheck 0；build 0；**364 tests / 62 suites / 359 pass / 5 skipped / 0 fail / 0 cancelled**，56.2 s（5 个 skip = `GRAPHIFY_E2E` 门控的 build-e2e×2 + graphify-e2e×3；与 Lead 预期 359 pass / 5 skipped / 0 fail 一致） |
| 5 | `gh run view 52288510779 -R lion231226/dsh-graphify-workbench --log`；`gh run list -R … -L 5` | GitHub Actions（只读） | `f358730` 的 `ci` 运行 **completed success**（30 s）；日志：`ℹ tests 364` / `ℹ pass 359` / `ℹ fail 0` / `ℹ cancelled 0` / `ℹ skipped 5`；`ab6b187` 运行 success，`308fe72` 运行 failure（历史）；`gh repo view --json licenseInfo` → `{key:"mit", name:"MIT License"}` |
| 6 | `npx -y dsh-standards@1.7.0 check . --scope entry --entry-claim static --no-exec --host-version 0.4.0-rc.1` | 干净克隆（f358730） | exit 0；**Passed 11**（DSC-01,02,04–10,12,13）；**NA 2**（DSC-03、DSC-14）；**非阻塞 WARN 2**（C-11.2、C-11.5）——与上轮一致 |
| 7 | `npm pack --dry-run --ignore-scripts --json` | 干净克隆（f358730） | **74 个文件**；**含** `LICENSE`、`LICENSE-MIT`、`LICENSE-APACHE-2.0`、`NOTICE`、`README.md`、`README.zh.md`、`CHANGELOG.md`、`docs/{CONTRACTS,DESIGN,UI}.md`、`assets/icon-180.png`、`assets/screenshots/{workbench-populated,graphify-empty-state,workbench-build-running,workbench-build-complete}.jpg`、`lib/`（21 js + 21 d.ts）、`locale`、`skills`、`client.js`、`icon.svg`、`cordis.patch.yml`、`package.json`；**不含** `test/`、`src/`、`verify/`、`graphify-out/`、`node_modules/`、`screenshots.json`、`assets/dsh-graphify-overview.png`。README 的 3 个图片引用（`assets/screenshots/workbench-populated.jpg`、`graphify-empty-state.jpg`、`workbench-build-complete.jpg`）**全部在包内**；README 的本地链接（`docs/CONTRACTS.md`、`docs/UI.md`、`LICENSE`、`LICENSE-APACHE-2.0`、`LICENSE-MIT`、`NOTICE`）**全部在包内** |
| 8 | `LICENSE-MIT` 与上游 `_repos/graphify/LICENSE-MIT` 对比 | 文件 | 两者均 1,089 B，SHA-256 同为 `3B89CDF398ADAC954ABAE52DEC007446C50564DBEF239E0D48AF883D094D2A1B`（**逐字一致**） |
| 9 | **V-01 探针**：导出 `registerGraphifyCommand` handler + 真实 graphify 0.9.133，临时 git 项目（`hello.ts` + `README.md`），清空全部 LLM key | `%TEMP%\gwb-v01-*` | 见 §6.3 V-01（全部符合预期） |
| 10 | **V-02 探针**：真实 `lib/freshness.js`，临时 git 仓库，项目根 `packages/pkg`（无独立 `.git`） | `%TEMP%\gwb-v02*` | 见 §6.3 V-02（两种子场景均修复） |
| 11 | 只读调用 `checkGraphFreshness` / `evaluateAutoUpdateEligibility` / `getChangedSourceInventory` 于仓库本身 | 仓库（f358730） | 基线 head=`9eae562`，当前 HEAD=`f358730`；inventory 完整：53 个变更文件，其中 **27 个非代码文件** → `stale`、`requires-full-refresh`（截图里 22/24 为各自拍摄时刻的快照；该数字是动态的，当前为 27，与截图不矛盾） |
| 12 | 逐张查看新截图（read_image） | `assets/screenshots/{workbench-populated,workbench-build-running,workbench-build-complete,graphify-empty-state}.jpg`、`verify/screenshots/05-restored-original-session.jpg` | 见 §6.4 |

### 6.3 逐项复核（处置依据）

**V-01（P1）→ fixed.** `src/commands.ts:333-350`：`handleBuildOrUpdate` 在 `operation === 'build' && !flags.includes('--code-only')` 时调用 `runGraphifyBuild(config, {mode:'code', projectRoot, flags, signal})` → `graphify update <root> [...flags]`；`--no-viz` 已从所有允许集移除，`update` 仅 `--force/--no-cluster`，`build`/`full` 为 `--force/--no-cluster/--code-only`（`commands.ts:83-121`）。`handleFullBuild` 仍走 `extract`。真实 CLI 探针（临时项目含 `README.md`、无 key）：
- `/graphify build code` → **success**，首行 `Updating code graph in … (no LLM needed)...`，`graph.json` 生成，freshness = **`fresh` / strategy=`metadata` / metaVersion=3 / baselineComplete=true**（reason：`Graph matches current Git HEAD (9f6b60c) and working tree fingerprint`）；干净项目只跑一次 `/graphify build code` 同样 success + metadata fresh。
- `/graphify build`、`/graphify build --force`、`/graphify update` → 均 **success**（`update` 路径）。
- `/graphify build --no-viz` → `error: Only --force, --no-cluster and --code-only are accepted by /graphify build (got --no-viz).`
- `/graphify update --no-viz`、`/graphify update --code-only` → 对应 `Only --force and --no-cluster ...` 拒绝。
- `/graphify build --code-only` → success（`[graphify extract] … --code-only: skipping 1 non-code file(s) … no LLM extraction`），metadata 被删除（`metaVersion:null`），freshness 为 `git-heuristic`（干净工作树→fresh；不建立全量基线，与 README/CONTRACTS 的新表述一致）。
- 新测试 `test/commands.test.ts:134-161`：对 `build .`、`build code .`、`build --force .` 断言 fake CLI `argv[0] === 'update'`、含项目根、不含 `extract`；`test/commands.test.ts:36-58` 断言 update 拒绝 `--code-only`/`--no-viz`、build 拒绝 `--no-viz`、`--no-viz` 已不在语法内。`test/graphify-e2e.test.ts:142,224` 同步去掉 `--no-viz`。**原 P1 关闭。**

**V-02（P2）→ fixed.** `src/freshness.ts` 四处 git diff 均加 `--relative`：`computeWorkingTreeFingerprint`（`:305`，`git diff --binary --relative HEAD`）、`captureIndexedPathStates`（`:394`，`--name-status -z -M --relative HEAD`）、`getChangedSourceInventory` 旧元数据分支（`:1140`）与主分支（`:1177`，`--relative indexedHead`）；`git ls-files --others` 在子目录 cwd 本就输出 cwd 相对路径，无需改。真实探针（`packages/pkg` 为项目根）：
- **Case A（干净基线）**：`writeGraphifyIndexMetadata(projectRoot)` → `baselineComplete:true`、`indexedPaths:{}`；干净时 `fresh`；**修改已跟踪 `packages/pkg/src/a.ts` → `stale`**（`1 file(s) modified`，**sample=`["src/a.ts"]`**）；`getChangedSourceInventory` → `complete:true, [{path:"src/a.ts", status:"modified"}]`；修改项目根之外的仓库顶层 `README.md` 不计入（仍 1 file）；新增未跟踪 `src/new.ts` → 2 files（`src/a.ts`、`src/new.ts`）。**不再假 fresh。**
- **Case B（脏基线）**：建图时已有脏跟踪文件 → `baselineComplete:true`、`indexedPaths={"src/a.ts":{kind:"modified",hash:…}}`；刚建完 `fresh`；再改该文件 → `stale`（sample=`["src/a.ts"]`）；改回索引时内容 → `fresh`；**不再永久 stale**。补充：父仓库任意新提交（即使只改项目根之外的 `README.md`）会因 repo 级 HEAD 变化被判 `stale`（保守假 stale，无害；非缺陷，仅记录）。
- 新测试 `test/freshness.test.ts:1502-1610`（`Freshness when the project root is a subdirectory of a git repository`，2 个用例）覆盖上述全部断言。**原 P2 关闭。**

**V-03（P2 风险）→ accepted-with-note.** `src/web-routes.ts:241-252`：`allowedProjects` 仅当 `seen.size === 0`（无已注册 workspace 且无 `config.cwd`）时才 `add(process.cwd())`；`defaultProject = configured ?? 首个允许根 ?? process.cwd()`。`:293-303` 保留"允许根 = 已注册 workspace 主目录 + 配置的 cwd（+ 无任何根时的 process.cwd()）"，且每个根覆盖其内部任意子目录，并写明"Deliberate boundary … See README Security and limits and docs/UI.md"。文档/代码/测试一致性已核对：
- 代码：上述 `web-routes.ts:241-252,293-303`；测试：`test/web-routes.test.ts:310-352`（registry 存在时不再列出 `process.cwd()`；有 `config.cwd` 时不再追加 `process.cwd()`；仅当两者皆无才列出 `process.cwd()`）、`:529-567`（stale + `autoUpdate` 结构化资格）、既有 403/404 越界测试仍通过。
- 文档：`README.md:127` / `README.zh.md:112`（"registered workspace roots and directories inside them, plus a configured cwd; process.cwd() only when neither exists … prefer narrow workspace roots for least privilege"）；`docs/UI.md:136-143`（同样规则 + 子目录说明）；`locale/en.json:4` / `locale/zh.json:4`（描述含子目录与 cwd 回退）；`docs/CONTRACTS.md:85,92`；`docs/DESIGN.md` 未受影响。
- **风险判断：v0.1.0 可接受（accepted-with-note）。** 残余风险 = 已注册工作区（如本机 "DSH 插件"=`D:\MyProject\研究学习\DSH插件`）内任意嵌套目录仍可被 `/api/status|report|graph.html` 读取既有的 `graphify-out/` 产物，并可被 `POST /api/build|export` 在其下写 `graphify-out/`（`full` 会把该目录文档发给已配置后端）；但：需已认证同源 Peer（webServer `required`）、无 CORS、`no-store`、只允许固定 5 个产物名（realpath 包含 + 大小上限）、build/export 只接受校验后的 `mode`/`format`/`path`（无 flag/命令注入）、`process.cwd()` 不再隐式成为根、文档已要求用窄工作区根。建议后续版本加 `web.allowSubdirectories`（默认 false）或把写操作限制为精确根；当前披露充分，不阻塞。**小备注**：`test/web-routes.test.ts` 尚无"已注册根的子目录应允许（200）"的显式单测（`process.cwd()` 回退与外部 403 均已测；真实宿主截图 02 以 `DSH插件\dsh-graphify-workbench` 子目录成功渲染即为运行时证据），后续可补一条。

**V-04（P2 文档）→ fixed.** `README.md:119-127` / `README.zh.md:106-114` 重写安全节，逐项对照上游 0.9.133 源码核对为真：`add-url` 写 `raw/` 或项目内 `dir`（`cli.py` add 分支、`cli-ops.ts:1333-1342`）；`tree --output` / `reflect --out` / `merge-graphs --out` / `save-result --memory-dir` / `export obsidian --dir` / `export callflow-html --output` 只写项目内传入路径（`cli-ops.ts` 对应 plan）；`hook-install`/`hook-uninstall` 写项目 git hooks（上游 `hooks.py` 用 `GIT_DIR` 的 hooks）；`global-*`/`provider-*` 写 `~/.graphify`（上游 `global_graph.py:10` `_GLOBAL_DIR = Path.home()/".graphify"`；`llm.py:268-271` `~/.graphify/providers.json`）；`clone-repo` 缺省写 `~/.graphify/repos/<owner>/<repo>`（上游 `_clone_repo` 文档与实现）；`autoProvision` 执行 `uv tool install` 到 uv 工具目录；`provider-add` 只存 `base_url`/模型/环境变量名，不存 key；`add-url` 会出站抓取（含传入的 localhost/内网）；`graphify_export` + `/graphify export` 走同一 `buildExportArgs` 且 8 种格式一致；页面下拉 5 种（`client.js:94-98`：Wiki/交互 HTML/SVG/GraphML/Obsidian）；extras 列表 `mcp/svg/pdf/office/video/leiden/watch` 均存在于上游 `pyproject.toml`（另还有 neo4j/falkordb/google/postgres，README 未列但非错误）；`uv tool install "graphifyy[mcp,svg,pdf,office]==0.9.133"` 语法有效。**原 P2 关闭。**

**V-05（P2 文档）→ fixed（残留 2 个 P3 小疵，见 V-17/V-18）.** `docs/CONTRACTS.md` 已整体重写为公开架构契约（109 行）：模块表与实际 `src/` 一一对应（无 `python/**`、`tsdown.config.ts`、`web-client.ts`/`web-command.ts`）；`/graphify` 行为表（build/build code=local AST；full=extract；`--code-only`=extract code-only 不写基线；update 仅 `--force/--no-cluster`）；freshness 基线规则、guard、auto-index、Web API、边界、disposal、开发/验证命令与真实一致。`docs/UI.md` 更新：§2.1 改为"先 `/api/workspaces` 再 status（顺序执行）"（与 `client.js:607-650` 的 `booted` 门控一致）；§2.3 字典键补入 6 个新键；§2.4 五种页面导出；§3.1 `autoUpdate` 结构化资格；§3.2 允许根与 `process.cwd()` 回退；§4 更新为"2026-12-28 已在真实 DSH Desktop 0.4.0-rc.1 完成验收"，§5 更新真实宿主验收记录与未验证项。残留：`docs/CONTRACTS.md:104` 仍写 "354 tests"（V-17）；`:109` 引用不存在的 `verify/VERIFICATION.md`（V-18）。**原 P2 关闭（附 2 个 P3 文档小疵）。**

**V-06（P3）→ fixed.** `locale/en.json:4` 现为 "…registered workspaces and their subdirectories, plus a configured cwd (falling back to the current working directory only when neither exists)"；`locale/zh.json:4` 同步为"已注册工作区及其子目录、配置的 cwd（两者都没有时回退到当前工作目录）"。与 `web-routes.ts:241-252,294` 行为一致。

**V-07（P3）→ fixed.** ① `LICENSE` 现为纯标准 MIT 文本（仅 `Copyright (c) 2026 dsh-graphify-workbench contributors`，原 `Portions copyright …` 三行移除），`gh repo view --json licenseInfo` 返回 `{key:"mit", name:"MIT License"}`；② `LICENSE-MIT` 为上游 Graphify `LICENSE-MIT` 逐字复制（1,089 B，SHA-256 与上游一致）；③ `NOTICE` 逐字保留各上游版权行：QuantumKuba 上游 `Copyright (c) 2026 DeepSeek`、clrockrock `Copyright (c) 2026 clrockrock`、Jov3c `Copyright (c) 2026 DSH-Graphify contributors`、Graphify NOTICE 原文，并说明 Apache-2.0 与 pre-relicensing MIT 的对应文件；④ `skills/graphify/references/ATTRIBUTION.md:11` 更新为 `LICENSE-APACHE-2.0` + `LICENSE-MIT` + `NOTICE` 三件套；⑤ `package.json.files` 增 `LICENSE-MIT`，`test/manifest.test.ts:37` 与 `test/packed-install.test.ts:41` 断言其入包，`npm pack` 实测含 `LICENSE-MIT`。**原 P3 关闭。**

**V-08（P3）→ accepted-with-note（按设计保持）.** `screenshots.json` 仍不在 npm `files`（根文件仅作仓库级市场清单/元数据）；但清单指向的 3 张图 `assets/screenshots/{workbench-populated,graphify-empty-state,workbench-build-complete}.jpg` 均在包内（另含 `workbench-build-running.jpg`）。若市场从 GitHub 仓库读 `screenshots.json` 并按仓库路径取图则完整可用；若市场要求清单本身随 tarball 分发，则需把 `screenshots.json` 加入 `files`——属市场 PR 阶段确认项（Lead 计划中，非阻塞）。

**V-09（P3）→ fixed.** `src/commands.ts:83-121` 定义 `BUILD_FLAGS = ['--force','--no-cluster','--code-only']`、`UPDATE_FLAGS = ['--force','--no-cluster']`、`FULL_FLAGS = ['--force','--no-cluster','--code-only']`、`ALLOWED_GRAPHIFY_FLAGS`（导出面）= 前三者去掉 `--no-viz`；`parseBuildLike` 按 kind 校验并给出精确错误；`--no-viz` 从命令语法移除并在 `docs/CONTRACTS.md:56` 说明其仅为 export flag。真实 CLI 探针确认 `update --no-viz`、`update --code-only`、`build --no-viz` 均在规划层被拒（不再落到上游报 `unknown update option`）；`build --code-only`、`full --code-only` 可用。测试 `test/commands.test.ts:36-58` 覆盖。**原 P3 关闭。**

**V-10（P3）→ fixed.** `src/config.ts:66-67` 改为 "22 tools: 13 MCP-backed + 5 plugin-owned + 4 CLI-backed" / "12 tools: 6 MCP-backed + 5 plugin-owned + graphify_build"；`src/version.ts:8` 改为 `dsh-graphify-workbench`；`src/commands.ts:105-145,209-213,480-486` 的 JSDoc/描述/hint 更新为 build/update=local AST、full=semantic、`--code-only` 语义；`src/cli-ops.ts:26-58` 的 `recordBuildFreshness` 注释补 `--code-only` 语义。未发现新的过期注释。

**V-11（P3）→ accepted-with-note.** 代码未改（`src/auto-index.ts:412-438` 的 `dispose` 仍不取消在途 `runGraphifyBuild`）；但 `README.md:131` / `README.zh.md:118` 安全节已明确写入："`autoIndex.mode: "watch"` updates in-flight runs are not cancelled on plugin dispose (they finish under the per-project queue and only write `graphify-out/`)." 行为已披露、影响限于 `graphify-out/`，可接受。

**V-12（P3）→ still-open（P3，低风险，未改，非阻塞）.** `src/guard.ts:747-760` 未改：下游 `next()` 抛错仍被捕获并返回 `{kind:'allow'}`。属有意 fail-open（代码注释与 CONTRACTS 的 fail-open 描述一致）；风险仅在"其他策略监听器抛错时其本意可能是阻止工具执行"。不影响发布；后续可考虑记录后 rethrow。

**V-13（P3）→ still-open（P3，低风险，未改，非阻塞）.** `src/tools.ts:648-661`（report/wiki 以 `realpath(graphDir)` 做边界）与 `src/status.ts:52-80`（`graphify_status` 直接读 `graph.json`）未改；Web 路由侧校验仍更严格。需异常/恶意项目布局（`graphify-out` 为指向外部的符号链接）才能触发，低风险。

**V-14（P3 风险）→ accepted-with-note.** 代码未改；`README.md:128` / `README.zh.md:113` 已显式披露：`add-url` 会对你给出的 URL 发起出站 HTTP(S) 请求（包括传入的 localhost/内网地址）；`provider-add` + `graphify_build full --backend <name>` 可把内容发到该 provider 的 `base_url` 并使用其环境变量中的 key，要求显式、谨慎调用。`provider-add` 仍只传 `--env-key <变量名>`、不存 key 字面量。披露充分，可接受。

**V-15（P3）→ fixed.** 新增 `test/build-freshness.test.ts`（160 行，5 条确定性测试，fake CLI 写最小 `graph.json` + 真实临时 git 仓库，CI 常跑）：① code 无基线 → 写可信 v3 基线并 fresh；② 仅代码变更的 code 构建 → 基线推进（indexedAt 变化、inventory 为空、fresh）；③ 非代码变更时的 code 构建 → 不推进（indexedAt 不变、inventory 含 README.md、stale）；④ full extract → 即使有非代码变更也推进并 fresh；⑤ full `--code-only` → 删除既有基线且不写新基线（`strategy !== 'metadata'`）。对应 `src/cli-ops.ts:38-66,2365-2367`（`flags.includes('--code-only')` → 删 metadata 并返回；`recordBuildFreshness(projectRoot, mode, flags.tokens)`）。另新增：`test/freshness.test.ts:1502-1610`（子目录项目根 2 例）、`test/web-routes.test.ts:529-567`（stale → `autoUpdate.kind='requires-full-refresh'`、`unsupportedCount=1`、`unsupportedSample=['README.md']`）、`test/commands.test.ts:134-161`（build argv）、`test/client.test.ts:329-336,433-440`（新字典键、`.gwb-warn/.gwb-off/.gwb-ok` CSS 与 `focus-visible`）。CI 测试数由 354 增至 364，全部在干净环境/CI 实跑通过。仓库自身图状态（stale）现由页面内联解释（不再只靠 tooltip）；`autoUpdate` 数据由 `src/web-routes.ts:571-626,691-696` 的 `freshnessWithEligibility`（结构化 `kind/eligible/changedCount/unsupportedCount/unsupportedSample/reason`）提供。**原 P3 关闭。**

**V-16（P3 UX）→ still-open（P3 外观，未改，非阻塞）.** 新截图 `assets/screenshots/workbench-populated.jpg` 中手动输入子目录路径时工作区下拉仍显示占位"选择工作区…"；`graphify-empty-state.jpg`（与旧 `verify/screenshots/01` 哈希相同）下拉长文本仍被截断。属观感打磨，不影响功能/发布。

**V-17（新发现，P3 文档，非阻塞）→ still-open.** 测试计数已过期：`README.md:139`（"…`pnpm test` (354 tests, 0 failed; 5 real-CLI tests …)"）、`README.zh.md:122`（"354 个测试"）、`docs/CONTRACTS.md:104`（"CI mode: 354 tests, 5 env-gated real-CLI tests skipped"）。`f358730` 的实测与 GitHub Actions 均为 **364 tests（359 pass + 5 skipped + 0 fail）**。建议把三处 `354` 改为 `364`（`README` 的 "5 real-CLI tests skipped" 保持正确）。不阻塞发布。

**V-18（新发现，P3 文档，非阻塞）→ still-open.** `docs/CONTRACTS.md:109` 写 "Acceptance evidence lives under `verify/` (`VERIFICATION.md`, `VERIFIER-REPORT.md`, `UI-REVIEW.md`, `screenshots/`)"，但仓库 `verify/` 下不存在 `VERIFICATION.md`（实际为 `UI-REVIEW.md`、`VERIFIER-REPORT.md`、`screenshots/`）。建议补该文件或删去引用。不阻塞发布。

**V-19（新观察，P3，非缺陷；accepted-with-note）.** `client.js` 新增的 `FreshnessNote` 对 `freshness.state === 'stale'` 分三种展示：`autoUpdate.kind === 'eligible'` → "可增量刷新的代码变更，请运行增量更新"；`requires-full-refresh` → "n 个非代码文件…请运行全面抽取"；其余（含 `kind === 'unknown'`）回退通用 `freshnessStaleHint`（"运行增量更新或全面抽取以刷新图谱"）。对 `kind === 'unknown'` 的常见来源（无 metadata / 旧 v2 / 不完整基线），页面"增量更新"走 `recordBuildFreshness`，在 prior 不可信时会写入新 v3 基线并转 fresh，故该提示在页面路径上通常成立；仅当 `getChangedSourceInventory` 因 git 失败等不完整时 Update 不会推进（提示略宽）。属边缘措辞问题，不影响发布；另 `freshnessNeedFullUnknown` 目前仅在 `requires-full-refresh` 且 `unsupportedCount<=0` 时使用（后端构造下恒 >0，实际为兜底键）。

**补充观察（非缺陷）**：
- V-02 修复后，父仓库任意新提交（即使只改项目根之外的文件）仍会让子目录项目因 repo 级 HEAD 变化判 `stale`（保守假 stale，不会假 fresh）；可接受。
- `/graphify build --code-only` 与 `graphify_build {mode:"full", flags:["--code-only"]}` 成功后不写 metadata（删除旧的），freshness 退回 git/文件系统启发式——干净树会显示 fresh 但 `strategy` 非 `metadata`；与 README/CONTRACTS 的"不建立全量基线"一致。
- 新截图 `assets/screenshots/workbench-populated.jpg` 的"22 个非代码文件"与 `workbench-build-complete.jpg` 的"24 个非代码文件"是各自拍摄时刻的快照；当前 `f358730` 仓库实测为 53 个变更 / 27 个非代码（`stale`、`requires-full-refresh`），动态数字，不矛盾。

### 6.4 新截图核验（逐张查看）

| 图片 | 结果 |
|---|---|
| `assets/screenshots/workbench-populated.jpg`（135,514 B，新，SHA-256 前 16 位 `504414C2DFE84213`） | 有图工作台（本项目仓库，1,615 节点 / 3,465 边 / 98 社区 / 1.3 MB / 99%：已提取 3,432、推断 34、存疑 0）。**新鲜度徽章为琥珀色"已过期"**，下方出现琥珀描边内联说明："已过期：22 个非代码文件在索引后发生变更，代码增量更新无法刷新它们；请运行"全面抽取"重建基线（需要 LLM 后端与 API Key）。"；置信度 chips 三点可区分：已提取=绿、推断=琥珀、存疑=灰。无溢出/遮挡/错位。 |
| `assets/screenshots/workbench-build-running.jpg`（132,664 B，新，`D43DCF1B86A5AAA6`） | 构建中：按钮置灰、"正在执行…"、打开交互图/生成 Wiki 禁用；仍显示琥珀"已过期"与内联说明（22 个非代码文件）、三色 chips；构建日志"正在执行…"。 |
| `assets/screenshots/workbench-build-complete.jpg`（145,630 B，新，`24E46C68B3D49990`） | 构建完成：1,684 节点 / 3,570 边 / 95 社区 / 1.3 MB / 99%（3,535 提取 + 36 推断）；内联说明更新为"24 个非代码文件在索引后发生变更…"；日志"完成"，内容 `Updating code graph … (no LLM needed)… [graphify watch] 5 file(s) not classified … skipped: .gitignore, LICENSE, LICENSE-APACHE-2.0, …`，证明页面"构建索引"走 AST 更新路径，且"构建完成但仍过期"的原因已被解释。 |
| `assets/screenshots/graphify-empty-state.jpg`（89,126 B，`1EF234B9492C26F4`） | 与旧 `verify/screenshots/01-graphify-empty-state.jpg` **哈希相同**（空态未受 CSS 修复影响，复用原图）；画面同原报告 §3：空态文案"索引只做本地 AST 解析，不消耗 API Key，也不会修改源码"与 `graphify update` 实际行为一致。 |
| `verify/screenshots/05-restored-original-session.jpg`（176,863 B，新，`953B6C290B108A5B`） | 原始会话已恢复：侧栏含 Graphify 入口，主区域回到原始对话（与原 `00` 同一会话，时间推进到 43 分钟），证明截图/验证后宿主状态已还原。 |

`verify/screenshots/02–04` 保留的是修复前历史实拍（旧 CSS 缺陷可见），README、`screenshots.json` 与 `docs/UI.md` 均已指向 `assets/screenshots/*`（入包）；旧图仅作历史证据，不构成误导。

### 6.5 复验结论与仍开项

- **结论：可以发布 v0.1.0。** 原 1 个 P1、4 个 P2 全部关闭（V-01/V-02/V-04/V-05=**fixed**；V-03=**accepted-with-note** 且已充分披露）；原 P3 中 V-06/V-07/V-09/V-10/V-15=**fixed**，V-08/V-11/V-14/V-19=**accepted-with-note**，V-12/V-13/V-16=**still-open（低风险/外观，非阻塞）**；新发现 V-17、V-18 均为 **P3 文档小疵（非阻塞）**。
- **仍 must-fix 的问题：无。** 建议（不阻塞 tag）在发布前顺手修：① 三处测试计数 `354 → 364`（V-17）；② `docs/CONTRACTS.md:109` 的 `verify/VERIFICATION.md` 悬空引用（V-18）；可选补充"已注册根的子目录允许"单测（V-03 备注）与 `FreshnessNote` 的 `unknown` 分支文案（V-19）。其中 ① 即 UI 评审复验中的 **P2-9**（两报告独立收敛到同一处）；UI 评审另提"README Quickstart 用 `[mcp]==0.9.133`、Requirements 用 `[mcp,svg,pdf,office]==0.9.133` 两处安装命令写法不一致"——经核对两者都是合法安装命令（Quickstart 为最小安装；`svg/pdf/office` 确为上游 extras，见 `_repos/graphify/pyproject.toml:62-99`），属可选文案统一，不是事实错误。
- **回归检查**：修复批次未引入新回归——364/364 全绿（真实 CLI）、CI 模式 359 pass + 5 skipped、`build` 后工作树 clean、standards 同前、pack 内容符合预期、README 图片与本地链接在包内均可解析、GitHub 识别 MIT。

### 6.6 未验证 / 残留未知（复验）

1. 真实 DSH 宿主内的交互未由我复跑（只读约束 + Lead 计划中；沿用 Lead 真机记录与 §6.4 新截图）。V-01 行为通过导出的真实 `registerGraphifyCommand` handler + 真实 `graphify 0.9.133` CLI 在临时 git 项目验证，与宿主调用路径等价；UI 的新 `FreshnessNote` 通过截图（真实宿主）+ `web-routes` 测试 + 静态代码核对，未做独立 headless 浏览器交互。
2. LLM 语义链路（`full` 成功路径真实 key、skill 无 key 子代理流水线、cluster/label 命名）仍未实测（本机无 key）；只验证到接口/参数/错误提示与无 key 行为。
3. 未实跑的高级动作/导出（callflow-html/obsidian/svg/graphml/neo4j/falkordb 真实导出、tree/reflect/save-result/merge-graphs/global/hook/clone/add-url/prs/benchmark/diagnose/provider-*）；沿用上轮结论（argv 与上游 0.9.133 对齐 + fake CLI 单测）。
4. `autoProvision: true`、`autoIndex watch`、`guard.strict`、`freshness.mode: auto` 的真机端到端仍未实测（默认关闭/soft；逻辑层测试覆盖）。
5. `graph.html` 在 CSP `sandbox` 下的真实浏览器渲染、深色主题、英文界面、≤900/640px 响应式、macOS 本机、Linux 手动运行、Node 22.18 仍未验证（README「Verified on」已如实列为 Not yet verified；Linux 由 GitHub Actions 覆盖）。
6. Release tag / tarball 附件、awesome-dsh-plugin 市场 PR、切 GitHub 源安装：按 Lead 计划在复验通过后执行，属待办而非缺陷；本次未发现阻塞它们的仓库内容问题（`screenshots.json` 是否需入包取决于市场读取约定，见 V-08）。
7. 我未逐条复验 `verify/UI-REVIEW.md` 中全部 P3（13 项）与部分 P2（市场文案长度等）的处置，仅复核了 Lead 点名的 UI P1-2、UI P2-1/P2-2 及与本报告重叠的项（许可、README/docs、截图、CSS、FreshnessNote）；其余以 Lead/UI 评审为准。

### 6.7 复验变更声明

- 本次复验**仅修改 `verify/VERIFIER-REPORT.md`**（在结论后插入「复验处置状态」总览表 + 文末追加本节 Addendum；原报告结论、发现表、详情与通过项保持原文不变；`git diff --numstat` = `145 0 verify/VERIFIER-REPORT.md`，原文零删除）。
- 复验期间另一协作者（UI 评审）也向 `verify/UI-REVIEW.md` 追加了复核记录（`+98` 行，mtime 19:52，**非本次改动，我未触碰**）；因此复验结束时 `git status --short` 为 `M verify/UI-REVIEW.md` + `M verify/VERIFIER-REPORT.md`（两份未提交的报告追加），其余文件无变化。UI 复核 addendum 的 P2-9（README/docs 测试数写错）与本报告 V-17 指向同一处；其"CONTRACTS 引用不存在的 VERIFICATION.md"与 V-18 一致。
- 未 commit、未 push、未打 tag、未改 profile/已安装副本/`~/.graphify`；未安装全局包；`pnpm install --frozen-lockfile`、`npm pack --dry-run`、探针脚本与干净克隆全部位于 `%TEMP%`（`gwb-reverify-fec9f385`、`gwb-v01-*`、`gwb-v02*`、`gwb-*.mjs`、`gwb-ci-f358.log`、`gwb-pack-f358.json` 等）；仓库内 `graphify-out/` 未被读写。
