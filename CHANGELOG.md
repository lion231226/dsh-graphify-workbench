# Changelog

## [Unreleased]

### Added

- Evaluation harness under `evaluation/`: `prepare-pilot.mjs` (isolated DSH profiles, git-clone workspaces, fresh/stale graph setup + freshness verification), `run-pilot.mjs` (headless per-condition runs with usage/tool/answer capture, graph hashing and `--resume`), `summarize-pilot.mjs` (paired descriptive tables, valid/failed separation), plus `evaluation/pilot/` tasks, design, grading and results.
- **Pilot (2026-12-29) — complete as planned (24/24)**: 6 author-written tasks × 4 conditions × 1 run. The first battery completed 15 runs and then failed 9 cells on `ACCOUNT_QUOTA: Insufficient Balance`; after a top-up, `run-pilot.mjs --resume` re-ran exactly those 9 cells (C2 T4–T6, C3 T1–T6) and all completed, leaving the 15 earlier results unchanged. Report: [evaluation/pilot/RESULTS.md](./evaluation/pilot/RESULTS.md). Descriptive pilot observations (not confirmatory): C2 fresh vs C1 stale lower on 5/6 tasks (median −52,133 tokens; sum −30.4%); C2 vs C0 mixed (median +2,974; 3 lower/3 higher; sum −3.0%); C3 strict vs C2 soft higher on 4/6 tasks (median +65,055; sum +42.1%) with one guard denial per C3 run; rubric at ceiling (118/120 fact hits). Single non-blind author rater, own repository, one repeat, no USD pricing; no general token-savings claim is made.
- `evaluation/README.md`, `docs/EVALUATION.md` §15 and `docs/PAPER-PLAN.md` status updates record the actual pilot outcome, deviations and remaining decisions. No product behaviour changed in this entry.

## [0.3.0] - 2026-12-29

### Added

- **Automatic per-workspace indexing is now the default (`autoIndex.mode: "auto"`).** The plugin watches every registered workspace, including graph-less ones:
  - A workspace registered after the baseline is detected through `domain/changed` (with a 5 s registry rescan as fallback) and its code graph is built automatically in the background — shared build-job manager, auto scope, code-mode `graphify update`, no LLM key. A **new session** (`agent/created`) opened in an existing graph-less workspace triggers the same bootstrap; live agents already running at plugin mount do not launch builds for old graph-less workspaces (a reload cannot fan out builds across every open session). Empty workspaces are deferred until the first file arrives; graph-less workspaces above `maxAutoBuildFiles` (30000 files, excluding dependency/VCS directories) are skipped with a warning and left for a manual build.
  - Edits in workspaces with a graph trigger debounced incremental updates (`debounceMs` 5000, `minIntervalMs` 15000); events during a run coalesce into one follow-up. Auto runs are capped by `maxConcurrentRuns` (default 1) across workspaces and one active run per root.
  - A stale graph found at attach is refreshed automatically when incremental refresh is eligible. When non-code changes require a full refresh, the scheduler leaves it for a manual full extraction and records the reason.
  - Already-registered workspaces are baselined in `~/.dsh/graphify-workbench/auto-index-state.json`, so enabling the default does not rebuild every old workspace at once; old graph-less workspaces build when a session opens or their files change.
  - Auto runs reuse the plugin's `BuildJobManager`: they share the single-active-job lock, persisted `graphify-out/.dsh-graphify-job.json` snapshot and `.dsh-graphify-build.log` with page builds. New `BuildJobManager.waitForJob(root, jobId)` resolves when a job settles.
  - **Automatic runs never call an LLM**: `BuildJobManager.start(root, mode, { auto: true })` disables the AI scope reviewer for that job and passes `reuseCachedPlan: true` to `planWorkspaceScope`, so a cached plan is reused even when the inventory signature drifted (an edit changes directory byte counts). With no cached plan only deterministic rules run. Manual page builds and “re-analyze scope” keep the configured AI reviewer. Build logs state `Automatic run: reusing the cached scope plan without AI review.`
  - Directory-only watch events are ignored so an indexer's own directory mtime change does not schedule a redundant follow-up build; generated/dependency paths remain ignored.
- Config: `autoIndex.mode` is now `off | watch | auto` (default `auto`), with `autoBuild` (true), `autoBuildDelayMs` (1500), `maxConcurrentRuns` (1), `maxAutoBuildFiles` (30000) and `discoverIntervalMs` (5000). `watch` keeps the existing-graphs-only behavior; `off` disables. `debounceMs`/`minIntervalMs` defaults lowered from 20000/180000 to 5000/15000.
- Prompt guidance for auto/watch modes tells the agent not to call `graphify_build` merely to refresh after edits and to use `graphify_status` when freshness is uncertain.
- `test/auto-build-e2e.test.ts` (`GRAPHIFY_E2E=1`): real Graphify CLI bootstraps a graph-less temp workspace after a session opens, then incrementally updates it after a source edit through the shared job manager.
- Documentation: [docs/AUTO-INDEX.md](./docs/AUTO-INDEX.md) describes triggers, baseline, queueing, limits and how to disable.

### Changed

- Default `autoIndex.mode` changed from `off` to `auto`; default debounce/interval shortened for fresher graphs.

### Tests

- 411 tests (405 pass, 6 env-gated real-CLI skipped, 0 fail): 13 new unit/integration tests cover auto bootstrap, stale-on-attach refresh and non-code skip, cross-workspace concurrency queue, CLI-unavailable skip, empty-workspace deferral, directory-event filtering, the `maxAutoBuildFiles` guard, live-agent non-eager behavior, `registerAutoIndex` baseline/new-workspace/session flow, shared-manager jobs being marked automatic, LLM-free automatic scope reuse (job manager + scope cache), and `BuildJobManager.waitForJob`; plus the real-CLI auto-build e2e.

### Verified on a real host (Windows 11 + DSH Desktop 0.4.0-rc.1)

- Real CLI e2e: a graph-less temp project was auto-built after its session opened (job mode `code`, status succeeded, 9 nodes / 11 edges, ~1.9 s on the real host), then incrementally updated after a source edit (job mode `update`, 1.8 s, new symbol `multiply` present in `graph.json`).
- Real host, new workspace: adding a fresh fixture workspace caused auto-discovery to queue a `code` job that succeeded (9 nodes / 11 edges / 2 communities; 3 files, 2 code); no manual build was clicked.
- Real host, edit: appending `multiply` to `src/math.ts` led to an automatic `update` job (`Incremental: re-extracting 1 of 3 scanned files`), 10 nodes / 12 edges, graph updated.
- Real host, stale at attach: reloading the plugin refreshed the existing `Dokimel AI` graph automatically (`update`, 9.0 s, `none of the 1125 scanned files differ from the last build`) and the build log contains `[scope] Automatic run: reusing the cached scope plan without AI review.` with the cached scope plan not rewritten during the job.
- Safety/cleanup: the first scan only baselined the 12 existing workspaces (no eager builds); an accidental large non-code workspace failed its auto build as expected (no code files) and was removed together with its managed `.graphifyignore`/`graphify-out`; the temporary admin helper used for cleanup was removed. Full record: `verify/VERIFICATION-v0.3.0.md`.
- Release: `v0.3.0` tarball `dsh-graphify-workbench-0.3.0.tgz` (764,719 bytes; SHA-256 `4db4cbfb74c3e02da17259ae38de102a242a7c54367825ea88f932da9dc3994f`), CI run `52353876781` success (411 tests / 405 pass / 6 skipped / 0 fail); reinstalled from the GitHub Release into the desktop profile (dependency `github:lion231226/dsh-graphify-workbench#v0.3.0`, installed copy 0.3.0), workbench loads and auto refresh runs after install.

## [0.2.2] - 2026-12-29

### Fixed

- **"Open interactive graph" now opens inside the DSH window.** The old `target="_blank"` link was handed to the system browser by Electron's window-open handler; the external browser has no Desktop session cookie, so the protected `/graphify-workbench/graph.html` route appeared dead. The workbench now renders a modal `.gwb-viewer` with a same-origin sandboxed `iframe` (loading overlay, reload, close, Esc). Real host: `graph.html` for the 39,410-node workspace rendered 2,429 community nodes / 2,519 cross-community edges inside DSH.
- **Export feedback is visible next to the toolbar.** HTML/Wiki/GraphML/Obsidian exports were already running server-side, but the only result appeared in the log card at the very bottom of the page. A `.gwb-export-notice` status banner (`role=status` running/done, `role=alert` failed, `aria-live=polite`) now appears directly below the toolbar, scrolls into view, shows a one-line summary of the CLI output, and keeps the full output in the log. Real host: HTML running → done ("graph.html written (aggregated: 2429 community nodes, 2519 cross-community edges)"), Wiki done ("Wiki: 2439 articles written to graphify-out/wiki/…").
- **SVG export no longer hangs on large graphs, and explains missing `scipy`.** Upstream `graphify export svg` runs a networkx spring layout over every node with no node limit; on the 39,410-node graph it had not finished after 4+ minutes. `runGraphifyExport` / `/graphify export svg` now skip before spawning when the graph exceeds 5,000 nodes and say so in English and Chinese, pointing at HTML/Wiki/GraphML/Obsidian. Missing `scipy` (the `svg` extra only declares matplotlib) now returns an actionable hint with the `uv tool install … --with scipy --force` command. With scipy 1.18.1 installed, a 1,684-node graph exported `graph.svg` (4,576,869 bytes) in 27.5 s. `graphify_export` description updated.
- **Hot-reload / plugin disable–enable no longer breaks the workbench route with 404.** Reloading the plugin mounts the new module before the old one is disposed; registering the same `/graphify-workbench` prefix twice fails, the new mount lost, and the old mount then released the route. `registerGraphifyWebRoutes` now keeps one prefix registration per `webServer` in a process-wide hub and swaps the active handler; the route is released only when the last mount is disposed, with retries for overlapping registration. Real host: disable → enable → F5 → click Graphify → page loads with 39,410 nodes / 70,794 edges / 2,429 communities.
- Version fallback updated to `0.2.2`; install links point at the v0.2.2 tarball.

### Tests

- 397 tests (392 pass, 5 env-gated real-CLI skipped, 0 fail): new coverage for scipy remediation, the >5,000-node SVG skip (no CLI spawn), overlapping route remount, and client checks for the in-app viewer and export notice.

### Verified on a real workspace (Dokimel AI, 39,410 nodes / 70,794 edges)

- In-app viewer: loading overlay then interactive graph renders 2,429 community nodes / 2,519 edges; close returns to the workbench.
- Export banner: HTML `graph.html` re-exported (aggregated view) with running and done states; Wiki export completed with 2,439 articles; SVG on the 39,410-node graph fails fast with the bilingual limit message and no CLI process spawned.
- Route: disable → enable → reload → Graphify page works again (route hub).

## [0.2.1] - 2026-12-28

### Fixed

- **AI scope review on the DSH host model no longer comes back empty.** Reasoning-capable models spend part of the output budget on hidden reasoning before emitting visible text; the host path asked for 1200 tokens, which `deepseek-flash` consumed entirely as reasoning. Host calls now allow 4096 output tokens and pass `reasoningEffort: 'low'` on DeepSeek routes only (other providers keep their own defaults). Real-host: AI scope reviews through `deepseek-official/deepseek-flash` now succeed in about 5–8 s (`test/host-llm.test.ts`).
- **Background workspace builds are no longer killed at 60 s.** `runGraphifyBuild` passes `timeoutMs: 0` to mean "no timeout", but `runGraphifyCli` treated `0` as missing and fell back to the 60 s per-tool-call timeout. The sentinel is now preserved (`test/cli-ops.test.ts`). Real-host: a 7.5k-file workspace build that had failed at 79 s completed in 166.4 s.
- **Workbench graph stats handle whole-workspace graphs.** The route cap for reading `graph.json` stats was 64 MiB; whole-workspace graphs can be larger. The verified workspace produced a 69,289,130-byte `graph.json` (39,410 nodes / 70,794 edges / 2,429 communities). The cap is now 256 MiB and the stats tiles render real counts (`src/web-routes.ts`, `docs/UI.md`).
- Version fallback updated to `0.2.1`; install links point at the v0.2.1 tarball.

### Tests

- 394 tests (389 pass, 5 env-gated real-CLI skipped, 0 fail): one new host-LLM test (non-DeepSeek provider omits reasoning effort and host calls default to a 4096-token budget) and one new CLI timeout-sentinel test.

### Verified on a real workspace (Dokimel AI, 55,491 files / 35 GB)

- **Automatic scope**: 6 directories indexed (7,462 files / 699 MB / 1,603 code files), 17 skipped (48,029 files / 34 GB). Rules skipped `_tools` (30.9 GB), `_backups` (2.94 GB), six `_wt-*` worktrees and `.archify`; AI review excluded dated snapshots, migration scratch and delivery/demo outputs.
- **AI review via the DSH host model**: `deepseek-official/deepseek-flash`, 5.2–7.5 s, no separate API key.
- **Background build**: 166.4 s with live log; switching to another session and back re-attached to the running job and replayed the log; the build kept running server-side.
- **Output**: `graph.json` 69,289,130 bytes; workbench tiles show 39,410 nodes, 70,794 edges, 2,429 communities, 66 MB.

## [0.2.0] - 2026-12-28

### Added

- **Whole-workspace automatic scan scope (rules + AI review).** Before a page build, a metadata-only inventory covers the entire selected workspace (no file contents read). Deterministic rules automatically skip `bulk-assets` (models / huge low-code directories), `backup-dir`, `worktree-duplicate` (git worktrees and `_wt-*` copies), `hidden-dir` and dependency/cache directories that Graphify always ignores. Ambiguous top-level directories are reviewed by an optional AI planner, which prefers the DSH host's own configured model (`ctx.llm`, no separate key) and falls back to an OpenAI-compatible endpoint from config/env when no host model is available. Only directory metadata (names, counts, sizes, markers, sample filenames) is sent — never contents or absolute paths. Failures/no-key/invalid output fall back to engineering rules and say so in the log and scope card.
- **Managed `.graphifyignore` block.** The plan is applied by writing/replacing a marked block in `<workspace>/.graphifyignore` (`# >>> dsh-graphify-workbench auto scope (managed) >>> … <<<`), preserving all user-authored rules byte-for-byte. Graphify's own `update` and `extract` enforce it, so one workspace is one build target and the user never has to pick subfolders one by one. Plan + signature are cached in `graphify-out/.dsh-graphify-scope.json`; `scope.enabled: false` opts out; "Re-analyze scope" reruns the planner.
- **Background build jobs with persisted logs and re-attach.** New routes: `POST /api/build/jobs`, `GET /api/build/jobs/current`, `POST /api/build/jobs/cancel`, `GET /api/scope`, `POST /api/scope/plan`. CLI output streams to `graphify-out/.dsh-graphify-build.log`; the job snapshot persists to `graphify-out/.dsh-graphify-job.json`; page builds run with no artificial 3/15-minute timeout and are aborted only on explicit cancel or plugin disposal. Leaving the page/session and returning re-attaches to the running job and live log; a Cancel build button stops it explicitly. A job caught mid-run across a DSH restart is reported as interrupted.
- **Workbench UI**: new automatic scan-scope card (included/skipped stats, skipped directories with reason labels, AI verdict/rationale/fallback reason, warnings, Re-analyze scope button), background-job re-attach on mount/project switch, cancel button, persisted-log hint, and a `cancelled` log phase.
- **Config**: new `scope` section — `enabled` (default true), `ai` (default true), `aiModel` (`deepseek-chat`), `aiBaseUrl` (optional), `aiApiKeyEnv` (`DEEPSEEK_API_KEY`), `aiTimeoutMs` (`20000`).

### Changed

- `runGraphifyBuild` accepts `onOutput` (streaming callback) and `timeoutMs: 0` (no timeout) for background jobs; the legacy synchronous `POST /api/build` and tool paths remain for compatibility.
- The existing page build flow now uses background jobs; page builds no longer fail/lose their state when the page unmounts or the HTTP connection closes.
- `graphify_status`/version fallback updated to `0.2.0`.

### Tests

- 392 tests (387 pass, 5 env-gated real-CLI skipped, 0 fail): new `test/scope.test.ts` (10), `test/build-jobs.test.ts` (7), `test/host-llm.test.ts` (5), plus new scope/job route tests and scope config validation.

## [0.1.1] - 2026-12-28

### Fixed

- Version reporting for copies installed from GitHub: when the DSH host loads the plugin through a loader whose module URL does not resolve `package.json`, the diagnostic tools (`graphify_status` / `/graphify status`) reported `vunknown`. `getPackageVersion()` now also resolves through package self-resolution, the active DSH profile's installed copy, and a build-time fallback constant that is asserted against `package.json` by the tests. Failed lookups are no longer cached permanently.
- Install links in README point at the v0.1.1 release tarball.

## [0.1.0] - 2026-12-28

First release of the fused workbench.

### Added

- Native DSH plugin on top of the QuantumKuba host baseline (MIT), updated for DSH `0.4.0-rc.1`.
- CLI-backed native tools: `graphify_build` (`code`/`update`/`full`), `graphify_export`, `graphify_lookup`, `graphify_advanced`.
- Self-contained Web workbench page + `/graphify-workbench` REST routes (stats, report preview, original `graph.html`, build/update/full/export).
- Always-on guidance prompt (graph-gated) and pre-tool guard (`soft` nudge / `strict` first-deny).
- Optional edit-triggered auto-index (debounced, throttled, shared per-project queue).
- DSH-adapted `graphify` skill and runtime skill provider.
- Runtime discovery across PATH, `~/.local/bin`, explicit overrides and uv fallback; optional uv auto-provisioning.
- Graphify version pinned to `0.9.133`.
- Real-host UI screenshots (`assets/screenshots/`, listed in `screenshots.json`) and 180 px raster storefront icon.
- Release tarball build/freshness regression tests (`test/build-freshness.test.ts`), subdirectory freshness tests, and CI portability fixes so the suite runs without a local Graphify install.

### Fixed

- `/graphify build` and `/graphify build code` now run the local AST-only `graphify update` path (same as `graphify_build {mode:"code"}` and the page Build button) instead of a bare `graphify <root>` that upstream treats as `extract` and which needs an LLM key. `--code-only` remains an extract-based code-only scan and records no full-corpus baseline; `/graphify update` accepts only `--force` / `--no-cluster`.
- Freshness for a project that is a subdirectory of a larger git repository (monorepo package): git diffs are read with `--relative`, so modified tracked files are detected instead of being reported fresh, and a dirty baseline is captured trustworthily instead of staying stale forever.
- Web freshness panel now shows an inline, localized explanation when a graph stays stale after a build (non-code changes need a Full extract; code changes can use Update).
- Status colours `.gwb-warn` / `.gwb-off` are now defined, so stale/inferred/ambiguous states are distinguishable; stronger keyboard focus ring and accessible artifact badges.
- `recordBuildFreshness` no longer records a full-corpus baseline for `full --code-only` builds.
- Windows freshness metadata rewrite no longer leaks a read-only fd / fails with EPERM during atomic rename.
- `process.cwd()` is no longer an implicit Web allowlist root when registered workspaces or `config.cwd` exist.

### Changed

- Web routes accept registered workspace roots **and directories inside them**, plus configured `cwd`; README security section now precisely lists the write paths of advanced actions and network/upload behaviour.
- Upstream notices: added verbatim `LICENSE-MIT`; `LICENSE` is a standard MIT text and per-source copyright notices are recorded in `NOTICE`; README export table corrected (all eight formats go through `graphify_export`).
- `docs/CONTRACTS.md` rewritten as the current public architecture/module map; `docs/UI.md` updated to the verified real-host state.

### Credits

Adapted from QuantumKuba/dsh-graphify-plugin (MIT; upstream license notice `Copyright (c) 2026 DeepSeek`), clrockrock/dsh-graphify (MIT), Jov3c/DSH-Graphify (MIT), and Graphify (Apache-2.0; pre-relicensing portions MIT). See `NOTICE`, `LICENSE-APACHE-2.0`, and `LICENSE-MIT`.
