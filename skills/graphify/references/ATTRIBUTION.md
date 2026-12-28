# Attribution and modifications

The `graphify` skill shipped with `dsh-graphify-workbench` is adapted for DeepSeek Harness from the upstream Graphify skill.

## Upstream

- Project: **Graphify** - https://github.com/Graphify-Labs/graphify (homepage: https://graphify.com)
- Upstream files used: `skills/graphify/SKILL.md` and `skills/graphify/references/*.md`
- Upstream version: `graphifyy` **0.9.133** (repository snapshot vendored for this integration)
- Copyright 2026 Safi Shamsi and the Graphify contributors.
- License: **Apache License 2.0**, with pre-relicensing contributions under the MIT License. The upstream `LICENSE` text is retained at `LICENSE-APACHE-2.0`, the upstream `LICENSE-MIT` text is retained verbatim at `LICENSE-MIT`, and the upstream NOTICE is reproduced in `NOTICE`.

## What changed for DeepSeek Harness

- `skills/graphify/SKILL.md` is rewritten as a DSH-native runbook: it uses this plugin's tools (`graphify_status`, `graphify_build`, `graphify_query_graph`, `graphify_get_node`, `graphify_shortest_path`, `graphify_affected`, `graphify_lookup`, `graphify_export`, `graphify_advanced`, ...) and the `/graphify` subcommands, and replaces Claude Code-specific instructions (named subagent-type flags, dedicated Agent/Task tools, and Claude slash assumptions) with DSH `subagent` calls launched per chunk.
- `references/dsh-no-key-pipeline.md` is new (not upstream): the PowerShell-friendly, DSH-subagent version of the no-key semantic build, with commands validated against `graphifyy` 0.9.133.
- `references/extraction-spec.md` is the upstream subagent prompt with minimal DSH edits: tool names are `read`, `read_image`, `write`; the subagent writes the chunk JSON to `CHUNK_PATH` and replies with one short line instead of pasting JSON. The extraction schema, node-ID rules, confidence rubric and coverage rules are unchanged.
- `references/query.md`, `update.md`, `exports.md`, `github-and-merge.md`, `transcribe.md`, `hooks.md`, `add-watch.md` retain the upstream text verbatim and add a short **DSH note** at the top mapping the CLI flows to the DSH tools/commands (and PowerShell equivalents for `$(cat ...)`).

Each copied reference carries a header comment naming the upstream file, the upstream version and the Apache-2.0 license. `SKILL.md` itself carries a provenance note near the top.
