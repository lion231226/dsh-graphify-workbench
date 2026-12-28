# Pilot results — automatic fresh graphs and a read-first guard (6 tasks × 4 conditions × 1 run)

> **Pilot / exploratory only — and incomplete.** This report is a harness smoke test and a first paired observation, not a confirmatory study: 6 author-written tasks on the plugin repository itself, a single non-blind author rater, one repeat, no pre-registration, and no USD pricing. **Only 15 of 24 planned runs are valid; the remaining 9 failed when the DeepSeek account balance ran out (`ACCOUNT_QUOTA: Insufficient Balance`), so condition C3 (strict guard) has no valid runs and C2 only covers 3 tasks.** No C3 result exists in this report. Every percentage here is a descriptive median over at most 6 paired tasks and must not be quoted as a general “X% token savings” claim. The confirmatory protocol is [docs/EVALUATION.md](../../docs/EVALUATION.md); actual pilot setup and deviations are in [DESIGN.md](./DESIGN.md); grading is in [GRADING.md](./GRADING.md).

- Rater: author (lead), single rater, not blind
- Date: 2026-12-29 (Asia/Shanghai); model: `deepseek-account/deepseek-flash` (account route, snapshot of 2026-12-29)
- Repository: `lion231226/dsh-graphify-workbench`; head `3d327e2` (fresh graph 2,168 nodes / 4,561 edges / 131 communities); stale base `c694741` (stale graph 2,043 nodes / 4,308 edges / 122 communities)
- Planned runs: 24 (6 tasks × 4 conditions × 1). Completed and valid: 15. Failed/incomplete: 9. Per-condition valid task count: c0=6/6, c1=6/6, c2=3/6, c3=0/6.
- Auto-index was frozen `off` in every condition; the harness prepared and verified each graph before the run. Failed runs consumed zero or partial tokens and are excluded from all token/rubric comparisons.
- Token accounting: `totalTokens` is the sum of DSH `status`/`step_end` usage fields `inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens`. `inputTokens` is uncached prompt input; `cacheReadTokens` is cache-hit prompt input; `cacheWriteTokens` was 0 in every completed pilot run. No dollar price is assigned.

## 1. Conditions

| Condition | Graph in workspace | Plugin / guidance / guard | Valid runs |
| --- | --- | --- | ---: |
| **C0 — no graph** | none | plugin/tools/guidance disabled (no Graphify surface) | 6/6 |
| **C1 — stale graph** | v0.2.2 graph at `c694741` (stale relative to `3d327e2`) | v0.3.0 plugin; `soft` guard; guidance gated on graph presence (graph is stale → guard inactive) | 6/6 |
| **C2 — fresh graph + soft guard** | v0.3.0 graph at `3d327e2` (fresh) | v0.3.0 plugin; `soft` guard (≤3 reminders, never blocks) | 3/6 |
| **C3 — fresh graph + strict guard** | v0.3.0 graph at `3d327e2` (fresh) | v0.3.0 plugin; `strict` guard (first eligible read denied once, then allowed) | 0/6 |

All conditions ran headless with the same prompt template, cwd = the condition workspace, `--permission-mode workspace-write --approval-policy never`, and the same model. C0 had the plugin removed from the profile. C1–C3 ran the released plugin `dsh-graphify-workbench@0.3.0` with `toolMode: full`, `enablePromptSection: true`, freshness `warn`, `guard.mode` soft (C1, C2) or strict (C3), and `autoIndex.mode: "off"`.

## 2. Valid runs — per-run detail

| Condition | Task | Family | Duration (s) | Steps | Uncached input | Cache read | Output | Total tokens | Tool calls | graphify calls | Guard denials | Facts hit | Rubric % |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| c0 | T1-stale-attach | F1-architecture | 24.3 | 8 | 32,625 | 194,816 | 2,688 | 230,129 | 17 | 0 | 0 | 5/5 | 100 |
| c0 | T2-guard-and-prompt | F1-architecture | 24.0 | 5 | 45,429 | 103,936 | 1,353 | 150,718 | 7 | 0 | 0 | 4/5 | 80 |
| c0 | T3-freshness-eligibility | F1-architecture | 22.1 | 7 | 33,037 | 178,560 | 2,449 | 214,046 | 13 | 0 | 0 | 5/5 | 100 |
| c0 | T4-impact-scope-cache | F2-impact | 26.6 | 8 | 27,656 | 162,304 | 3,458 | 193,418 | 21 | 0 | 0 | 5/5 | 100 |
| c0 | T5-impact-job-auto-flag | F2-impact | 21.8 | 7 | 20,228 | 106,880 | 2,184 | 129,292 | 14 | 0 | 0 | 5/5 | 100 |
| c0 | T6-impact-default-auto-mode | F2-impact | 24.0 | 8 | 29,255 | 175,872 | 3,794 | 208,921 | 19 | 0 | 0 | 5/5 | 100 |
| c1 | T1-stale-attach | F1-architecture | 30.1 | 12 | 30,960 | 412,032 | 2,215 | 445,207 | 18 | 0 | 0 | 5/5 | 100 |
| c1 | T2-guard-and-prompt | F1-architecture | 18.5 | 4 | 28,644 | 107,520 | 1,348 | 137,512 | 6 | 0 | 0 | 5/5 | 100 |
| c1 | T3-freshness-eligibility | F1-architecture | 36.4 | 11 | 34,718 | 404,096 | 3,382 | 442,196 | 22 | 0 | 0 | 5/5 | 100 |
| c1 | T4-impact-scope-cache | F2-impact | 24.8 | 6 | 19,479 | 129,536 | 2,660 | 151,675 | 13 | 0 | 0 | 5/5 | 100 |
| c1 | T5-impact-job-auto-flag | F2-impact | 22.3 | 6 | 19,490 | 126,720 | 1,975 | 148,185 | 11 | 0 | 0 | 5/5 | 100 |
| c1 | T6-impact-default-auto-mode | F2-impact | 29.9 | 7 | 32,749 | 208,000 | 3,789 | 244,538 | 21 | 0 | 0 | 5/5 | 100 |
| c2 | T1-stale-attach | F1-architecture | 31.4 | 9 | 25,446 | 240,000 | 3,300 | 268,746 | 18 | 1 | 0 | 5/5 | 100 |
| c2 | T2-guard-and-prompt | F1-architecture | 23.9 | 3 | 17,041 | 48,768 | 1,295 | 67,104 | 5 | 1 | 0 | 4/5 | 80 |
| c2 | T3-freshness-eligibility | F1-architecture | 20.1 | 6 | 30,918 | 177,280 | 2,021 | 210,219 | 10 | 0 | 0 | 5/5 | 100 |

## 3. Failed / incomplete runs (excluded from comparisons)

| Run | Exit | Timed out | Steps | Tokens billed | Reason |
| --- | ---: | --- | ---: | ---: | --- |
| c2-T4-impact-scope-cache-r1 | 1 | no | 1 | 15,941 | account quota / insufficient balance |
| c2-T5-impact-job-auto-flag-r1 | 1 | no | 0 | 0 | account quota / insufficient balance |
| c2-T6-impact-default-auto-mode-r1 | 1 | no | 0 | 0 | account quota / insufficient balance |
| c3-T1-stale-attach-r1 | 1 | no | 0 | 0 | account quota / insufficient balance |
| c3-T2-guard-and-prompt-r1 | 1 | no | 0 | 0 | account quota / insufficient balance |
| c3-T3-freshness-eligibility-r1 | 1 | no | 0 | 0 | account quota / insufficient balance |
| c3-T4-impact-scope-cache-r1 | 1 | no | 0 | 0 | account quota / insufficient balance |
| c3-T5-impact-job-auto-flag-r1 | 1 | no | 0 | 0 | account quota / insufficient balance |
| c3-T6-impact-default-auto-mode-r1 | 1 | no | 0 | 0 | account quota / insufficient balance |

These runs are kept in `results/` and `traces/` as evidence of the infrastructure failure. They are **not** zero-cost observations for C2/C3; C2/C3 means and medians below must not be read as if those conditions had completed. The exact error in `stderrTail` is `ACCOUNT_QUOTA: Insufficient Balance`. Re-running the missing cells requires a topped-up account: `node evaluation/scripts/run-pilot.mjs --resume` (skips valid results, retries failed/absent ones).

## 4. Per-condition summary (median (min–max) over that condition's valid tasks)

| Condition | n | Uncached input | Cache read | Output | Total tokens | Steps | Tool calls | graphify calls | Source reads/searches | Guard denials | Duration (s) | Rubric score |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **c0** | 6 | 30,940 (20,228–45,429) | 169,088 (103,936–194,816) | 2,569 (1,353–3,794) | 201,170 (129,292–230,129) | 8 (5–8) | 16 (7–21) | 0 (0–0) | 16 (7–21) | 0 (0–0) | 24.0 (21.8–26.6) | 100.0 (80–100) |
| **c1** | 6 | 29,802 (19,479–34,718) | 168,768 (107,520–412,032) | 2,438 (1,348–3,789) | 198,107 (137,512–445,207) | 7 (4–12) | 16 (6–22) | 0 (0–0) | 16 (6–22) | 0 (0–0) | 27.4 (18.5–36.4) | 100.0 (100–100) |
| **c2** | 3 | 25,446 (17,041–30,918) | 177,280 (48,768–240,000) | 2,021 (1,295–3,300) | 210,219 (67,104–268,746) | 6 (3–9) | 10 (5–18) | 1 (0–1) | 10 (4–17) | 0 (0–0) | 23.9 (20.1–31.4) | 100.0 (80–100) |
| **c3** | 0 | — | — | — | — | — | — | — | — | — | — | — |

**Do not compare C2 with C3 or the 6-task C0/C1 medians with the 3-task C2 medians as if the designs were balanced.** Conditional summaries by task subset are in §5 and §6.

## 5. Paired contrasts (only tasks where both conditions have a valid run)

For each task the difference (later condition − earlier condition) is computed; the table gives the number of paired tasks n, the median of those differences, and how many tasks are lower / higher / equal. Negative means the later condition used less. **n is shown per row group; descriptive only, no significance inference.**

| Contrast | Metric | n | Median difference | Lower / higher / equal |
| --- | --- | ---: | ---: | --- |
| C1 − C0 (stale graph vs no graph) | totalTokens | 6 | +27,255 | 2/4/0 |
| C1 − C0 (stale graph vs no graph) | inputTokens | 6 | -1,201 | 4/2/0 |
| C1 − C0 (stale graph vs no graph) | cacheReadTokens | 6 | +25,984 | 1/5/0 |
| C1 − C0 (stale graph vs no graph) | outputTokens | 6 | -107 | 5/1/0 |
| C1 − C0 (stale graph vs no graph) | toolCalls | 6 | 0 | 3/3/0 |
| C1 − C0 (stale graph vs no graph) | graphifyCalls | 6 | 0 | 0/0/6 |
| C1 − C0 (stale graph vs no graph) | sourceReads | 6 | 0 | 3/3/0 |
| C1 − C0 (stale graph vs no graph) | durationS | 6 | +3.1 | 2/4/0 |
| C1 − C0 (stale graph vs no graph) | rubricScore | 6 | 0.0 | 0/1/5 |
| C2 − C0 (fresh graph + soft vs no graph) | totalTokens | 3 | -3,827 | 2/1/0 |
| C2 − C0 (fresh graph + soft vs no graph) | inputTokens | 3 | -7,179 | 3/0/0 |
| C2 − C0 (fresh graph + soft vs no graph) | cacheReadTokens | 3 | -1,280 | 2/1/0 |
| C2 − C0 (fresh graph + soft vs no graph) | outputTokens | 3 | -58 | 2/1/0 |
| C2 − C0 (fresh graph + soft vs no graph) | toolCalls | 3 | -2 | 2/1/0 |
| C2 − C0 (fresh graph + soft vs no graph) | graphifyCalls | 3 | +1 | 0/2/1 |
| C2 − C0 (fresh graph + soft vs no graph) | sourceReads | 3 | -3 | 2/0/1 |
| C2 − C0 (fresh graph + soft vs no graph) | durationS | 3 | -0.1 | 2/1/0 |
| C2 − C0 (fresh graph + soft vs no graph) | rubricScore | 3 | 0.0 | 0/0/3 |
| C2 − C1 (fresh vs stale graph) | totalTokens | 3 | -176,461 | 3/0/0 |
| C2 − C1 (fresh vs stale graph) | inputTokens | 3 | -5,514 | 3/0/0 |
| C2 − C1 (fresh vs stale graph) | cacheReadTokens | 3 | -172,032 | 3/0/0 |
| C2 − C1 (fresh vs stale graph) | outputTokens | 3 | -53 | 2/1/0 |
| C2 − C1 (fresh vs stale graph) | toolCalls | 3 | -1 | 2/0/1 |
| C2 − C1 (fresh vs stale graph) | graphifyCalls | 3 | +1 | 0/2/1 |
| C2 − C1 (fresh vs stale graph) | sourceReads | 3 | -2 | 3/0/0 |
| C2 − C1 (fresh vs stale graph) | durationS | 3 | +1.4 | 1/2/0 |
| C2 − C1 (fresh vs stale graph) | rubricScore | 3 | 0.0 | 1/0/2 |
| C3 − C2 (strict vs soft guard) | totalTokens | 0 | — | no valid pairs (C3 runs failed on quota) |

## 6. Per-task matrix (total tokens / rubric by condition)

`failed` cells are quota failures, not zero. Rubric cells are blank where no valid answer exists.

| Task | Family | c0 total tokens | c1 total tokens | c2 total tokens | c3 total tokens | c0 rubric | c1 rubric | c2 rubric | c3 rubric |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| T1-stale-attach | F1-architecture | 230,129 | 445,207 | 268,746 | failed | 5/5 (100) | 5/5 (100) | 5/5 (100) | — |
| T2-guard-and-prompt | F1-architecture | 150,718 | 137,512 | 67,104 | failed | 4/5 (80) | 5/5 (100) | 4/5 (80) | — |
| T3-freshness-eligibility | F1-architecture | 214,046 | 442,196 | 210,219 | failed | 5/5 (100) | 5/5 (100) | 5/5 (100) | — |
| T4-impact-scope-cache | F2-impact | 193,418 | 151,675 | failed | failed | 5/5 (100) | 5/5 (100) | — | — |
| T5-impact-job-auto-flag | F2-impact | 129,292 | 148,185 | failed | failed | 5/5 (100) | 5/5 (100) | — | — |
| T6-impact-default-auto-mode | F2-impact | 208,921 | 244,538 | failed | failed | 5/5 (100) | 5/5 (100) | — | — |

## 7. Interpretation (pilot only)

> The numbers above are generated by `summarize-pilot.mjs`; the interpretation below is written by the author and is constrained by the pilot limitations in [DESIGN.md](./DESIGN.md).

### 7.1 What was run, and what is missing

- **Valid runs: 15 of 24.** C0 and C1 completed all 6 tasks (6/6 each); C2 completed only T1–T3 (3/6); C3 completed **0/6**. The remaining 9 runs failed with `ACCOUNT_QUOTA: Insufficient Balance` starting at `c2-T4`; they are retained in `results/` and `traces/` and listed in §3.
- Because the conditions are unbalanced, **all comparisons below are paired on the tasks that completed in both conditions** (n = 6 for C1 vs C0; n = 3 for C2 vs C0 and C2 vs C1). The per-condition medians in §4 cover different task subsets for C0/C1 (6 tasks) and C2 (3 tasks) and are **not** compared directly.
- All runs used the same prompt template, model (`deepseek-account/deepseek-flash`), headless DSH profile settings, and a pre-built graph verified fresh/stale before the run. Auto-index was frozen `off`; this pilot therefore says nothing about auto-indexing or automatic refresh.

### 7.2 Observations (descriptive; n ≤ 6, one repeat, one model, one repository)

1. **Fresh vs stale graph (C2 − C1; n = 3: T1–T3): C2 was lower on all three tasks.** Total tokens: −39.6% (T1), −51.2% (T2), −52.5% (T3); median difference **−176,461 tokens** (3 lower / 0 higher). The gap is driven by prompt-cache reads (median −172,032), which track step count: C1 took 12, 4 and 11 steps versus C2's 9, 3 and 6. In C1 the graph is stale, so the guard is inactive, but the guidance section is still rendered because a graph exists; the model still had to inspect/re-read source. On two architecture-trace tasks (T1, T3) C1 was roughly **2×** C0 total tokens (+93.5% and +106.6%). This is the clearest pattern in the pilot: a stale graph is not a cheap substitute for a fresh one. It is still n = 3, and T1/T3 both involve tracing the plugin's own auto-index/freshness paths, which may make a stale graph unusually misleading; the effect must be checked on external repositories.
2. **Fresh graph + soft guard vs no graph (C2 − C0; n = 3: T1–T3): no consistent token saving.** T1: 268,746 vs 230,129 tokens (+16.8%, C2 used one `graphify_query_graph` and still took 9 steps). T2: 67,104 vs 150,718 (−55.5%, 3 vs 5 steps, 5 vs 7 tool calls; one graph tool call). T3: 210,219 vs 214,046 (−1.8%, no graph tool call). Median difference **−3,827 tokens** (2 lower / 1 higher). With one large win, one tie and one loss, the pilot does **not** show a general token reduction from a fresh graph; it shows that the effect is strongly task-dependent in this setup.
3. **Stale graph vs no graph (C1 − C0; n = 6): 4 of 6 tasks higher, median +27,255 tokens.** T1 +93.5%, T3 +106.6%, T5 +14.6%, T6 +17.0%; T2 −8.8% and T4 −21.6%. The median increase comes from cache-read tokens (median +25,984), while uncached input was slightly lower (median −1,201) and output slightly lower (median −107). Quality did not improve: the rubric difference is +20 points on T2 only (C0 missed one fact; C1 got all five) and 0 on the other five tasks. A stale graph did not buy accuracy here, and on two tasks it cost about twice the tokens of having no graph at all.
4. **Quality is at ceiling and does not separate the valid conditions.** Across the 15 valid runs there are **59/60 fact hits**; the only miss is the `enablePromptSection` registration gate in T2 (missed by both C0 and C2; C1 stated it). Condition rubric medians are 100 (C0: 100, 80, 100, 100, 100, 100; C1: all 100; C2: 100, 80, 100). T1–T3 (architecture trace questions) were fully answered in every valid condition; T4–T6 (impact questions) are only available for C0/C1, where both scored 100. The pilot rubric is therefore too easy for this model on this repository; the confirmatory study needs harder or more discriminating facts and blind grading to detect quality differences. No fabricated files or symbols were found in the graded answers; the only naming discrepancy was the scheduler class (`AutoIndexer` in one answer vs the real `AutoIndexScheduler`), also logged in `GRADING.md`.
5. **The soft guard is advisory in practice.** `graphify_*` calls: 0 in all 12 C0/C1 runs; 3 across C2's three runs (one `graphify_query_graph` in T1 and T2, none in T3). Guard denials: 0 in every valid run. C2's guidance changed behavior enough to call the graph on two of three tasks, but source reads still dominated (C2 source reads/searches: T1 17, T2 4, T3 10). No claim is made about the strict guard (C3): it has no valid runs here. A separate harness probe outside the 24-run battery confirmed that the strict guard denies the first source read once and allows after a graph call; that is a harness sanity check, not a measured C3 result.
6. **Operational failure mode.** The DeepSeek account balance was exhausted mid-battery. The runner writes one result file per run and restores the workspace and graph after each run, so the 15 valid runs survived intact; 9 runs failed immediately after the quota was exhausted (8 with zero completed steps and zero tokens; `c2-T4` with one completed step and 15,941 tokens). `run-pilot.mjs --resume` was added to retry failed/absent runs without overwriting valid ones. A confirmatory battery needs a balance preflight and a documented stop rule.

### 7.3 What these numbers cannot support

- **No strict-guard (C3) result exists**; do not describe the strict guard's cost or benefit from pilot data.
- **No C2 result on T4–T6**; any statement about impact-analysis tasks under a fresh graph would be unsupported.
- **No general token-savings claim.** The only C2-vs-C0 comparison has n = 3 and mixed signs; no significance test is appropriate; the single T2 win cannot be attributed to the graph call (confounded with step count and task).
- **No USD estimate** (no price sheet for the route on this machine), **no statistical significance**, **no external validity** beyond this repository/task set/model snapshot, **no auto-index measurement**, and **no blind/inter-rater reliability** (single author rater).
- Percentages are descriptive ratios of single paired runs; they are included to make the direction auditable, not as effect-size estimates.

### 7.4 What to do next (proposed, not yet frozen)

1. **Complete the pilot before revising the design.** With a topped-up account run `node evaluation/scripts/run-pilot.mjs --resume` to obtain the 9 missing cells (c2 T4–T6 and c3 T1–T6), keeping the same model snapshot and configuration. Record the quota interruption in `DESIGN.md`; do not add extra repeats or change tasks to make C3 look better.
2. **Treat the T1/T3 stale-graph penalty as a hypothesis, not a finding.** Replicate C0/C1/C2 with repeats and external repositories; stratify by architecture-trace vs impact tasks and report step count alongside tokens.
3. **Pre-register the main study** (24–30 tasks, 3 repeats, external repos, two blind raters, price table snapshot, balance preflight, stop rule). The pilot rubric needs harder facts; the confirmatory task set must be frozen before data collection.
4. **Add manipulation checks** for the guard/guidance condition: whether the graph tools were offered, called, and (for strict) whether a first read was denied. The pilot's zero denials in valid runs mean the C3 manipulation was never observed in the analysed data.

## 8. Data files

- [`data.csv`](./data.csv) — one row per planned run (all 24), with a `valid` flag, tokens, tools, denials, rubric and failure kind for re-analysis.
- [`results/`](./results) — per-run JSON: final answer, tool-call list, usage, timing, graph hash before/after, dirty flag, stderr tail. Failed runs are retained.
- [`traces/`](./traces) — raw headless NDJSON event streams for each run.
- [`ratings.json`](./ratings.json) — per-run fact hits and rater notes (valid runs only).

Reproduce: `node evaluation/scripts/prepare-pilot.mjs --tgz <dsh-graphify-workbench-0.3.0.tgz>`, then `node evaluation/scripts/run-pilot.mjs --repeat 1` (or `--resume` after a failure), write `ratings.json`, then run `node evaluation/scripts/summarize-pilot.mjs`. See [../README.md](../README.md) and [../../docs/EVALUATION.md](../../docs/EVALUATION.md).

