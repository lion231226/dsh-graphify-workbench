# dsh-graphify-workbench

A DeepSeek Harness (DSH) plugin that brings the **Graphify** code knowledge graph into DSH as a native workbench: build, query, visualize, export, keep current, and let the agent consult the graph before grepping source.

> Fusion of the community DSH-Graphify work (QuantumKuba, clrockrock, Jov3c — MIT) with Graphify upstream (Apache-2.0, pre-relicensing portions MIT). See [NOTICE](./NOTICE).

## What you get

- **Native tools** (model-facing, session-scoped project resolution):
  - Graphify MCP tools in `full` mode: `graphify_query_graph`, `graphify_affected`, `graphify_get_node`, `graphify_get_section`, `graphify_get_neighbors`, `graphify_get_community`, `graphify_god_nodes`, `graphify_graph_stats`, `graphify_shortest_path`, `graphify_import_cycles`, `graphify_list_prs`, `graphify_get_pr_impact`, `graphify_triage_prs`; `compact` mode keeps six focused MCP tools (`query_graph`, `affected`, `get_node`, `get_section`, `get_neighbors`, `shortest_path`), the always-on `graphify_status`/`graphify_capabilities`/`graphify_call`/resources and `graphify_build`.
  - `graphify_status` — runtime, graph stats, artifacts, freshness, connection diagnostics.
  - `graphify_build` — `code` / `update` (local AST, no LLM) or `full` (headless `graphify extract`: AST + semantic extraction, requires an LLM backend key).
  - `graphify_export` — `html`, `svg`, `graphml`, `obsidian`, `wiki`, `callflow-html`, `neo4j`, `falkordb`.
  - `graphify_lookup` — cheap `file:line` lookups: `def`, `callers`, `callees`, `chain`, `importers`, `tests`, `outline`.
  - `graphify_advanced` — bounded actions for the rest of the CLI surface: cluster, label, tree, reflect, save-result, merge-graphs, global graph, git hooks, add URL, clone repo, PR dashboard, benchmark, check-update, diagnose, provider list.
  - `graphify_call` / `graphify_capabilities` / resources (`graphify_project_resource`, `graphify_resource`).
- **`/graphify` command** — `status`, `build [code|update|full]`, `update`, `export`, `query`, `path`, `explain`, `affected`, `lookup`, `adv`, … run by the Host without a model round-trip. `build` / `build code` are local AST (the same `graphify update` path as the page button); `full` / `build full` run semantic extraction; `build --code-only` runs an extract-based code-only scan that deliberately records no full-corpus freshness baseline.
- **Web workbench** — a sidebar **Graphify** page with stats, confidence breakdown, god nodes, communities, `GRAPH_REPORT.md` preview, the original interactive `graph.html`, build/update/full/export buttons and logs. Self-contained React; follows DSH theme tokens. It explains a stale graph inline (for example, when non-code files changed since indexing, code updates cannot refresh them and a Full extract is required).
- **Whole-workspace builds (no manual subfolder picking)** — before a page build, the workbench runs a lightweight metadata-only inventory of the whole workspace. Engineering rules skip models/bulk assets, backups, duplicate git worktrees, hidden config directories and dependency caches; ambiguous folders are reviewed by AI. The skip decisions are written to a **managed block** in the workspace root `.graphifyignore` (user content is preserved byte-for-byte) and enforced by Graphify's own `update` / `extract`, so one workspace stays one build target and `_tools`, `_backups`, `_wt-*`-style directories neither slow down nor pollute the graph.
- **Background build jobs** — page builds run as server-side jobs and stream output to `<project>/graphify-out/.dsh-graphify-build.log`. Leaving the page/session and returning re-attaches to the running job and its live log; a **Cancel build** button stops it explicitly. Long workspace builds are no longer killed by the old 3-minute / 15-minute request timeouts. The latest job snapshot is persisted to `graphify-out/.dsh-graphify-job.json`; after a DSH restart the last log remains viewable and a job caught mid-run is reported as interrupted.
- **Always-on guidance** — a prompt section rendered only when a graph exists for the session project, plus a pre-tool guard:
  - `soft` (default): never blocks; injects a bounded reminder to consult the graph before raw source reads/searches.
  - `strict`: denies the first raw source read/search per session and redirects to graph tools, then allows.
- **Automatic per-workspace indexing (default `auto`)** — every registered workspace is watched. A newly created workspace, or a session opened in a graph-less workspace, gets its code graph built automatically in the background (auto scope + `graphify update`, no LLM key); edits trigger debounced incremental updates through the shared build-job manager (one active job per project, global concurrency 1). Stale graphs found at attach are refreshed when incrementally eligible; non-code changes that require a full extract are left for a manual Full extraction and reported. **Automatic runs never call the LLM**: the shared job manager marks them automatic, disables the AI scope reviewer and reuses the cached scope plan even when the inventory drifted (a manual build or “re-analyze scope” refreshes it with AI as configured). Existing workspaces are baselined in `~/.dsh/graphify-workbench/auto-index-state.json`, so enabling the default does not rebuild them all at once. `autoIndex.mode: "watch"` keeps the old existing-graphs-only behavior; `"off"` disables. Details: [docs/AUTO-INDEX.md](./docs/AUTO-INDEX.md).
- **DSH-adapted `graphify` skill** — on demand; covers the full build workflow including semantic extraction of docs/PDF/images via DSH subagents when no API key is configured.
- **Runtime provisioning** — discovers `graphify` on PATH, in `~/.local/bin` (Windows `.exe`), an explicit `cliCommand`, or runs it through `uv run --with graphifyy==<version>`. With `autoProvision: true` it runs `uv tool install "graphifyy[mcp]==<graphifyVersion>"` once when missing.

## Requirements

- DSH **0.4.0-rc.1** or the 0.4 line (`engines.dsh: ^0.4.0-rc.1`), Node.js ≥ 22.18 (CI runs Node 24).
- Graphify engine **0.9.133** (pinned default):
  ```sh
  uv tool install "graphifyy[mcp]==0.9.133"
  ```
  Optional extras (add to the same install as needed): `svg` (SVG export via matplotlib), `pdf`, `office`, `video`, `leiden`, `watch` — for example `uv tool install "graphifyy[mcp,svg,pdf,office]==0.9.133"` is what this project's own acceptance testing used. Code graphs need no API key; `graphify_build full` needs an LLM backend key (for example `DEEPSEEK_API_KEY`; `graphify extract --backend` also accepts Gemini/Kimi/Claude/OpenAI/Ollama).
- Python 3.11.5–3.14 + uv (only needed to install/run the Graphify engine).

## Quickstart

1. Install the Graphify engine: `uv tool install "graphifyy[mcp]==0.9.133"`. For SVG export add the `svg` extra and `scipy`: `uv tool install "graphifyy[mcp,svg,pdf,office]==0.9.133" --with scipy --force` (graphs over 5,000 nodes skip SVG).
2. Install this plugin from the release tarball (or `github:lion231226/dsh-graphify-workbench`):
   `dsh plugin --profile <profile> add -w "https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.3.0/dsh-graphify-workbench-0.3.0.tgz"`.
3. In a session run `/graphify build code`, or open **Graphify** in the DSH sidebar and click **Build now** (`开始构建` in Chinese). A graph is written to `graphify-out/` of the project.

## Install

**DSH Desktop / `dsh web` plugin manager**

1. Plugins → Add plugin → install the GitHub release tarball URL or the repository:
   - `https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.3.0/dsh-graphify-workbench-0.3.0.tgz`
   - or `github:lion231226/dsh-graphify-workbench`
2. Install the Graphify engine (above) if you do not set `autoProvision: true`.
3. Restart/reload DSH; ask the agent for `graphify_status`, or open **Graphify** in the sidebar.

**CLI**

```sh
dsh plugin --profile <profile> add -w "https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.3.0/dsh-graphify-workbench-0.3.0.tgz"
```

First run: ask the agent to “build the graph for this project”, run `/graphify build code`, or open **Graphify** in the sidebar and click **Build now** (`开始构建`).

## Configuration

All fields are optional; edit the row config in your profile patch (or the plugin configuration UI).

| Key | Default | Meaning |
|---|---|---|
| `toolMode` | `full` | `full`: all Graphify tools (22 total); `compact`: six focused MCP tools + always-on status/capabilities/call/resources + `graphify_build` (12 total) |
| `toolPrefix` | `graphify_` | Prefix for the MCP-backed and CLI-backed tool names (`graphify_query_graph`, `graphify_build`, …). `graphify_status`/`graphify_capabilities`/`graphify_call`/`graphify_resource`/`graphify_project_resource` are fixed plugin-owned names |
| `enablePromptSection` | `true` | Register the (graph-gated) guidance section |
| `autoDetect` | `true` | Detect a graph under the session project (walking up to ancestors) |
| `guard.mode` | `soft` | `off` / `soft` / `strict` pre-tool guard |
| `guard.nudgeCap` | `3` | Max soft reminders per session |
| `freshness.mode` | `warn` | `off` / `warn` / `auto` — check (and in `auto`, incrementally update) before queries |
| `freshness.updateTimeoutMs` | `120000` | Timeout for coalesced auto updates |
| `autoIndex.mode` | `auto` | `off` / `watch` / `auto`. `auto`: watch every registered workspace; auto-build missing graphs for newly created workspaces and workspaces opened by a new session; auto-update edits; refresh stale graphs at attach when incrementally eligible. Existing live sessions at plugin mount do not trigger builds for old graph-less workspaces. `watch`: existing graphs only. Related: `autoBuild` true, `autoBuildDelayMs` 1500, `maxConcurrentRuns` 1, `maxAutoBuildFiles` 30000, `discoverIntervalMs` 5000, `debounceMs` 5000, `minIntervalMs` 15000 |
| `scope.enabled` | `true` | Inventory the workspace before builds, skip directories that need no graph, and maintain the managed `.graphifyignore` block |
| `scope.ai` | `true` | Let AI review ambiguous directories; prefers the DSH host's configured model, falling back to the API-key endpoint below |
| `scope.aiModel` / `scope.aiBaseUrl` / `scope.aiApiKeyEnv` / `scope.aiTimeoutMs` | `deepseek-chat` / — / `DEEPSEEK_API_KEY` / `20000` | Fallback OpenAI-compatible endpoint for AI review (used only when no host model is available; `aiBaseUrl` defaults to `DEEPSEEK_BASE_URL` or `https://api.deepseek.com`) |
| `web.enabled` | `true` | Register the workbench page API/routes |
| `autoProvision` | `false` | On missing runtime + uv, install pinned `graphifyy[mcp]` once |
| `graphifyVersion` | `0.9.133` | Pinned version for uv fallback/provisioning |
| `command`, `args` | `auto` | Explicit MCP server executable override |
| `cliCommand`, `cliArgs` | — | Explicit Graphify CLI override |
| `graphPath` | auto | Explicit `graph.json` path |
| `cwd` | — | Fallback project directory when a session has no cwd |
| `allowExternalProjects` | `false` | Allow model tools to target projects outside the session workspace |
| `reconnect.enabled` / `initialDelayMs` / `maxDelayMs` / `maxAttempts` | `true` / `500` / `30000` / `10` | MCP client reconnect policy |
| `timeoutMs` | `60000` | Per-tool timeout |

Environment overrides for tests and non-standard layouts: `DSH_GRAPHIFY_HOME` (user home used to find `~/.local/bin` and the Graphify home) and `DSH_GRAPHIFY_UV_BIN` (explicit uv tool bin directory).

Example patch row:

```yaml
- id: dsh-graphify-workbench
  name: dsh-graphify-workbench
  config:
    toolMode: full
    guard:
      mode: soft
      nudgeCap: 3
    freshness:
      mode: auto
    autoIndex:
      mode: auto
    autoProvision: true
```

## Using it

- **Ask architecture questions**: “Which modules are the hubs?”, “How does A reach B?”, “What breaks if I change X?”.
- **Build**: `/graphify build code` (or `/graphify update`, or the **Build now** / **Build index** button) is local AST only. `/graphify full` runs headless semantic extraction (needs a backend key). Without a key, load the `graphify` skill and let the agent drive extraction through DSH subagents.
- **Export**: `graphify_export` supports all eight formats — `html`, `svg`, `graphml`, `obsidian`, `wiki`, `callflow-html`, `neo4j`, `falkordb`; `/graphify export <format>` uses the same implementation. The page dropdown offers `wiki`, `html`, `svg`, `graphml`, `obsidian`. (`neo4j`/`falkordb` write `cypher.txt`; remote pushes are intentionally blocked.)
- **Page**: sidebar Graphify → pick/enter a registered workspace path → inspect or build.
- **Recommended for large workspaces**: select the whole workspace root (or any subdirectory you prefer) and click **Build now**. The page first shows the automatic scan scope — which folders are skipped and why, plus the AI review verdict — then builds in the background; leave and return to resume the view. After the first code build, **Update** only re-extracts changed files. **Full extract** additionally sends in-scope docs/images to the semantic LLM backend and can still be slow or costly; check the doc/image counts on the scope card first.
- **What the AI reviewer sees**: directory metadata only — names, file counts/sizes, code/doc/image ratios, project markers and a few sample filenames. No file contents and no absolute paths are sent. When `scope.ai` is off, no host model is available and no API key exists, or the call fails, it falls back to engineering rules with the reason shown in the log/scope card.
- **Scope safety valve**: set `scope.enabled: false` to disable automatic scoping (legacy whole-directory behavior); click **Re-analyze scope** to re-inventory and rewrite the managed block. Only the block between `# >>> dsh-graphify-workbench auto scope (managed) >>>` and `# <<< dsh-graphify-workbench auto scope <<<` is modified; all other `.graphifyignore` rules stay untouched.

## Screenshots

Real captures from DSH Desktop 0.4.0-rc.1 — the workbench page renders inside the DSH sidebar slot:

![Graphify workbench with a populated graph](assets/screenshots/workbench-populated.jpg)

| Empty project | Build completes |
| --- | --- |
| ![Empty state](assets/screenshots/graphify-empty-state.jpg) | ![Build complete](assets/screenshots/workbench-build-complete.jpg) |

## Security and limits

- The plugin never edits your source files. Build, update and export artifacts are written under `<project>/graphify-out/`; automatic scoping only maintains the managed block in the workspace-root `.graphifyignore` (remove the block or set `scope.enabled: false` to opt out; the file is not tracked by git unless you commit it yourself). A few explicit `graphify_advanced` actions write elsewhere by design: `add-url` fetches the URL and writes into the project's `raw/` directory (or a project-contained `dir`); `tree --output`, `reflect --out`, `merge-graphs --out`, `save-result --memory-dir`, `export obsidian --dir` and `export callflow-html --output` write only to the project-contained path you pass; `hook-install`/`hook-uninstall` modify the project's `.git/hooks`; `global-*` and `provider-*` write Graphify's own global config/cache under `~/.graphify`; `clone-repo` writes to a project-contained `out`, or to `~/.graphify/repos` when `out` is omitted. `autoProvision: true` additionally runs `uv tool install` into uv's tool directory. `provider-add` stores the provider `base_url`, model and the **name** of an environment variable; it never stores API keys.
- AI scope review sends only directory metadata (names, counts, sizes, markers, sample filenames) to the DSH host model (or the fallback OpenAI-compatible endpoint) — never file contents or absolute paths. `full` semantic extraction still sends selected doc/image content to the configured Graphify LLM backend.
- Background build processes are cancelled when the plugin unloads or the host exits; logs and job snapshots stay under the project's `graphify-out/`, and a job caught mid-run is reported as interrupted after restart.
- Model-invoked tools are restricted to the session workspace unless `allowExternalProjects: true`. Project-contained path arguments of `graphify_export`/`graphify_advanced` are validated (including symlink-aware containment), except the documented `clone-repo` default cache.
- Web routes accept registered workspace roots and directories inside them, plus a configured `cwd`; `process.cwd()` is used only when neither a registered workspace nor `config.cwd` exists. Reads are limited to fixed `graphify-out` artifacts with size caps; build/export write only under the addressed project's `graphify-out/`. Because subdirectories of a registered workspace are addressable, prefer narrow workspace roots for least privilege.
- Semantic extraction (`full`, or docs/PDF/images in skill mode) sends selected document content to the configured LLM backend; code extraction is local. `add-url` performs an outbound HTTP(S) fetch of the URL you give it (including localhost/private addresses if you pass them), and `provider-add` + `graphify_build full --backend <name>` can send content to the provider's configured `base_url` using the key in its named environment variable — invoke those actions deliberately.
- Opening the interactive graph loads `vis-network` from `unpkg.com` (upstream `graph.html`); the route serves it with a sandbox CSP, so it cannot read DSH data, but it does make an outbound request. Offline, the interactive graph may not render; the report, Wiki, SVG and GraphML exports remain local.
- SVG export uses a networkx spring layout and needs `scipy` in the Graphify tool environment (the `svg` extra only declares matplotlib); graphs above 5,000 nodes are skipped up front with a hint to use HTML, Wiki, GraphML or Obsidian.
- The plugin requires an external Python Graphify engine and uv; it does not bundle Python. Graphify CLI output formats change between upstream releases; the default is pinned to `0.9.133`.
- Auto runs are owned by the plugin's shared build-job manager and are aborted on plugin dispose (the job is marked cancelled; the next plugin start retries when the workspace is stale or a session opens). Non-code-only changes (docs/images) cannot be refreshed by `graphify update`: auto mode leaves the graph stale and the page/status reports that a Full extract is required.
- Automatic runs stay LLM-free by design: they reuse the cached scope plan (even when the inventory changed) and run deterministic rules only when no cached plan exists. New top-level directories are therefore not auto-excluded by a fresh AI review until a manual build or “re-analyze scope” refreshes the plan.

## Verified on

| Component | Tested |
| --- | --- |
| DSH Desktop 0.4.0-rc.1, Windows 11 | sidebar slot, workbench page (empty / populated / building / complete), real `/graphify` and `graphify_*` tool calls, bare `/graphify build code`; v0.2.1: whole-workspace auto scope + host-model AI review on a 55k-file / 35 GB workspace, 166.4 s background build with switch-away re-attach, large-graph stats (39,410 nodes / 66 MiB); v0.2.2: in-app interactive graph viewer (2,429 community nodes rendered), visible export status banner (HTML/Wiki), large-graph SVG guard, workbench route survives plugin disable/enable; v0.3.0: automatic mode on the real host — a newly added workspace was auto-built (job `code`, 1.9 s, 9 nodes / 11 edges), a source edit auto-updated it (job `update`, 1.8 s, new symbol present), a stale existing graph was refreshed automatically at plugin mount (job `update`, 9.0 s, LLM-free scope reuse) and after reinstalling from the GitHub Release (job `update`, 16.9 s; installed copy 0.3.0, workbench loads) |
| graphifyy 0.9.133 | code build / incremental update, wiki export, `graph.html` artifact, `graphify_export` and `graphify_lookup` through DSH tools |
| GitHub Actions `ubuntu-latest`, Node 24 | `pnpm install --frozen-lockfile`, typecheck, build, `pnpm test` (411 tests: 405 passed, 6 env-gated real-CLI skipped, 0 failed) |
| Not yet verified | macOS, manual Linux run, dark theme, English UI, ≤900 px layouts, LLM `full` semantic extraction of a whole workspace (code-only builds and host-model scope review were verified on the large workspace; its doc/image extraction pass was not run) |

## Development

```sh
pnpm install
pnpm run typecheck
pnpm run build        # tsc → lib/
pnpm test             # node --test test/*.test.ts (build first if needed)
GRAPHIFY_E2E=1 node --test test/build-e2e.test.ts
GRAPHIFY_E2E=1 node --test "test/*.test.ts"   # full suite incl. real-CLI tests
```

`lib/` is committed so `github:` installs work without a build step. See [docs/CONTRACTS.md](./docs/CONTRACTS.md) for the current module map and [docs/UI.md](./docs/UI.md) for the workbench UI/API (Chinese).

## Research and evaluation

The plugin is built Agent-first: auto-maintained fresh graphs and query-first guidance are meant to save the Agent tokens and tool calls, not just to look good in a UI. Whether they actually do is an empirical question with a protocol, not a marketing claim:

- [docs/EVALUATION.md](./docs/EVALUATION.md) — pre-registration draft for the paired study: conditions (no graph / stale graph / fresh auto graph + soft guard / fresh graph + strict guard), task families (architecture Q&A, dependency/impact; localization/fix secondary), independent ground truth, cache-aware token and USD accounting, build/update amortisation, blind grading, power/analysis plan. **Status: pilot complete as planned (24/24 valid); protocol not yet pre-registered; confirmatory study not started.**
- [docs/PAPER-PLAN.md](./docs/PAPER-PLAN.md) — publication plan: arXiv (cs.SE primary, cs.AI cross-list; endorsement is required and is the critical path), Zenodo artifact, FSE 2027 Tool Demonstrations (due 2027-01-26) and AEE 2027 @ FSE (due 2027-02-11), title/positioning, related work, risk register. **Status: not submitted.**
- [evaluation/pilot/RESULTS.md](./evaluation/pilot/RESULTS.md) — **pilot only; complete as planned (24/24)**: 6 author-written tasks on this repository × 4 conditions × 1 run. The first battery stopped after 15 runs on `ACCOUNT_QUOTA: Insufficient Balance`; the 9 missing cells were resumed with `--resume` after a top-up and the 15 earlier results were left unchanged. The report gives token components, tool/guard behaviour, author-graded fact hits and a constrained interpretation: fresh vs stale graph (C2 < C1 on 5/6 tasks; median −52,133 tokens, sum −30.4%), fresh+soft vs no graph (mixed; median +2,974; 3 tasks each way), strict vs soft (C3 > C2 on 4/6; median +65,055; sum +42.1%; one denial per C3 run; quality at ceiling 118/120). **No general “X% savings” or USD claim is made.** Harness and reproduction steps: [evaluation/README.md](./evaluation/README.md).

No confirmatory evaluation numbers are reported in this repository yet. The pilot above is exploratory and self-graded (single non-blind author rater, own repository, one repeat, no pre-registration, no USD pricing); any confirmatory result will be added with raw traces, task/rubric versions, price-table date, and analysis scripts.

## Credits and license

MIT for this plugin; see [LICENSE](./LICENSE). Upstream notices and license texts are reproduced in [NOTICE](./NOTICE) and [LICENSE-MIT](./LICENSE-MIT). Adapted from:

- QuantumKuba/dsh-graphify-plugin (MIT; upstream license notice: `Copyright (c) 2026 DeepSeek`) — host baseline
- clrockrock/dsh-graphify (MIT) — web page & route shape
- Jov3c/DSH-Graphify (MIT) — auto-index/provisioning ideas
- Graphify (Apache-2.0; pre-relicensing portions MIT) — engine, skill and reference material ([LICENSE-APACHE-2.0](./LICENSE-APACHE-2.0), [LICENSE-MIT](./LICENSE-MIT))
