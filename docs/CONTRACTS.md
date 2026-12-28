# Architecture and module contracts (v0.3.0)

`dsh-graphify-workbench` is a DeepSeek Harness (DSH) plugin for DSH `0.4.0-rc.1` (Cordis 4.3). It exposes the Graphify knowledge-graph engine as native tools, a `/graphify` slash command, a sidebar workbench page, prompt guidance, a read-first guard, an optional auto-index watcher and a runtime `graphify` skill.

## Runtime and build facts

- TypeScript ESM with `.ts` relative imports; `pnpm run build` is `tsc` → `lib/`; `lib/` is committed so `github:` installs need no build step. Tests run with Node 24 directly on `test/*.test.ts` (`node --test "test/*.test.ts"`).
- Official `@deepseek-ai/*` host packages are dev dependencies pinned to `0.4.0-rc.1`; `@deepseek-ai/cordis` is an optional peer (`~4.3.0`). Runtime dependencies are `@deepseek-ai/schemastery` and `@modelcontextprotocol/sdk`.
- The Graphify engine (`graphifyy` **0.9.133** by default) is external: an installed `graphify` / `graphify-mcp` on PATH, in `~/.local/bin`, or in uv's tool bin; fallback `uv run --with graphifyy==0.9.133 graphify`. `DSH_GRAPHIFY_HOME` and `DSH_GRAPHIFY_UV_BIN` override discovery for tests or unusual layouts.

## Module map

| Module | Responsibility |
|---|---|
| `src/index.ts` | Cordis entry: exports `name`, `Config`, `apply`; wires prompt, MCP tools, CLI tools, guard, auto-index, `/graphify`, skill provider and web routes through `ctx.effect`/`ctx.inject`; disposes in reverse order |
| `src/config.ts` | Schemastery `Config`: `command`/`args`, `graphifyVersion`, `cliCommand`/`cliArgs`, `graphPath`, `autoDetect`, `enablePromptSection`, `timeoutMs`, `toolPrefix` (`graphify_`), `toolMode` (`full`/`compact`), `freshness`, `reconnect`, `allowExternalProjects`, `cwd`, `guard`, `autoIndex`, `web`, `autoProvision`, `scope` (`enabled`, `ai`, `aiModel`, `aiBaseUrl`, `aiApiKeyEnv`, `aiTimeoutMs`) |
| `src/server-process.ts` | Runtime discovery, version probe, `uv` fallback, remediation text, optional one-shot `autoProvision` |
| `src/detector.ts`, `src/project-resolver.ts` | Locate `graphify-out/graph.json` (walk up to ancestors, `.graphify_root` marker) and resolve a project per session/tool call |
| `src/client.ts`, `src/lossless-json.ts` | MCP client (stdio) with reconnect policy, tool/resource calls and lossless JSON handling |
| `src/tools.ts` | 13 MCP-backed tools with prefix (6 in compact), plus 5 plugin-owned tools: `graphify_status`, `graphify_capabilities`, `graphify_call`, `graphify_resource`, `graphify_project_resource` |
| `src/prompt.ts` | Graph-gated prompt section `graphify:guidance` (order 250); emits nothing when the session project has no graph |
| `src/commands.ts` | `/graphify` host command: `status`, `build [code|update|full]`, `update`, `full`; delegates the rest via `runGraphifyCliCommand` |
| `src/cli-ops.ts` | Safe CLI operations: `spawn(shell:false)`, per-project queue, abort/timeout process-tree kill, allowlisted build/export/advanced flags, project-contained paths, freshness baseline recording (`recordBuildFreshness`) |
| `src/scope.ts` | Automatic workspace scan scope: metadata-only inventory (prunes dirs Graphify always ignores), deterministic rules (`bulk-assets`, `backup-dir`, `worktree-duplicate`, `hidden-dir`), plan cache (`graphify-out/.dsh-graphify-scope.json`), managed `.graphifyignore` block (`applyScopePlan`, preserves user rules), log summary |
| `src/scope-ai.ts` | Optional AI review of rule-included top-level dirs: one JSON chat-completions call (or DSH host model via `generate`), metadata-only prompt, strict validation, failures degrade to rules; never throws |
| `src/host-llm.ts` | `createHostLlmText(ctx)`: best-effort adapter over DSH `ctx.llm.stream` using `agentDefaultModel.currentSelection()` / live agent header / first provider-model; text-delta + block-end accumulation, timeout/finish-error handling, label for logs |
| `src/build-jobs.ts` | Background build job manager: one active job per project, auto-scope + `.graphifyignore` apply before CLI, streaming output to memory tail and `graphify-out/.dsh-graphify-build.log`, persisted snapshot `.dsh-graphify-job.json`, attach/cancel/dispose, interrupted detection after restart, `scopeAiFromConfig(config, hostLlm?)` |
| `src/cli-tools.ts` | 4 CLI-backed tools: `graphify_build` (`code`/`update` → `graphify update`; `full` → `graphify extract`), `graphify_export` (8 formats), `graphify_lookup` (7 actions), `graphify_advanced` (25 actions); compact keeps only `graphify_build` |
| `src/freshness.ts` | Freshness checks (metadata v3 per-path baseline → git heuristic → filesystem heuristic), git-change inventory, metadata write (`'r+'` fd + fsync + atomic rename; Windows-safe), auto-update eligibility |
| `src/status.ts` | Status aggregation (`error` > `unavailable` > `missing` > `unprobed` > `stale`/`healthy`/`unknown`) and text formatting |
| `src/schema-drift.ts`, `src/version.ts`, `src/types.ts` | Tool-surface drift check, package version reader, shared types |
| `src/guard.ts` | `tools/pre-execute` waterfall listener: soft nudge via `agent.inject` (bounded) or strict first-deny; read/grep/glob/bash/pwsh only, project-contained and graph-fresh only; fail-open |
| `src/auto-index.ts` | Per-workspace automatic indexing (`autoIndex.mode: "auto"` default; `watch` legacy): registry/agent discovery, baseline state file, graph-less bootstrap and edit-triggered updates, per-root debounce/min-interval, global `maxConcurrentRuns` queue, shared `BuildJobManager` runs, attach freshness check |
| `src/skill-provider.ts` | Registers the runtime `graphify` skill from `skills/graphify/SKILL.md` with `resourceBase` pointing at the package `skills/graphify` directory |
| `src/web-routes.ts` | Prefix `/graphify-workbench`: guarded REST API, report/HTML serving, CSP sandbox, size caps; legacy sync build/export; background jobs (`POST /api/build/jobs`, `GET /api/build/jobs/current`, `POST /api/build/jobs/cancel`); automatic scope (`GET /api/scope`, `POST /api/scope/plan`); `registerGraphifyWebRoutes` owns its effect + job manager |
| `client.js` | Self-contained browser UI (`window.__ModuleLoader__.load`; only `require('react')`): sidebar entry `Graphify` and workbench page; zh/en dictionaries; DSH theme tokens only |
| `locale/{zh,en}.json`, `icon.svg`, `assets/icon-180.png`, `screenshots.json` | Plugin display metadata, raster storefront icon, market screenshots |
| `skills/graphify/` | DSH-adapted runbook, references and attribution (Apache-2.0 / MIT notices) |

## Public contracts

### Tools and counts

- `toolMode: "full"` (default): **22** tools = 13 MCP-backed (`graphify_query_graph`, `graphify_affected`, `graphify_get_node`, `graphify_get_section`, `graphify_get_neighbors`, `graphify_get_community`, `graphify_god_nodes`, `graphify_graph_stats`, `graphify_shortest_path`, `graphify_import_cycles`, `graphify_list_prs`, `graphify_get_pr_impact`, `graphify_triage_prs`) + 5 plugin-owned + 4 CLI-backed (`graphify_build`, `graphify_export`, `graphify_lookup`, `graphify_advanced`).
- `toolMode: "compact"`: **12** tools = 6 MCP-backed (`query_graph`, `affected`, `get_node`, `get_section`, `get_neighbors`, `shortest_path`) + 5 plugin-owned + `graphify_build`.
- Tool names use `config.toolPrefix` (default `graphify_`); the 5 plugin-owned tools keep their fixed names.
- Model-invoked tools resolve the project from the session workspace; an explicit `path` outside it is rejected unless `allowExternalProjects: true`.

### `/graphify`

| Input | Behavior |
|---|---|
| `status [path]` | Host renders `collectGraphifyStatus` (no MCP spawn unless the shared client probes) |
| `build [code] [path] [--force\|--no-cluster]` | **Local AST**: `runGraphifyBuild({mode:'code'})` → `graphify update <root>`, then records the freshness baseline under the same rules as `graphify_build` |
| `update [path] [--force\|--no-cluster]` | Incremental AST update with conservative freshness checkpoint (only advances a trustworthy v3 baseline when all changes since it are code) |
| `full` / `build full [path] [--force\|--no-cluster\|--code-only]` | Semantic extraction (`runGraphifyBuild({mode:'full'})` → `graphify extract`); `--code-only` skips semantic sources and records no full-corpus baseline |
| `build --code-only [path]` | Extract-based code-only scan; deletes any prior freshness baseline and does not write a new one |
| anything else | Delegated to `runGraphifyCliCommand` with allowlisted flags/actions (export, query, path, explain, affected, god, lookup, adv, tree, reflect, cluster, label, prs, section, cycles, benchmark, diagnose, hook, …) |

`/graphify update` accepts only `--force` and `--no-cluster` (matching upstream `graphify update`); `--no-viz` is an export flag (`graphify_export html`) and is not accepted by build/update/full.

### Freshness baseline rules

- `recordBuildFreshness` (used by `graphify_build`, page Build/Update/Full and `/graphify build`/`full`): after a successful build with a valid `graph.json`:
  - `full` always advances the baseline;
  - `code`/`update` advances it only if there is no trustworthy prior v3 baseline, or if every change since that baseline is a proven code file; if non-code files changed, the baseline is not advanced (the page then explains that a Full extract is required);
  - best-effort only: metadata failures never fail a completed build.
- `/graphify update` keeps the stricter checkpoint rule and also refuses to upgrade legacy v2 metadata.
- Git diff paths are normalized with `git diff --relative` so freshness works when the project root is a subdirectory of a larger repository (monorepo package).
- Freshness is never inferred from mtime alone when metadata is available; incomplete baselines are never reported fresh.

### Guard

- Registered on `tools/pre-execute` only when `guard.mode !== 'off'`; always `await next()` first and preserves non-allow decisions (deny/ask/cancel).
- Targets `read`, `grep`, `glob`, `bash`, `pwsh`; applies when the target is inside the resolved project, outside `graphify-out`, not a write/exec shell command, and `checkGraphFreshness` is `fresh`.
- `soft` (default): at most `guard.nudgeCap` (3) `agent.inject` notices per session; failures are silent. `strict`: denies the first intercepted read/search per session, then allows; writes are never blocked. State is cleared on `agent/disposed` and plugin dispose.

### Auto-index

- `autoIndex.mode: "auto"` by default; `off` disables; `watch` keeps the legacy existing-graphs-only behavior. In `auto`:
  - roots come from `agent/created`, listed workspaces and live agents; graph-less roots are watched too. Discovery through the live-agent list only observes; it does not eagerly build graph-less baseline workspaces. A new `agent/created` event or a file event does.
  - a known-workspace baseline lives in `~/.dsh/graphify-workbench/auto-index-state.json` (injectable via `runtime.stateFile`). First activation baselines current workspace main directories without eager builds; a main directory registered later is "new" and gets a bootstrap build; a session opened in a graph-less workspace also requests one; empty workspaces are deferred until the first file event.
  - `domain/changed` triggers a debounced (300 ms) registry rescan; `discoverIntervalMs` (5000; 0 disables) is a polling fallback.
  - bootstrap runs use mode `code` (shared job manager applies auto scope + `graphify update`, `timeoutMs: 0`); graph-present runs use `update`. Empty workspaces are deferred until the first file event; graph-less workspaces with more than `maxAutoBuildFiles` (30000; dependency/VCS/cache directories excluded, 0 disables) are skipped once with a warning and left for a manual build. A stale graph at attach schedules `update` only when `autoUpdateEligible !== false`; non-code-only staleness is logged and left for a manual full refresh.
  - events debounce (`debounceMs` 5000) and are rate-limited per root (`minIntervalMs` 15000); one run per root; up to `maxConcurrentRuns` 1 across roots; in-flight events coalesce into one follow-up. Directory-only events and ignored segments (`graphify-out`, `node_modules`, `.git`, `.dsh`, `dist`, `lib`, `build`, `target`, caches, etc.) are ignored. Disposal closes watchers/timers.
  - `BuildJobManager.waitForJob(root, jobId)` resolves with the terminal job view; auto runs share the single-active-job lock and persisted snapshot/log with page builds.

### Web route API (`/graphify-workbench`)

All JSON uses `{ ok: true, value }` / `{ ok: false, error: { code, message } }`; every response sets `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.

| Method & path | Purpose |
|---|---|
| `GET /api/workspaces` | `{ projects: [{id,title,path}], defaultProject }` from `workspaceRegistry` + configured `cwd` (+ `process.cwd()` only when no root exists) |
| `GET /api/status?path=` | Stats, confidence (edges + nodes), god nodes, communities, artifacts, `freshness` (with structured `autoUpdate` eligibility when stale), runtime, config |
| `GET /api/report?path=` | `GRAPH_REPORT.md` (≤ 2 MB) |
| `GET /graphify-workbench/graph.html?path=` | Upstream interactive HTML (≤ 20 MB) with `Content-Security-Policy: sandbox allow-scripts allow-popups allow-downloads allow-forms` and `Referrer-Policy: no-referrer` |
| `POST /api/build { mode?: 'code'\|'update'\|'full', path? }` | Calls `runGraphifyBuild`; CLI non-zero is HTTP 200 with `value.ok: false` |
| `POST /api/export { format?, path? }` | Calls `runGraphifyExport`; allowed formats `wiki`, `html`, `svg`, `graphml`, `obsidian`, `callflow-html`, `neo4j`, `falkordb` (default `wiki`) |

Boundary: paths must be absolute existing directories; after realpath they must equal an allowed root or be inside one. Allowed roots = registered workspace main directories, the configured `cwd`, or `process.cwd()` only when neither exists. Artifact reads are confined to fixed names under the addressed project's `graphify-out/` with realpath containment and size caps. POST bodies are capped at 1 MB; build/export accept only validated mode/format/path (no flag passthrough). Requests are aborted when the response closes.

### Disposal

`src/index.ts` collects disposers for the prompt section, MCP tools, CLI tools, guard and auto-index, releases them in reverse order, invalidates the resolver cache and disposes the MCP client. `commands`, `skills` and `webServer` integrations register inside `ctx.inject` child scopes and own their effects. Missing optional services never throw.

## Development and verification

```sh
pnpm install
pnpm run typecheck
pnpm run build
pnpm test                                   # CI mode: 411 tests, 6 env-gated real-CLI tests skipped
GRAPHIFY_E2E=1 node --test "test/*.test.ts" # full suite with real graphify 0.9.133
npx -y dsh-standards@1.7.0 check . --scope entry --entry-claim static --no-exec --host-version 0.4.0-rc.1
```

Acceptance evidence lives under `verify/` (`VERIFICATION.md`, `VERIFIER-REPORT.md`, `UI-REVIEW.md`, `screenshots/`). Release screenshots shipped in the package live under `assets/screenshots/` and are listed in `screenshots.json`.
