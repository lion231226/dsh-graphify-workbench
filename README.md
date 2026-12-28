# dsh-graphify-workbench

A DeepSeek Harness (DSH) plugin that brings the **Graphify** code knowledge graph into DSH as a native workbench: build, query, visualize, export, keep current, and let the agent consult the graph before grepping source.

> Fusion of the community DSH-Graphify work (QuantumKuba, clrockrock, Jov3c — MIT) with Graphify upstream (Apache-2.0). See [NOTICE](./NOTICE).

## What you get

- **Native tools** (model-facing, session-scoped project resolution):
  - Graphify MCP tools in `full` mode: `graphify_query_graph`, `graphify_affected`, `graphify_get_node`, `graphify_get_section`, `graphify_get_neighbors`, `graphify_get_community`, `graphify_god_nodes`, `graphify_graph_stats`, `graphify_shortest_path`, `graphify_import_cycles`, `graphify_list_prs`, `graphify_get_pr_impact`, `graphify_triage_prs`; `compact` mode keeps six focused MCP tools (`query_graph`, `affected`, `get_node`, `get_section`, `get_neighbors`, `shortest_path`), the always-on `graphify_status`/`graphify_capabilities`/`graphify_call`/resources and `graphify_build`.
  - `graphify_status` — runtime, graph stats, artifacts, freshness, connection diagnostics.
  - `graphify_build` — `code` / `update` (local AST, no LLM) or `full` (headless `graphify extract`: AST + semantic extraction, requires an LLM backend key).
  - `graphify_export` — `html`, `svg`, `graphml`, `obsidian`, `wiki`, `callflow-html`, `neo4j`, `falkordb`.
  - `graphify_lookup` — cheap `file:line` lookups: `def`, `callers`, `callees`, `chain`, `importers`, `tests`, `outline`.
  - `graphify_advanced` — bounded actions for the rest of the CLI surface: cluster, label, tree, reflect, save-result, merge-graphs, global graph, git hooks, add URL, clone repo, PR dashboard, benchmark, check-update, diagnose, provider list.
  - `graphify_call` / `graphify_capabilities` / resources (`graphify_project_resource`, `graphify_resource`).
- **`/graphify` command** — `status`, `build [code|update|full]`, `update`, `export`, `query`, `path`, `explain`, `affected`, `lookup`, `adv`, … run by the Host without a model round-trip.
- **Web workbench** — a sidebar **Graphify** page with stats, confidence breakdown, god nodes, communities, `GRAPH_REPORT.md` preview, the original interactive `graph.html`, build/update/full/export buttons and logs. Self-contained React; follows DSH theme tokens.
- **Always-on guidance** — a prompt section rendered only when a graph exists for the session project, plus a pre-tool guard:
  - `soft` (default): never blocks; injects a bounded reminder to consult the graph before raw source reads/searches.
  - `strict`: denies the first raw source read/search per session and redirects to graph tools, then allows.
- **Optional auto-index** — `autoIndex.mode: "watch"` watches active projects (debounced, minimum interval, shared per-project queue) and runs `graphify update`.
- **DSH-adapted `graphify` skill** — on demand; covers the full build workflow including semantic extraction of docs/PDF/images via DSH subagents when no API key is configured.
- **Runtime provisioning** — discovers `graphify` on PATH, in `~/.local/bin` (Windows `.exe`), an explicit `cliCommand`, or runs it through `uv run --with graphifyy==<version>`. With `autoProvision: true` it runs `uv tool install "graphifyy[mcp]==<graphifyVersion>"` once when missing.

## Requirements

- DSH **0.4.0-rc.1** or the 0.4 line (`engines.dsh: ^0.4.0-rc.1`), Node.js ≥ 22.18.
- Graphify engine **0.9.133** (pinned default):
  ```sh
  uv tool install "graphifyy[mcp]==0.9.133"
  ```
  Optional extras for PDF/Office/video/Leiden (`pdf`, `office`, `video`, `leiden`) can be added to the same install. Code graphs need no API key; `graphify_build full` needs an LLM backend key (for example `DEEPSEEK_API_KEY`; `graphify extract --backend` also accepts Gemini/Kimi/Claude/OpenAI/Ollama).
- Python 3.11.5–3.14 + uv (only needed to install/run the Graphify engine).

## Install

**DSH Desktop / `dsh web` plugin manager**

1. Plugins → Add plugin → install the GitHub release tarball URL or the repository:
   - `https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.1.0/dsh-graphify-workbench-0.1.0.tgz`
   - or `github:lion231226/dsh-graphify-workbench`
2. Install the Graphify engine (above) if you do not set `autoProvision: true`.
3. Restart/reload DSH; ask the agent for `graphify_status`, or open **Graphify** in the sidebar.

**CLI**

```sh
dsh plugin --profile <profile> add -w "https://github.com/lion231226/dsh-graphify-workbench/releases/download/v0.1.0/dsh-graphify-workbench-0.1.0.tgz"
```

First run: ask for “build the graph for this project”, run `/graphify build code`, or click **Build index** on the Graphify page.

## Configuration

All fields are optional; edit the row config in your profile patch (or the plugin configuration UI).

| Key | Default | Meaning |
|---|---|---|
| `toolMode` | `full` | `full`: all Graphify tools (22 total); `compact`: six focused MCP tools + always-on status/capabilities/call/resources + `graphify_build` (12 total) |
| `enablePromptSection` | `true` | Register the (graph-gated) guidance section |
| `guard.mode` | `soft` | `off` / `soft` / `strict` pre-tool guard |
| `guard.nudgeCap` | `3` | Max soft reminders per session |
| `freshness.mode` | `warn` | `off` / `warn` / `auto` — check (and in `auto`, incrementally update) before queries |
| `autoIndex.mode` | `off` | `watch` to rebuild on edits (needs an existing graph); `debounceMs` 20000, `minIntervalMs` 180000 |
| `web.enabled` | `true` | Register the workbench page API/routes |
| `autoProvision` | `false` | On missing runtime + uv, install pinned `graphifyy[mcp]` once |
| `graphifyVersion` | `0.9.133` | Pinned version for uv fallback/provisioning |
| `command`, `args` | `auto` | Explicit MCP server executable override |
| `cliCommand`, `cliArgs` | — | Explicit Graphify CLI override |
| `graphPath` | auto | Explicit `graph.json` path |
| `cwd` | — | Fallback project directory when a session has no cwd |
| `allowExternalProjects` | `false` | Allow model tools to target projects outside the session workspace |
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
      mode: watch
    autoProvision: true
```

## Using it

- **Ask architecture questions**: “Which modules are the hubs?”, “How does A reach B?”, “What breaks if I change X?”.
- **Build**: `/graphify build code` (or the page button) is local AST only; `/graphify update` is incremental; `/graphify full` runs headless semantic extraction (needs a backend key). Without a key, load the `graphify` skill and let the agent drive extraction through DSH subagents.
- **Export**: `/graphify export wiki`, `graphify_export` tool, or `graphify_advanced` for the remaining formats.
- **Page**: sidebar Graphify → pick/enter a registered workspace path → inspect or build.

## Screenshots

Real captures from DSH Desktop 0.4.0-rc.1 — the workbench page renders inside the DSH sidebar slot:

![Graphify workbench with a populated graph](verify/screenshots/02-workbench-populated.jpg)

| Empty project | Build completes |
| --- | --- |
| ![Empty state](verify/screenshots/01-graphify-empty-state.jpg) | ![Build complete](verify/screenshots/04-page-build-complete.jpg) |

## Security and limits

- The plugin never edits your source; Graphify writes under `graphify-out/`.
- Model-invoked tools are restricted to the session workspace unless `allowExternalProjects: true`; web routes only accept registered workspaces (and directories inside them), fixed `graphify-out` paths and size-capped reads.
- Semantic extraction (`full`, or docs/PDF/images in skill mode) sends selected document content to the configured backend; code extraction is local.
- The plugin requires an external Python Graphify engine and uv; it does not bundle Python.
- Graphify CLI output formats change between upstream releases; the default is pinned to `0.9.133`. Tested with DSH `0.4.0-rc.1` on Windows 11.

## Development

```sh
pnpm install
pnpm run typecheck
pnpm run build        # tsc → lib/
pnpm test             # node --test test/*.test.ts (build first if needed)
GRAPHIFY_E2E=1 node --test test/build-e2e.test.ts
```

See [docs/CONTRACTS.md](./docs/CONTRACTS.md) for the module map and [docs/UI.md](./docs/UI.md) for the workbench API.

## Credits and license

MIT for this plugin; see [LICENSE](./LICENSE). Adapted from:

- QuantumKuba/dsh-graphify-plugin (MIT) — host baseline
- clrockrock/dsh-graphify (MIT) — web page & route shape
- Jov3c/DSH-Graphify (MIT) — auto-index/provisioning ideas
- Graphify (Apache-2.0) — engine, skill and reference material ([LICENSE-APACHE-2.0](./LICENSE-APACHE-2.0))

Full attribution in [NOTICE](./NOTICE).
