# Changelog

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
