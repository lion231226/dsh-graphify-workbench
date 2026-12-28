# Changelog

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
