# Pilot results — automatic fresh graphs and a read-first guard (6 tasks × 4 conditions × 1 run)

> **Pilot / exploratory only — complete as planned (24/24), not confirmatory.** This report is a harness validation and a first balanced paired observation, not a confirmatory study: 6 author-written tasks on the plugin repository itself, a single non-blind author rater, one repeat, no pre-registration, and no USD pricing. **All 24 of 24 planned runs are valid.** The first battery stopped after 15 runs when the DeepSeek account returned `ACCOUNT_QUOTA: Insufficient Balance`; after a top-up, the 9 failed cells (`c2-T4`..`c2-T6`, `c3-T1`..`c3-T6`) were resumed with `run-pilot.mjs --resume` and completed, without overwriting the 15 earlier runs (history in DESIGN.md §8; the 9 resumed results were produced later the same day with the same model/configuration). Every percentage here is a descriptive median over 6 paired tasks (one run per task/condition) and must not be quoted as a general “X% token savings” claim. The confirmatory protocol is [docs/EVALUATION.md](../../docs/EVALUATION.md); actual pilot setup and deviations are in [DESIGN.md](./DESIGN.md); grading is in [GRADING.md](./GRADING.md).

- Rater: author (lead), single rater, not blind
- Date: 2026-12-29 (Asia/Shanghai); model: `deepseek-account/deepseek-flash` (account route, snapshot of 2026-12-29)
- Repository: `lion231226/dsh-graphify-workbench`; head `3d327e2` (fresh graph 2,168 nodes / 4,561 edges / 131 communities); stale base `c694741` (stale graph 2,043 nodes / 4,308 edges / 122 communities)
- Planned runs: 24 (6 tasks × 4 conditions × 1). Completed and valid: 24. Failed/incomplete: 0. Per-condition valid task count: c0=6/6, c1=6/6, c2=6/6, c3=6/6.
- Auto-index was frozen `off` in every condition; the harness prepared and verified each graph before the run; no valid run modified `graph.json` or left the workspace dirty. The 15 first-battery runs and the 9 resumed runs used the same released plugin build, profiles, prompts and model snapshot.
- Token accounting: `totalTokens` is the sum of DSH `status`/`step_end` usage fields `inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens`. `inputTokens` is uncached prompt input; `cacheReadTokens` is cache-hit prompt input; `cacheWriteTokens` was 0 in every completed pilot run. No dollar price is assigned.

## 1. Conditions

| Condition | Graph in workspace | Plugin / guidance / guard | Valid runs |
| --- | --- | --- | ---: |
| **C0 — no graph** | none | plugin/tools/guidance disabled (no Graphify surface) | 6/6 |
| **C1 — stale graph** | v0.2.2 graph at `c694741` (stale relative to `3d327e2`) | v0.3.0 plugin; `soft` guard; guidance gated on graph presence (graph is stale → guard inactive) | 6/6 |
| **C2 — fresh graph + soft guard** | v0.3.0 graph at `3d327e2` (fresh) | v0.3.0 plugin; `soft` guard (≤3 reminders, never blocks) | 6/6 |
| **C3 — fresh graph + strict guard** | v0.3.0 graph at `3d327e2` (fresh) | v0.3.0 plugin; `strict` guard (first eligible read denied once, then allowed) | 6/6 |

All conditions ran headless with the same prompt template, cwd = the condition workspace, `--permission-mode workspace-write --approval-policy never`, and the same model. C0 had the plugin removed from the profile. C1–C3 ran the released plugin `dsh-graphify-workbench@0.3.0` with `toolMode: full`, `enablePromptSection: true`, freshness `warn`, `guard.mode` soft (C1, C2) or strict (C3), and `autoIndex.mode: "off"`.

## 2. Per-run detail (all 24 runs valid)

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
| c2 | T4-impact-scope-cache | F2-impact | 26.1 | 5 | 11,815 | 103,296 | 2,706 | 117,817 | 12 | 1 | 0 | 5/5 | 100 |
| c2 | T5-impact-job-auto-flag | F2-impact | 20.9 | 6 | 16,284 | 120,704 | 2,078 | 139,066 | 15 | 1 | 0 | 5/5 | 100 |
| c2 | T6-impact-default-auto-mode | F2-impact | 21.5 | 7 | 40,874 | 244,736 | 4,018 | 289,628 | 25 | 0 | 0 | 5/5 | 100 |
| c3 | T1-stale-attach | F1-architecture | 23.7 | 8 | 34,539 | 216,576 | 3,624 | 254,739 | 15 | 2 | 1 | 5/5 | 100 |
| c3 | T2-guard-and-prompt | F1-architecture | 16.8 | 5 | 25,395 | 133,632 | 2,050 | 161,077 | 8 | 1 | 1 | 5/5 | 100 |
| c3 | T3-freshness-eligibility | F1-architecture | 19.1 | 7 | 22,006 | 157,312 | 2,191 | 181,509 | 12 | 1 | 1 | 5/5 | 100 |
| c3 | T4-impact-scope-cache | F2-impact | 24.5 | 10 | 38,175 | 304,000 | 3,125 | 345,300 | 18 | 3 | 1 | 5/5 | 100 |
| c3 | T5-impact-job-auto-flag | F2-impact | 28.7 | 11 | 18,682 | 261,632 | 4,026 | 284,340 | 20 | 3 | 1 | 5/5 | 100 |
| c3 | T6-impact-default-auto-mode | F2-impact | 28.2 | 9 | 34,268 | 285,952 | 5,544 | 325,764 | 28 | 0 | 1 | 5/5 | 100 |

## 3. Failures and resume history

**No failed runs remain in the final dataset.** The first battery (2026-12-29, 02:34–02:42 Asia/Shanghai) completed 15 runs (C0, C1, C2 T1–T3) and then failed 9 runs with `ACCOUNT_QUOTA: Insufficient Balance` (`c2-T4`..`c2-T6`, `c3-T1`..`c3-T6`). After the account was topped up, `node evaluation/scripts/run-pilot.mjs --resume` re-ran exactly those 9 cells (02:52–02:56) and all completed with `exitCode: 0`; the 15 earlier result files were skipped and left unchanged. Those 9 historical failures are therefore not in `results/` as failures; they are recorded here, in [DESIGN.md](./DESIGN.md) §8 and in the `interpretation.md` provenance note. No tokens from failed attempts are included in the tables.

## 4. Per-condition summary (median (min–max) over the 6 tasks)

| Condition | n | Uncached input | Cache read | Output | Total tokens | Steps | Tool calls | graphify calls | Source reads/searches | Guard denials | Duration (s) | Rubric score |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **c0** | 6 | 30,940 (20,228–45,429) | 169,088 (103,936–194,816) | 2,569 (1,353–3,794) | 201,170 (129,292–230,129) | 8 (5–8) | 16 (7–21) | 0 (0–0) | 16 (7–21) | 0 (0–0) | 24.0 (21.8–26.6) | 100.0 (80–100) |
| **c1** | 6 | 29,802 (19,479–34,718) | 168,768 (107,520–412,032) | 2,438 (1,348–3,789) | 198,107 (137,512–445,207) | 7 (4–12) | 16 (6–22) | 0 (0–0) | 16 (6–22) | 0 (0–0) | 27.4 (18.5–36.4) | 100.0 (100–100) |
| **c2** | 6 | 21,244 (11,815–40,874) | 148,992 (48,768–244,736) | 2,392 (1,295–4,018) | 174,643 (67,104–289,628) | 6 (3–9) | 14 (5–25) | 1 (0–1) | 13 (4–25) | 0 (0–0) | 22.7 (20.1–31.4) | 100.0 (80–100) |
| **c3** | 6 | 29,832 (18,682–38,175) | 239,104 (133,632–304,000) | 3,375 (2,050–5,544) | 269,540 (161,077–345,300) | 9 (5–11) | 17 (8–28) | 2 (0–3) | 13 (6–27) | 1 (1–1) | 24.1 (16.8–28.7) | 100.0 (100–100) |

All four conditions cover the same 6 tasks with one run each; the per-condition distributions below are comparable in design, though still n=6. **Sum of total tokens across the six tasks:** C0 1,126,524, C1 1,569,313, C2 1,092,580, C3 1,552,729. Paired statistics are in §5.

## 5. Paired contrasts (only tasks where both conditions have a valid run)

For each task the difference (later condition − earlier condition) is computed; the table gives the number of paired tasks n, the median of those differences, and how many tasks are lower / higher / equal. Negative means the later condition used less. **All groups have n=6; descriptive only, no significance inference.**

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
| C2 − C0 (fresh graph + soft vs no graph) | totalTokens | 6 | +2,974 | 3/3/0 |
| C2 − C0 (fresh graph + soft vs no graph) | inputTokens | 6 | -5,561 | 5/1/0 |
| C2 − C0 (fresh graph + soft vs no graph) | cacheReadTokens | 6 | +6,272 | 3/3/0 |
| C2 − C0 (fresh graph + soft vs no graph) | outputTokens | 6 | -82 | 4/2/0 |
| C2 − C0 (fresh graph + soft vs no graph) | toolCalls | 6 | -0 | 3/3/0 |
| C2 − C0 (fresh graph + soft vs no graph) | graphifyCalls | 6 | +1 | 0/4/2 |
| C2 − C0 (fresh graph + soft vs no graph) | sourceReads | 6 | -1 | 3/1/2 |
| C2 − C0 (fresh graph + soft vs no graph) | durationS | 6 | -0.7 | 5/1/0 |
| C2 − C0 (fresh graph + soft vs no graph) | rubricScore | 6 | 0.0 | 0/0/6 |
| C2 − C1 (fresh vs stale graph) | totalTokens | 6 | -52,133 | 5/1/0 |
| C2 − C1 (fresh vs stale graph) | inputTokens | 6 | -4,657 | 5/1/0 |
| C2 − C1 (fresh vs stale graph) | cacheReadTokens | 6 | -42,496 | 5/1/0 |
| C2 − C1 (fresh vs stale graph) | outputTokens | 6 | +75 | 2/4/0 |
| C2 − C1 (fresh vs stale graph) | toolCalls | 6 | -0 | 3/2/1 |
| C2 − C1 (fresh vs stale graph) | graphifyCalls | 6 | +1 | 0/4/2 |
| C2 − C1 (fresh vs stale graph) | sourceReads | 6 | -1 | 4/2/0 |
| C2 − C1 (fresh vs stale graph) | durationS | 6 | +0.0 | 3/3/0 |
| C2 − C1 (fresh vs stale graph) | rubricScore | 6 | 0.0 | 1/0/5 |
| C3 − C2 (strict vs soft guard) | totalTokens | 6 | +65,055 | 2/4/0 |
| C3 − C2 (strict vs soft guard) | inputTokens | 6 | +5,376 | 2/4/0 |
| C3 − C2 (strict vs soft guard) | cacheReadTokens | 6 | +63,040 | 2/4/0 |
| C3 − C2 (strict vs soft guard) | outputTokens | 6 | +587 | 0/6/0 |
| C3 − C2 (strict vs soft guard) | toolCalls | 6 | +3 | 1/5/0 |
| C3 − C2 (strict vs soft guard) | graphifyCalls | 6 | +1 | 0/4/2 |
| C3 − C2 (strict vs soft guard) | sourceReads | 6 | +2 | 1/4/1 |
| C3 − C2 (strict vs soft guard) | durationS | 6 | -1.3 | 4/2/0 |
| C3 − C2 (strict vs soft guard) | rubricScore | 6 | 0.0 | 0/1/5 |

## 6. Per-task matrix (total tokens / rubric by condition)

All 24 cells are valid. Rubric is the author-graded fact-hit percentage (see GRADING.md).

| Task | Family | c0 total tokens | c1 total tokens | c2 total tokens | c3 total tokens | c0 rubric | c1 rubric | c2 rubric | c3 rubric |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| T1-stale-attach | F1-architecture | 230,129 | 445,207 | 268,746 | 254,739 | 5/5 (100) | 5/5 (100) | 5/5 (100) | 5/5 (100) |
| T2-guard-and-prompt | F1-architecture | 150,718 | 137,512 | 67,104 | 161,077 | 4/5 (80) | 5/5 (100) | 4/5 (80) | 5/5 (100) |
| T3-freshness-eligibility | F1-architecture | 214,046 | 442,196 | 210,219 | 181,509 | 5/5 (100) | 5/5 (100) | 5/5 (100) | 5/5 (100) |
| T4-impact-scope-cache | F2-impact | 193,418 | 151,675 | 117,817 | 345,300 | 5/5 (100) | 5/5 (100) | 5/5 (100) | 5/5 (100) |
| T5-impact-job-auto-flag | F2-impact | 129,292 | 148,185 | 139,066 | 284,340 | 5/5 (100) | 5/5 (100) | 5/5 (100) | 5/5 (100) |
| T6-impact-default-auto-mode | F2-impact | 208,921 | 244,538 | 289,628 | 325,764 | 5/5 (100) | 5/5 (100) | 5/5 (100) | 5/5 (100) |

## 7. Interpretation (pilot only)

> The numbers above are generated by `summarize-pilot.mjs`; the interpretation below is written by the author and is constrained by the pilot limitations in [DESIGN.md](./DESIGN.md).

### 7.1 What was run

- **24/24 planned runs are valid**: 6 author-written tasks × 4 conditions × 1 run, all on `lion231226/dsh-graphify-workbench` at head `3d327e2` (fresh graph 2,168 nodes / 4,561 edges; stale base `c694741` 2,043 nodes / 4,308 edges), model `deepseek-account/deepseek-flash`, one fresh headless session per cell. Auto-index was frozen `off` in every condition; graphs were prepared and freshness-verified by the harness; no valid run modified `graph.json` or left the workspace dirty.
- **Provenance**: the first battery ran 15 cells (C0, C1, C2 T1–T3) and then failed 9 cells with `ACCOUNT_QUOTA: Insufficient Balance` (`c2-T4`..`c2-T6`, `c3-T1`..`c3-T6`). After the account was topped up, `run-pilot.mjs --resume` re-ran exactly those 9 cells with the same released plugin build, profiles, prompts and model snapshot; the 15 earlier results were skipped and left unchanged. The 9 later cells were run on the same day, about ten minutes after the first battery. No cell was run more than once, and no result was selected or discarded on the basis of its outcome.
- **Limits that apply to everything below**: n = 6 tasks, **one run per task/condition** (no within-cell variance estimate), one repository (the plugin's own), one model snapshot, fixed condition order (C0→C3) and fixed task order (T1→T6), a single **non-blind author rater**, no pre-registration, no USD pricing. All numbers are descriptive; no significance test is reported.

### 7.2 Observations (descriptive; n = 6 paired tasks, one run each)

1. **Fresh graph + soft guard vs no graph (C2 − C0): no reliable token saving; large task-to-task swings.** Per-task total-token changes: T1 **+16.8%**, T2 **−55.5%**, T3 **−1.8%**, T4 **−39.1%**, T5 **+7.6%**, T6 **+38.6%** (3 tasks lower, 3 higher; median difference **+2,974 tokens**). Summed over the six tasks, C2 is 1,092,580 vs C0 1,126,524 (−3.0%), which hides offsetting wins and losses. C2 trended toward fewer uncached input tokens (median −5,561; 5/6 lower), fewer steps (median 6 vs 8) and slightly fewer tool calls (14 vs 16), but cache-read tokens were not lower (median +6,272; 3/3), so the net total is a wash. Graph usage was modest: 4 `graphify_*` calls across six runs, in T1, T2, T4 and T5 (none in T3 and T6); source reads/searches remained the bulk of tool use (median 13 vs 16). Quality was identical in aggregate: both C0 and C2 scored 29/30 fact hits (both missed the `enablePromptSection` gate in T2). **The pilot does not support “a fresh graph saves X% tokens vs no graph”.**
2. **Fresh vs stale graph (C2 − C1): the clearest token gap; C2 lower on 5 of 6 tasks.** Per-task: T1 **−39.6%**, T2 **−51.2%**, T3 **−52.5%**, T4 **−22.3%**, T5 **−6.2%**, T6 **+18.4%**; median **−52,133 tokens**, 5 lower / 1 higher; sum −30.4% (1,569,313 → 1,092,580). The gap is carried by cache-read tokens (median −42,496; 5/6 lower), i.e. by how many times the growing conversation is re-read. In C1, T1 and T3 cost roughly **2× C0** (+93.5% and +106.6%), while T2 and T4 were cheaper than C0 (−8.8%, −21.6%): the stale-graph condition is not uniformly expensive, but it was clearly worse than a fresh graph on this task set. Notably, **C1 made zero `graphify_*` calls in all six runs**, so the extra cost cannot be explained by queries against the stale graph; candidate explanations are the stale-graph prompt condition, task difficulty, or single-run model variance, which this design cannot separate. Quality: C1 30/30 vs C2 29/30 (C2's miss was the T2 registration gate). The stale state did not buy accuracy.
3. **Strict guard vs soft guard (C3 − C2): strict cost more overall and did not improve quality; the denial is one-shot.** C3 had exactly **one guard denial in every run** (T1 grep, T2 glob, T3 grep, T4 grep, T5 grep, T6 grep), confirming the first-read interception fired 6/6; C0/C1/C2 had zero denials. Per-task total changes: T1 **−5.2%**, T2 **+140.0%**, T3 **−13.7%**, T4 **+193.1%**, T5 **+104.5%**, T6 **+12.5%**; median **+65,055 tokens**, 4 higher / 2 lower; sum +42.1% (1,092,580 → 1,552,729). C3 also has higher medians for steps (9 vs 6), tool calls (17 vs 14), `graphify_*` calls (10 total vs 4) and output tokens (3,375 vs 2,392); cache-read tokens (median 239,104 vs 148,992) again drive the difference. The mechanism is visible in the traces: after the first denial, five of six C3 runs called `graphify_status`/`graphify_query_graph`/`graphify_lookup` (T1 2, T2 1, T3 1, T4 3, T5 3 graph calls), while **T6 made zero graph calls** after its first denial and simply continued with grep/read. That is consistent with the design: strict mode denies only the first eligible call once per session and allows everything after, so it does not enforce graph-first behavior beyond that first block. Quality was at ceiling in both conditions (C3 30/30, C2 29/30), so the extra tokens bought no measurable accuracy gain here. Strict was slightly cheaper on T1/T3 but 1.1–2.9× C2 on T2/T4/T5/T6; n = 1 per cell, so the task pattern is a hypothesis, not a finding.
4. **Stale graph vs no graph (C1 − C0), for completeness.** 4 of 6 tasks higher (T1 +93.5%, T3 +106.6%, T5 +14.6%, T6 +17.0%), 2 lower (T2 −8.8%, T4 −21.6%); median **+27,255 tokens**; sum +39.3%. Cache-read tokens drive it (median +25,984). C1 scored 30/30 vs C0 29/30 (the T2 `enablePromptSection` miss) — no meaningful quality difference. As noted in point 2, C1 never called graph tools.

### 7.3 Quality, manipulation checks and token composition

- **The rubric is at ceiling and does not separate conditions.** 118/120 fact hits across the 24 runs: C0 29/30, C1 30/30, C2 29/30, C3 30/30. The **only** miss is the `enablePromptSection` registration gate in T2, missed by C0 and C2. Condition rubric medians are 100 in all four conditions. T1 and T3 were fully answered in every condition; T2 was 4/5 in C0 and C2 and 5/5 elsewhere; T4–T6 (impact) were fully answered in every condition. This pilot rubric is too easy for this model on this repository; it cannot show whether the guard or graph improves correctness, and confirmatory work needs harder/distinguishing facts plus blind dual grading. No fabricated files or symbols were found in the graded answers; two answers named the scheduler's class differently (`AutoIndexer` in c1-T4, `AutoIndex/execute` in c2-T4; the real class is `AutoIndexScheduler`, whose private `execute` is at `src/auto-index.ts:907-914`) — both cited line 913 correctly and the rubric itself originally misnamed the class (corrected in `GRADING.md`).
- **Manipulation checks pass for what was manipulated.** C0 (no plugin) and C1 (stale graph: guard inactive) had 0 `graphify_*` calls and 0 denials in every run. C2 (soft) had 0 denials in every run and used graph tools in 4 of 6 runs. C3 (strict) had exactly 1 denial per run (6/6) and used graph tools in 5 of 6 runs. Soft mode never blocks; strict mode blocks only the first eligible read/search once. C2's soft reminders are injected through `agent.inject` and are not counted as denials; their presence is not independently verified in this report.
- **Token composition**: cache-read prompt input was **69.0%–92.5%** of total tokens in every run (condition medians: C0 84.1%, C1 85.5%, C2 85.7%, C3 87.3%); uncached input medians were 21.2k–30.9k, output medians 2.4k–3.4k, cache-write 0. Total-token differences are therefore mostly differences in the number of steps (each step re-reads the cached prefix) and prompt size, not in answer length. This is why the report keeps uncached input, cache read and output separate; `totalTokens` here is **not** a dollar cost.
- **Duration** medians were C0 24.0 s, C1 27.4 s, C2 22.7 s, C3 24.1 s; wall time is noisy at n = 6 and is not a primary endpoint. C3 vs C2 median duration difference is −1.3 s even though tokens are higher.

### 7.4 What these numbers can and cannot support

**Can (for this repository, task set, model snapshot and one run per cell):** that the evaluation harness captures per-step usage, tool calls, guard denials and answers end-to-end; that the four conditions differed as intended (fresh vs stale graph; soft never denies; strict denies the first eligible read once); that **the stale-graph condition cost more total tokens than the fresh-graph condition on 5/6 tasks (median −52,133 for fresh − stale; sum −30.4%)** without a quality advantage; that **the strict guard cost more than soft on 4/6 tasks (median +65,055; sum +42.1%)** with a one-shot denial and no measurable quality gain on this ceiling rubric; and that **fresh + soft vs no graph showed no consistent token saving (median +2,974; 3 tasks each way; sum −3.0%)**.

**Cannot:** claim statistical significance, a general “X% token savings”, or a USD estimate (no price sheet for this route; one run per cell; fixed order; n = 6; one author rater, not blind); separate condition effects from model/run variance or order effects; generalize beyond this repository, task set, day and `deepseek-flash` snapshot; claim an automatic-indexing or build/update-amortisation result (auto-index was frozen off); claim a correctness effect (rubric at ceiling); claim that strict guarding always costs more (it was cheaper on 2/6 tasks here) or that it improves quality (no gain observed); claim inter-rater reliability. The pilot is **exploratory** and its percentages are single-run descriptive ratios, not effect-size estimates.

### 7.5 Next steps (proposed, not yet frozen)

1. **Freeze this pilot as-is.** It is now complete as designed (24/24); do not add repeats or swap tasks to make any condition look better. Every result file, including the nine resumed cells, is retained.
2. **Pre-register the confirmatory study** (24–30 tasks, 3 repetitions, external repositories, counterbalanced/randomised condition order, two blind raters, a pinned price-table snapshot, a balance preflight and a documented stop rule). The pilot rubric must be made harder; the ceiling here means correctness effects are untested. Report task family (architecture-trace vs impact), step count and graph-tool usage alongside tokens, and pre-specify how the stale-graph and strict-guard conditions are expected to affect them.
3. **Treat the task-level patterns as hypotheses:** C1's 2× cost on T1/T3 (with zero graph calls), C3's +140%/+193%/+104% cost on T2/T4/T5, and C2's large win on T2 and loss on T6 all need repeats on external repositories before any mechanism claim. In particular, the fact that C3 T6 continued without any graph call after its one denial should be checked against whether strict mode is intended to be a one-shot nudge or a sustained graph-first gate.
4. **Decide the main-study parameters** in `docs/EVALUATION.md` §13 (budget/model, scale, raters, carrier, timeline) and the arXiv endorsement/author path in `docs/PAPER-PLAN.md`. No confirmatory result exists yet; no arXiv submission has been made.

## 8. Data files

- [`data.csv`](./data.csv) — one row per planned run (all 24), with a `valid` flag, tokens, tools, denials, rubric and failure kind for re-analysis (all rows are valid here; the failure columns remain for future batteries).
- [`results/`](./results) — per-run JSON: final answer, tool-call list, usage, timing, graph hash before/after, dirty flag, stderr tail.
- [`traces/`](./traces) — raw headless NDJSON event streams for each run.
- [`ratings.json`](./ratings.json) — per-run fact hits and rater notes (all 24 runs).

Reproduce: `node evaluation/scripts/prepare-pilot.mjs --tgz <dsh-graphify-workbench-0.3.0.tgz>`, then `node evaluation/scripts/run-pilot.mjs --repeat 1` (or `--resume` after a failure), write `ratings.json`, then run `node evaluation/scripts/summarize-pilot.mjs`. See [../README.md](../README.md) and [../../docs/EVALUATION.md](../../docs/EVALUATION.md).

