# Changelog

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

### Credits

Adapted from QuantumKuba/dsh-graphify-plugin (MIT), clrockrock/dsh-graphify (MIT), Jov3c/DSH-Graphify (MIT), and Graphify (Apache-2.0). See `NOTICE`.
