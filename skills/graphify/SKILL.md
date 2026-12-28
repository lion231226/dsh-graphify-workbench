---
name: graphify
description: "Query the graph before reading raw source. Use for any question about a project's codebase, architecture, dependencies, docs, or content - especially when graphify-out/graph.json exists, where the existing graph should answer the question before any raw grep or read. Covers graphify_status, building and updating with graphify_build (code|update|full), the Graphify graph tools (graphify_query_graph, graphify_get_node, graphify_shortest_path, graphify_affected, graphify_lookup, graphify_god_nodes, graphify_project_resource), /graphify commands, exports, and the full semantic pipeline over docs/PDF/images through DSH subagents when no LLM backend key is configured."
whenToUse: "Use before broad source greps or reads when graphify-out/graph.json exists; when asked to build, refresh, query, explain, trace, or export a Graphify knowledge graph; or when docs/PDFs/images need semantic extraction and no backend API key (for example DEEPSEEK_API_KEY) is configured."
---

# Graphify in DeepSeek Harness (DSH)

Turn any folder (code, docs, papers, images, transcripts) into a persistent knowledge graph under `graphify-out/` with community detection and an honest audit trail (`EXTRACTED` / `INFERRED` / `AMBIGUOUS`). Core outputs:

- `graphify-out/graph.json` - raw graph data (GraphRAG-ready)
- `graphify-out/GRAPH_REPORT.md` - audit report (God Nodes, Surprising Connections, Suggested Questions)
- `graphify-out/graph.html` - interactive graph

Optional exports: `graph.svg`, `graph.graphml`, `obsidian/`, `wiki/`, `cypher.txt`, `callflow.html`, and more (section 6).

Provenance: adapted for DSH from the upstream Graphify skill (Graphify-Labs/graphify, Apache-2.0, engine `graphifyy` 0.9.133). Upstream's host-specific invocation instructions (subagent type flags, dedicated agent tools, slash-command assumptions) do **not** apply here - use the DSH tools in section 2. References in `references/` retain upstream text with attribution; see `references/ATTRIBUTION.md`.

## 0. Rule zero: graph first, source second

- If `graphify-out/graph.json` exists and the question is structural ("where is X", "what calls Y", "how does X reach Y", "what breaks if X changes", "how does this feature span files"), query the graph **before** grepping or reading raw source.
- The graph is the map; source is the territory. After graph tools give you files/locations, read the real source before editing or asserting implementation details. Never edit code based only on graph labels.
- Use `graphify_status` when you do not know whether a graph exists or whether it is fresh.

## 1. When to use the graph vs read source

| Situation | Best move |
|---|---|
| Graph exists and is fresh; broad, structural, or cross-file question | Graph tools first (`graphify_query_graph`, ...), then read only the cited files/lines |
| Exact definition, callers/callees, importers, tests, file outline | `graphify_lookup` (terse `file:line`, cheap), then read the cited lines |
| Explain one node, or shortest path between two concepts | `graphify_get_node`, `graphify_shortest_path` |
| "What breaks if I change X?" / blast radius | `graphify_affected` |
| Literal string, config value, comment, or one obvious symbol in one file | Direct `grep`/`read` - the graph does not replace literal text search |
| Trivial single-file edit or already-known location | Direct `read`/edit; skip graph queries |
| Graph is **stale** | Run `graphify_build {mode:"update"}` first (incremental, AST-only for code); if it fails, say so and treat results as possibly stale |
| No graph, and the user asked one targeted lookup | A direct search is faster: do it, then mention a graph can be built if they expect many questions |
| No graph, corpus is large/unfamiliar, or docs+code links matter | Build: `graphify_build {mode:"code"}` (free, local), and when docs/papers/images matter `full` (key) or the DSH subagent pipeline in 4d |
| Question is about the graph's own correctness | Verify against source/tool output; do not use the graph as evidence for the graph |

Do not build a graph unprompted just to answer one lookup. Do not skip a corpus-size warning.

## 2. Tool and command matrix (exact names)

DSH tool names are fixed by the plugin. `toolMode: "full"` registers the full set; `compact` keeps a focused subset plus `graphify_status` and `graphify_build`. `/graphify` is the human-facing DSH command handled by the Host; the model calls the tools directly.

| Need | Tool | Parameters / notes |
|---|---|---|
| Health, stats, artifacts, freshness | `graphify_status` | optional `project_path`, `probe`; call first when unsure |
| Build / refresh | `graphify_build` | `mode`: `code` (AST only, no key) \| `update` (incremental) \| `full` (headless `graphify extract`, AST + semantic, needs backend key); optional `path`, `flags` |
| Broad question / subgraph | `graphify_query_graph` | `question` (required); `mode`: `bfs` (broad) \| `dfs` (trace a chain); `depth` 1-6; `token_budget` |
| Explain one node | `graphify_get_node` | `label` (required) |
| Shortest path between concepts | `graphify_shortest_path` | `source`, `target` (required); `max_hops`; `undirected` |
| Blast radius / reverse impact | `graphify_affected` | `target` (required); `depth` (default 2); `relations` |
| Direct neighbors | `graphify_get_neighbors` | `label`; optional `relation_filter`, `token_budget` |
| Markdown section text | `graphify_get_section` | `label` (heading, node id, or `path/file.md::Heading`); `max_chars` |
| Hubs, clusters, stats, cycles | `graphify_god_nodes`, `graphify_get_community`, `graphify_graph_stats`, `graphify_import_cycles` | see each tool's schema |
| PR surface | `graphify_list_prs`, `graphify_get_pr_impact`, `graphify_triage_prs` | PR dashboard / impact analysis |
| Terse `file:line` lookups | `graphify_lookup` | `action`: `def` \| `callers` \| `callees` \| `chain` \| `importers` \| `tests` \| `outline`; `name`; `target` (chain end); `depth` |
| Exports | `graphify_export` | `format`: `html` \| `svg` \| `graphml` \| `obsidian` \| `wiki` \| `callflow-html` \| `neo4j` \| `falkordb`; optional `path`, `flags` |
| Remaining CLI surface | `graphify_advanced` | `action`: `cluster` \| `label` \| `tree` \| `reflect` \| `save-result` \| `merge-graphs` \| `global-add` \| `global-list` \| `global-remove` \| `global-path` \| `hook-status` \| `hook-install` \| `hook-uninstall` \| `add-url` \| `clone-repo` \| `prs` \| `benchmark` \| `check-update` \| `diagnose` \| `provider-list` \| `provider-show` \| `provider-add` \| `provider-remove` \| `section` \| `cycles` |
| Reports / wiki / stats resources | `graphify_project_resource` | session-scoped `resource`: `report` (`GRAPH_REPORT.md`), `wiki` (`wiki/index.md`), or `stats`; prefer over `graphify_resource` |
| Catch-all MCP | `graphify_call`, `graphify_capabilities` | call `graphify_capabilities` first for tools not natively exposed |

Command equivalents (when the user types `/graphify ...`, or a tool is not registered in compact mode):

- `/graphify status`
- `/graphify build code|update|full [path] [flags]`, `/graphify update [path]`
- `/graphify export <format>`
- `/graphify query "<question>"`, `/graphify explain "<node>"`, `/graphify path "<A>" "<B>"`, `/graphify affected "<node>"`
- `/graphify lookup <def|callers|callees|chain|importers|tests|outline> ...`, `/graphify adv <action> ...`, `/graphify god`, `/graphify tree`, `/graphify reflect`, `/graphify cluster`, `/graphify label`

The `/graphify query`, `/graphify explain`, `/graphify path`, and `/graphify affected` subcommands are command forms; the model-facing tools are `graphify_query_graph`, `graphify_get_node`, `graphify_shortest_path`, and `graphify_affected`. If a listed tool is missing from your tool list (compact mode or custom config), use the equivalent `/graphify ...` command or the `graphify` CLI via shell; never claim a result you did not obtain.

## 3. Freshness: check before you trust

`graphify_status` reports graph existence and freshness (`fresh`, `stale`, `unknown`, ...).

- **fresh** → query the graph.
- **stale** → run `graphify_build {mode:"update"}` (or `/graphify update`) before answering. If the update fails, report the failure and say the results may be stale.
- **missing** → build (section 4).
- **unknown** → do not claim freshness; offer an update and say the check could not be verified.

The plugin may run a soft or strict pre-tool guard: `soft` nudges you to consult the graph; `strict` denies the first raw read/search per session and redirects to graph tools, then allows. Follow the nudge once; if the graph has no useful answer, say so and use source.

## 4. Build recipes

### 4a. Code-only / first graph (free, local, no key)

`graphify_build {mode:"code"}` (or `/graphify build code`). AST extraction only; no API key; writes `graphify-out/graph.json`, `GRAPH_REPORT.md`, `graph.html`. Start here on a large unfamiliar repo.

### 4b. Incremental update after edits (free for code)

`graphify_build {mode:"update"}` (or `/graphify update`). Re-extracts changed files only. If this session modified code, update before telling the user the graph is current. If changed files include docs/papers/images and no backend key is configured, use 4d (details in `references/update.md`).

### 4c. Full headless build when a backend key is configured (preferred full path)

`graphify_build {mode:"full"}` runs `graphify extract <project>`: AST + LLM semantic extraction for docs/papers/images. It needs an LLM backend key in the environment, for example `DEEPSEEK_API_KEY` (the engine also auto-detects other backends' keys and accepts `--backend`). AST extraction stays local; **semantic extraction uploads selected doc/paper/image content to the configured backend** - say this before the first full run and never run it if the user objects. It can take minutes and tens of thousands of tokens; report corpus size and token/cost lines. Never ask the user to paste a key into chat; tell them to set the environment variable. If the tool fails because no key is configured, do not retry blindly: fall back to 4d (mention the key option once, then proceed).

### 4d. Full build WITHOUT a backend key: DSH subagents extract docs/PDF/images

Code never needs this. When the corpus has docs/papers/images and no key is configured, extract them in chunks with the DSH `subagent` tool, then run the engine's Python build/cluster/report steps. **Read `references/dsh-no-key-pipeline.md` before starting** - it contains the full PowerShell + Python commands validated against `graphifyy` 0.9.133. The flow:

1. Resolve a Python interpreter that can `import graphify` (usually from `uv tool install graphifyy==0.9.133`; on Windows `%APPDATA%\uv\tools\graphifyy\Scripts\python.exe`, elsewhere `~/.local/share/uv/tools/graphifyy/bin/python`). Write its path to `graphify-out/.graphify_python` and set `GRAPHIFY_SPEC` to this skill's `references/extraction-spec.md`.
2. Detect the corpus with `graphify.detect.detect(...)`; write `.graphify_detect.json` and `.graphify_root`. Show a compact corpus summary; stop on 0 files; report `skipped_sensitive`; warn and ask the user before proceeding on huge corpora (>2M words or >500 files). Video/audio → `references/transcribe.md` first.
3. Run AST extraction on code (Part A) and the semantic cache check (B0); B0 writes `.graphify_uncached.txt` and removes stale chunk files.
4. Split uncached files into chunks: at most 20-25 files **and** about 6000 lines each; files >2000 lines and images get a chunk to themselves; same-directory files stay together. The pipeline's Python helper writes `.graphify_chunks_plan.json` plus one `.graphify_prompt_NN.txt` per chunk generated from `references/extraction-spec.md`.
5. Launch **one DSH `subagent` per chunk, all in the same assistant message** so they run in parallel. Each subagent reads its prompt file, reads every listed file completely (`read` with offset/limit; `read_image` for images), writes `graphify-out/.graphify_chunk_NN.json` with the `write` tool, and replies `wrote <path>`. DSH `subagent` takes `description` and `prompt`; there is no separate agent-type argument.
6. **Verify on disk** that every expected chunk exists and parses with `nodes`/`edges` arrays. Missing or invalid chunks are failures: report them; if more than half are missing/invalid, stop and offer a retry. Do not fabricate or silently skip. Run the coverage gate (B3.5): files with no coverage are dropped and retried; partly read files are cached as partial and reported to the user.
7. Merge chunks and save the semantic cache (B3); merge cached + new into `.graphify_semantic.json`; Part C merges AST + semantic (stamping semantic `_origin`).
8. Build (`build_from_json`), cluster, analyze, report, export (Steps 4-5): **empty-graph guard** (0 nodes → stop before any write), **shrink guard** (`to_json` returns `False` → stop; only `--force` after explicit user approval), surface diagnostics warnings, write community labels to `.graphify_labels_draft.json` and regenerate `GRAPH_REPORT.md`/`graph.json`, then `graphify_export {format:"html"}`.
9. Save the manifest (`save_manifest`), update the cost tracker, clean temp sidecars, and report.

Never in 4d:

- Never claim full extraction when chunks are missing or partial; list which files failed and what was lost.
- Never invent nodes/edges or write chunk JSON yourself in place of reading the files; never read the whole corpus one-by-one yourself instead of using subagents when you can delegate.
- Never edit or delete source files; write only under `graphify-out/` (and `raw/` only when the user asked to add a URL).
- Never upload docs to a backend unless the user configured that backend; the subagent path is local.
- Never fabricate token counts. If subagent usage is not exposed, report token counts as 0/unavailable.

### 4e. Flags and shrink discipline

`graphify_build` accepts only a whitelisted `flags` array: `code`/`update` allow `--force` and `--no-cluster`; `full` also allows `--code-only`, `--no-gitignore`, `--no-dedup`, `--mode=deep`, `--backend=<name>`, `--model=<name>` and bounded worker/token flags (`--max-workers=N`, `--token-budget=N`, `--max-concurrency=N`, `--api-timeout=S`). Any other flag is rejected before running. Pass `--force` only when the user explicitly approved an intentional shrink (for example after deleting files). A shrink-guard refusal is a stop-and-ask, not a speed bump to bypass.

## 5. Querying the graph well

- `graphify_query_graph`: use `mode:"bfs"` for "what is X connected to" and `mode:"dfs"` for "how does X reach Y"; raise `depth`/`token_budget` only if needed.
- For precise structural lookups prefer `graphify_lookup`: `def` (where defined), `callers`/`callees` (call sites; add `depth`), `chain` (call path from `name` to `target`), `importers`, `tests`, `outline` (symbols with line numbers instead of reading a whole file). `callers` cross-checks with ripgrep and ends with "rg agrees" or lists call lines the graph has no edge for - do not re-grep to confirm; use `grep` for literal strings, config values and comments.
- Vocabulary mismatch: the engine matches node labels by case-folded substring + IDF (no stemming, synonyms, or cross-language match). If the user's wording differs from the graph's labels, expand the query against the graph's own vocabulary first (see `references/query.md` Step 0); never invent tokens; if no vocabulary matches, say the corpus has no relevant vocabulary.
- Explain / path: `graphify_get_node` and `graphify_shortest_path`; explain each hop in plain language and quote `source_location` when citing a fact. Answer using only what the graph output contains; if the graph lacks enough information, say so - do not hallucinate edges. Fallbacks and `save-result`: `references/query.md`.
- Hub/bridge questions: a neighbour list cannot show code that reimplements the hub without calling it. Check one or two distinctive literals from the hub in files with no edge to it and report "Bypasses" separately (`references/query.md`).
- Feedback: after a substantial query, optionally save the answer with `graphify_advanced {action:"save-result", ...}` (question, answer, type, nodes, outcome) so later updates learn from it; run `reflect` to refresh `graphify-out/reflections/LESSONS.md`.

## 6. Exports, advanced actions, adding URLs, hooks, watching

- Exports: `graphify_export {format}` or `/graphify export <format>`. HTML is the default (`html`; flags `--no-viz`, `--no-hulls`, `--node-limit=N`); `wiki` needs `.graphify_labels.json` so run it before cleanup; `obsidian` writes one file per node (opt-in; `--dir=<vault>`); `svg`, `graphml`, `neo4j`, `falkordb`, `callflow-html` also exist. Every path flag must resolve inside the project; `neo4j`/`falkordb` only emit `graphify-out/cypher.txt` (remote `--push` is blocked by this plugin; upstream push details are in `references/exports.md`). Never print credentials; never pass secrets in arguments.
- `graphify_advanced`: bounded actions for the rest of the CLI (`cluster`, `label`, `tree`, `reflect`, `save-result`, `merge-graphs`, `global-*`, `hook-*`, `add-url`, `clone-repo`, `prs`, `benchmark`, `check-update`, `diagnose`, `provider-*`, `section`, `cycles`). Use it instead of arbitrary shell; parameters not allowed for the chosen action are rejected, and path fields must resolve inside the project.
- GitHub URLs / multiple repos / monorepo merge: `references/github-and-merge.md`. Clone with `git clone` or `graphify_advanced {action:"clone-repo"}`, build each path, then merge with `merge-graphs`. Semantic `--backend deepseek` needs `DEEPSEEK_API_KEY`.
- Add a URL to the corpus: `graphify_advanced {action:"add-url", url, ...}` (see `references/add-watch.md`); for fetched images DSH subagents use `read_image`.
- Watching / hooks: prefer the plugin's `autoIndex.mode: "watch"` config and built-in prompt/guard guidance; the upstream manual watcher and post-commit hook (`graphify_advanced {action:"hook-install"}`) are documented in `references/hooks.md` and `references/add-watch.md`. Do not run the editor-specific `graphify claude install` integration; DSH's always-on guidance comes from this plugin's prompt section and guard.
- Cloud (optional, mention once only if the user needs multi-repo search, PR blast radius, or sharing): Graphify Cloud has a free plan; never make it a requirement.

## 7. Final report to the user

After a build:

- "Graph complete. Outputs in `<project>/graphify-out/`" listing `graph.html`, `GRAPH_REPORT.md`, `graph.json` and any opt-in exports.
- Paste only these three sections from `GRAPH_REPORT.md`: **God Nodes**, **Surprising Connections**, **Suggested Questions**. Do not paste the whole report.
- Surface honestly: corpus-size warning/decision, skipped sensitive files, partial/unread files and retries, health warnings, shrink-guard or empty-graph errors, token/cost lines (or "token counts unavailable"), and whether `graphify_build full` uploaded docs to a backend or the local subagent path was used.
- If the project is a git worktree: `graphify-out/` was written into the working tree; suggest adding it to `.gitignore` or committing only the outputs the team wants to share.
- Offer the most interesting suggested question as the next exploration ("Want me to trace it?"); continue with graph tools.

## 8. Honesty and safety rules (non-negotiable)

1. Never invent an edge or a node. If unsure, use `AMBIGUOUS`; in prose, distinguish `EXTRACTED` from `INFERRED`.
2. Never skip the corpus check warning; never silently narrow the corpus.
3. An empty extraction must not overwrite a good graph: stop on 0 nodes before writing `graph.json`, `GRAPH_REPORT.md`, or analysis sidecars.
4. Respect the shrink guard: `to_json` returning `False` means nothing was written. Only `--force` with explicit user approval.
5. Every subagent chunk must exist on disk and parse; report missing/invalid chunks and partial reads. Never present a failed extraction as complete.
6. Only write under `graphify-out/` (and `raw/` for user-requested URL adds); never modify or delete source, never run destructive shell.
7. Do not upload source or docs to any LLM backend unless the user configured that backend (`graphify_build full` / `--backend`); `code`/`update` AST extraction and the DSH subagent path stay local.
8. Never ask for, echo, or invent API keys; never print secrets or credentials.
9. Never hide raw cohesion numbers or token cost; never fabricate token counts - if unavailable, say so.
10. Never run HTML visualization on more than 5,000 nodes without warning the user (`graphify export html` aggregates to a community view; say so).

## Reference map (load on demand; paths relative to this skill's base directory)

| File | Load when |
|---|---|
| `references/dsh-no-key-pipeline.md` | Full semantic build without a backend key: exact PowerShell + Python commands and guards |
| `references/extraction-spec.md` | The DSH-adapted prompt given to each semantic extraction subagent (through the pipeline's prompt files) |
| `references/query.md` | Vocabulary expansion, BFS/DFS, NetworkX fallback, save-result, explain/path details |
| `references/update.md` | Manual incremental update and cluster-only flows (changed docs with subagent extraction) |
| `references/exports.md` | Extra exports: wiki, neo4j/falkordb, svg, graphml, MCP server, benchmark |
| `references/github-and-merge.md` | GitHub clone, multiple local subfolders, cross-repo merge |
| `references/transcribe.md` | Video/audio transcripts before semantic extraction |
| `references/add-watch.md` | Adding a URL to the corpus, or running the upstream watcher |
| `references/hooks.md` | Post-commit hook and source-read freshness (the editor-specific integration there is upstream-only) |
| `references/ATTRIBUTION.md` | Apache-2.0 attribution and the list of DSH modifications |
