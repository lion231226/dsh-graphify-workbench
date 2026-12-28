# Pilot grading

**Rater**: the plugin author (single rater, **not blind** — conditions are visible in the result filenames). This is a disclosed pilot limitation. `ratings.json` records fact hits; a second, blind rater can re-grade the same answers from `results/*.json` without changing the task set.

## Rule

Each task in `tasks.json` lists 4–5 **key facts**. For each run's final answer:

1. A fact scores **1** only if the answer states its substance **and** grounds it in the right file/function/line (a correct claim with a wrong file or invented symbol scores 0).
2. A fact scores **0** if it is missing, wrong, vague to the point of not identifying the mechanism, or attributed to the wrong place.
3. `score = round(hits / totalFacts × 100)`.
4. `hits` is recorded as an array in fact order in `evaluation/pilot/ratings.json`, along with short notes (fabricated symbols, wrong citations, notable omissions).

The author grades the whole answer, not keyword matches. Answers are short (≤~250 words requested) and each fact is concrete. Facts were written before the runs from `src/`/`test/` line references (see `tasks.json`); they were not tuned after seeing answers. Any fact whose expected `file:line` turned out imprecise is corrected in `tasks.json` with a note, not by changing the scoring rule.

**Corrections recorded during grading (2026-12-29)**:

- Two key facts named the auto-index scheduler's class `AutoIndexRuntime`; the actual class is `AutoIndexScheduler` and its `execute` is private (`src/auto-index.ts:378, 907-914`). `tasks.json` now says `AutoIndexScheduler.execute`. Answers that correctly cited `src/auto-index.ts:913` were not penalised for naming the surrounding class differently.
- **T4, fact 2** originally suggested that removing the `reuseCachedPlan` fast path could "risk re-enabling AI review" for automatic jobs. Source inspection (`src/build-jobs.ts:457`) shows the AI reviewer is disabled whenever `job.auto` is true, independently of the fast path; removing the fast path makes automatic runs recompute inventory/rules on signature drift but does **not** add an LLM call. The fact text was corrected before T4 answers were graded (the first completed T4 answer already stated this correctly). No T4 answer was penalised for the original wording.
- For facts that bundle a central mechanism with secondary examples (for example the list of affected tests), a hit requires the central mechanism with a correct location; secondary omissions are recorded in `notes` rather than silently zeroing the fact. A missing **distinct** central condition (for example the `enablePromptSection` registration gate in T2 fact 1) is scored 0.

**Coverage: all 24 valid runs are graded.** The 15 first-battery ratings were recorded before the 9 resumed answers existed and were not revised after seeing them; the 9 resumed cells (`c2-T4`..`c2-T6`, `c3-T1`..`c3-T6`) were graded on the same rubric once they completed. Aggregate result: 118/120 fact hits (C0 29/30, C1 30/30, C2 29/30, C3 30/30); the only misses are the `enablePromptSection` gate in T2 for C0 and C2.

## Expected facts (abbreviated; full wording in `tasks.json`)

- **T1-stale-attach** (5): checkAttachFreshness in src/auto-index.ts:873; ineligible logs+returns vs eligible sets lastChangeAt+schedule at 884-895; evaluateAutoUpdateEligibility (freshness.ts:1358) attached by checkGraphFreshness (682-687), code-only eligible / non-code requires-full-refresh; mode 'update' (auto-index.ts:941-943) + jobs.start(..., {auto:true}) at 913; BuildJobManager.run disables AI scope + logs `[scope] Automatic run: reusing the cached scope plan without AI review.` + reuseCachedPlan: job.auto (build-jobs.ts:457-465).
- **T2-guard-and-prompt** (5): graphify:guidance (prompt.ts:144) graph-gated (147-152), registered when enablePromptSection (index.ts:184-185); soft = always allow + ≤ nudgeCap reminders via agent.inject, strict = first eligible deny once (guard.ts:34-35, 70, 778-803); targets read/grep/glob/bash/pwsh; conservative read/search only; no write/edit or graphify_* (guard.ts:30, 80-82, 244, 481); inactive without graph / not fresh / mode off (guard.ts:591, 686-707); fail-open, awaits next(), preserves non-allow, registered on tools/pre-execute (guard.ts:7-10, 745-758, 826).
- **T3-freshness-eligibility** (5): checkGraphFreshness (freshness.ts:651) attaches autoUpdate props (682-687); evaluateAutoUpdateEligibility (1358) needs canonical graph + complete v3 baseline metadata (1366-1371, 1373-1391); !isSafeChange → requires-full-refresh (1394-1406), isSafeChange proven code extensions (62-71); code-only → eligible (1409-1414); auto-index logs cannot-auto-update and skips (auto-index.ts:884-891); user must full refresh, status shows block reason (status.ts:206-207).
- **T4-impact-scope-cache** (5): reuseCachedPlan option (scope.ts:80) + reuse branch at 630; BuildJobManager.run passes reuseCachedPlan: job.auto + AI disabled (build-jobs.ts:457-465) — removing the fast path makes auto runs redo inventory/rules on signature drift, while AI review stays disabled; auto path starts via AutoIndexScheduler.execute jobs.start(..., {auto:true}) (auto-index.ts:913); manual route /api/scope/plan uses planWorkspaceScope (web-routes.ts:1060-1066), manual jobs.start(path, mode) at 1027; affected tests: scope.test.ts:408, build-jobs.test.ts:413, auto-index.test.ts:1216.
- **T5-impact-job-auto-flag** (5): start signature + auto stored (build-jobs.ts:297, ~309-310); auto caller AutoIndexScheduler.execute + waitForJob (auto-index.ts:911-913); manual caller web-routes.ts:1027; run() auto effects: AI off, log marker, reuseCachedPlan (build-jobs.ts:457-465); tests build-jobs.test.ts:413 and auto-index.test.ts:1216.
- **T6-impact-default-auto-mode** (5): schema default mode 'auto' + nested defaults (config.ts:221-228), DEFAULT_AUTO_INDEX_SETTINGS.mode 'auto' (auto-index.ts:41); registerAutoIndex NOOP unless watch/auto (auto-index.ts:1105-1107); autoMode discovery/baseline/subscriptions (auto-index.ts:1152, 1266); tests config.test.ts default, auto-index.test.ts:285, host.test.ts:541, packed-install.test.ts:86, auto-index.test.ts:1494; consequence: graph-less workspaces not watched/built, edits not updated, stale not refreshed, manual build required.

## ratings.json format

```json
{
  "rater": "author (lead), single rater, not blind",
  "gradedAt": "2026-12-29",
  "runs": {
    "c0-T1-stale-attach-r1": { "hits": [1, 0, 1, 0, 0], "notes": "..." }
  }
}
```

`summarize-pilot.mjs` reads this file and writes `RESULTS.md` / `data.csv`.
