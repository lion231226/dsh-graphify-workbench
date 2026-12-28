# Design — dsh-graphify-workbench

## Position

A DSH-native **workbench** for the external Graphify engine (Python, pinned `graphifyy==0.9.133`).
The Python engine stays upstream; this package is the DSH surface and workflow layer fused from three community plugins (MIT) plus Graphify's own skill/hook semantics (Apache-2.0).

## Layers

```
DSH Web page (client.js, self-contained React, sidebar.panellist + main slots)
        │  fetch /graphify-workbench/api/*
Host routes (src/web-routes.ts)  ── allowlisted registered workspaces, read caps
        │
        ├─ CLI ops (src/cli-ops.ts) ── spawn graphify (update / extract / export / lookup / advanced)
        │        └─ shared per-project promise queue
        ├─ MCP bridge (src/client.ts, src/tools.ts) ── graphify-mcp (query/explain/path/affected/... 13 tools + resources)
        ├─ Native CLI tools (src/cli-tools.ts) ── graphify_build / graphify_export / graphify_lookup / graphify_advanced
        ├─ Commands (src/commands.ts) ── /graphify <subcommand>
        ├─ Prompt + Guard (src/prompt.ts, src/guard.ts) ── graph-gated guidance; tools/pre-execute soft/strict
        ├─ Auto index (src/auto-index.ts) ── optional fs.watch + debounce/throttle → runGraphifyBuild update
        └─ Skill provider (src/skill-provider.ts + skills/graphify) ── full semantic build runbook via DSH subagents
```

## Data and truth

- Graph artifacts live only in each project's `graphify-out/` (graph.json, GRAPH_REPORT.md, graph.html, wiki/, …).
- The plugin keeps no authoritative state besides per-session guard counters (in memory) and optional auto-index timers.
- Every tool receives the calling agent's session cwd; `ProjectResolver` resolves project + graph metadata per session, so concurrent sessions on different workspaces never leak.
- Reads via web routes accept only registered workspace roots (plus `config.cwd` / `process.cwd` fallback) and fixed `graphify-out` paths.

## Build paths

| Mode | Command | Needs LLM key |
|---|---|---|
| `code` | `graphify update <root>` (manifest absent → full AST rebuild) | no |
| `update` | `graphify update <root>` (incremental) | no |
| `full` | `graphify extract <root>` (detect → AST → semantic → merge → build → cluster → outputs) | yes (backend env) |
| skill-driven | `graphify` skill: DSH `subagent` per semantic chunk + upstream build/cluster/report steps | no (agent model does extraction) |

The skill path exists because `graphify extract` headless requires a configured backend key; without one the agent can still do the full upstream workflow with DSH subagents.

## Guard policy (ported semantics from Graphify hook-guard)

- Trigger only for source read/search tools (`read`, `grep`, `glob`, and conservative shell read/search patterns) inside the session project, when the project graph exists and is fresh.
- `soft`: never blocks; bounded reminder per session (`guard.nudgeCap`).
- `strict`: first intercepted read/search per session returns a deny decision with graph-tool guidance; later calls pass.
- Always fail open; always delegate `next()`; never block writes.

## Packaging / release

- `pnpm run build` → `lib/` (committed so `github:` source installs work without a build step).
- `pnpm pack` → tarball attached to the GitHub Release; catalog entry points at the release tarball.
- Market listing: one YAML entry in `awesome-dsh-plugin/awesome-dsh-plugin` (`data/plugins/lion231226__dsh-graphify-workbench.yml`).
