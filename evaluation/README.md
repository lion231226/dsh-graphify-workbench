# Evaluation workspace

This directory holds the **measured** side of the project. The full protocol is [docs/EVALUATION.md](../docs/EVALUATION.md) (pre-registration draft: conditions, task families, cache-aware metrics, power/analysis plan, threats). The publication plan is [docs/PAPER-PLAN.md](../docs/PAPER-PLAN.md).

## Status (2026-12-29, round 2)

| Item | State |
| --- | --- |
| Protocol (`docs/EVALUATION.md`) | Draft written; **not pre-registered** on OSF/AsPredicted yet |
| Harness (`evaluation/scripts/`) | Working: `prepare-pilot.mjs`, `run-pilot.mjs`, `dsh-command.mjs`, `summarize-pilot.mjs` |
| **Pilot** (`evaluation/pilot/`) | **Complete as planned: 24 of 24 runs valid** — C0 6/6, C1 6/6, C2 6/6, C3 6/6. 6 tasks × 4 conditions × 1 run on the plugin repository itself (head `3d327e2`, stale base `c694741`). The first battery stopped after 15 runs with `ACCOUNT_QUOTA: Insufficient Balance`; after a top-up the 9 failed cells (`c2-T4`..`c2-T6`, `c3-T1`..`c3-T6`) were resumed with `--resume` and completed, leaving the 15 earlier results unchanged (history in DESIGN §8 / RESULTS §3). Results, grading and the report are in `evaluation/pilot/` |
| Pilot completion | **Done (24/24) as of 2026-12-29; pilot only.** No further cells are outstanding. The confirmatory study below has not started |
| Confirmatory main study (24–30 tasks, 3 repeats, external repos, pre-registered, blind dual grading) | **Not started** — needs budget/model/raters decisions (see protocol §13) |
| USD costs | Not computed for the pilot: the `deepseek-account/deepseek-flash` route exposes token usage but no per-token price sheet on this machine. Pilot reports token components only; **no dollar or percentage-savings headline is claimed** |

## Layout

```
evaluation/
  README.md                 this file
  scripts/
    prepare-pilot.mjs       isolated DSH_HOME + profiles c0..c3 + git-clone workspaces + graph/freshness setup
    run-pilot.mjs           runs one headless DSH session per (condition, task, repeat); records usage/tools/answer
    summarize-pilot.mjs     aggregates results + ratings into pilot tables (RESULTS.md / data.csv)
    dsh-command.mjs         resolves the DSH CLI launcher on Windows/Linux/macOS
  pilot/
    tasks.json              6 pilot tasks + 4–5 key facts each (ground truth written by reading source, not Graphify)
    DESIGN.md               pilot design, conditions, deviations from the main protocol, threats
    GRADING.md              scoring rules + how the author graded the answers
    ratings.json            per-run fact hits (single rater, not blind — disclosed)
    interpretation.md       author's pilot-only reading (included verbatim in RESULTS.md §7)
    RESULTS.md              generated tables + interpretation (only what the pilot can support)
    data.csv                generated flat table
    results/                one JSON per run (usage, steps, tool calls, answer, hashes); failed quota runs retained
    traces/                 raw NDJSON event streams from `dsh --json` (may contain file contents read by the agent)
```

## How the pilot runs (reproducible on this machine)

Prerequisites: Windows 11 + DSH Desktop 0.4.0-rc.1, `dsh` on PATH, Graphify CLI `0.9.133` on PATH, git, and the v0.3.0 release tarball (SHA-256 `4db4cbfb…994f`). The account provider credential is read from `~/.dsh/.credentials.yaml` and copied into an **isolated temporary `DSH_HOME`**; nothing credential-like is written into the repo.

```powershell
# 1. Fetch the evaluated plugin build (from the v0.3.0 GitHub Release)
gh release download v0.3.0 --repo lion231226/dsh-graphify-workbench `
  --pattern dsh-graphify-workbench-0.3.0.tgz --dir "$env:TEMP\gwb-eval-assets"

# 2. Create isolated profiles (gwb-eval-c0..c3), git-clone workspaces at head + v0.2.2 base,
#    build graphs (fresh at head; stale-by-copy at base), write plugin freshness metadata.
node evaluation/scripts/prepare-pilot.mjs --tgz "$env:TEMP\gwb-eval-assets\dsh-graphify-workbench-0.3.0.tgz"

# 3. Run the pilot (24 headless sessions, ~12–36 s each). Any subset: --conditions c0,c2 --tasks T1-stale-attach
node evaluation/scripts/run-pilot.mjs --repeat 1 --timeout-ms 240000
# After a failure (e.g. account quota), retry only the failed/absent cells:
node evaluation/scripts/run-pilot.mjs --repeat 1 --resume

# 4. Aggregate results and ratings
node evaluation/scripts/summarize-pilot.mjs
```

Notes:

- `prepare-pilot.mjs` and `run-pilot.mjs` work under `%TEMP%\gwb-eval-home` and `%TEMP%\gwb-eval-work` by default (`--home-dir`, `--work-dir` override). The isolated home contains a copy of the credential file; delete both temp directories after use.
- `run-pilot.mjs` backs up and restores the real `~/.dsh/graphify-workbench/auto-index-state.json` because the plugin's default baseline path resolves against the OS home, not `DSH_HOME`.
- `run-pilot.mjs` writes each result immediately after the run and restores the condition graph if a run modified it. `--resume` skips a run only when its existing result JSON has `exitCode: 0`, no timeout and a non-empty final answer; failed runs are retried. The 2026-12-29 battery initially had 9 quota failures; after the account was topped up, `--resume` completed exactly those 9 cells. The final dataset has no failed runs; the history and the excluded partial tokens are recorded in RESULTS.md §3 and DESIGN.md §8.
- The pilot **freezes `autoIndex.mode: "off"` in all graph conditions** so no background build can modify the graph or add files mid-run. Graphs are prepared and freshness-verified by the harness before each run. Auto-indexing itself is covered by the plugin's unit/integration tests and `verify/VERIFICATION-v0.3.0.md`, not by this agent-facing pilot.
- Condition profiles (isolated `DSH_HOME/profiles/`):
  - `gwb-eval-c0`: graphify plugin **not** installed; no graph → no prompt guidance, no graph tools, no guard.
  - `gwb-eval-c1`: graphify plugin `guard.mode: soft`, `autoIndex.mode: off`; workspace has the **stale v0.2.2 graph** copied beside v0.3.0 source. Freshness check reports `stale` and `autoUpdateEligible: false` (10 non-code files changed), so the guard is inactive and the prompt carries graph guidance pointing at a stale graph.
  - `gwb-eval-c2`: graphify plugin `guard.mode: soft`, `autoIndex.mode: off`; workspace has a **fresh v0.3.0 graph** (`checkGraphFreshness` = fresh, git HEAD + 0 changed files).
  - `gwb-eval-c3`: same fresh workspace, `guard.mode: strict` (first raw source read/search is denied once per session, then allowed).
- All conditions use `deepseek-account/deepseek-flash` via the account route (same route/model the desktop app uses) with the same task prompt, `--permission-mode workspace-write`, `--approval-policy never`, one fresh session per run.

## What this pilot is and is not

It **is** a real end-to-end validation of the measurement pipeline and a complete paired pilot on the author's 6 tasks (24/24 runs):

- It checks that the workspace states are actually different (fresh vs stale graph; C0 has no plugin surface) and that the guard manipulation fired (C3: one denial in each of 6 runs; C0/C1/C2: none), that token usage is captureable per step, and that tools/answers behave sanely.
- It yields preliminary observed token/tool/correctness differences on this repository and model snapshot for all four conditions. The main descriptive patterns are: C2 fresh < C1 stale on 5/6 tasks (median −52,133 tokens; sum −30.4%); C2 vs C0 no consistent saving (median +2,974; 3 tasks each way); C3 strict > C2 soft on 4/6 tasks (median +65,055; sum +42.1%); rubric at ceiling (118/120 fact hits). See RESULTS.md and interpretation.md for the full, constrained reading.

It is **not** the confirmatory study: 6 tasks on the plugin's own repository, one author-authored task set and one non-blind rater (the plugin author), one repeat, no pre-registration, no external repositories, no USD pricing. Results must be labelled **pilot / exploratory** and cannot support general claims such as “X% token savings”. See `pilot/DESIGN.md` and `pilot/RESULTS.md` for what is actually reported.
