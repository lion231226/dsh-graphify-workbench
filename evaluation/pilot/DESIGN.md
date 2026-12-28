# Pilot design (round 2) — 6 tasks × 4 conditions × 1 run

Status: **pilot / exploratory, complete as planned (24/24)**, run 2026-12-29 (Asia/Shanghai). This document records the actual pilot setup and every deviation from [docs/EVALUATION.md](../../docs/EVALUATION.md); it is not a pre-registration for the confirmatory study. **Outcome: all 24 planned runs are valid** (C0 6/6, C1 6/6, C2 6/6, C3 6/6). The first battery stopped after 15 runs when the DeepSeek account balance ran out (`ACCOUNT_QUOTA: Insufficient Balance`); after a top-up, the 9 failed cells were resumed with `run-pilot.mjs --resume` and completed, leaving the 15 earlier results unchanged (§8). See [RESULTS.md](./RESULTS.md) for the measured data and [interpretation.md](./interpretation.md) for the reading.

## 1. Purpose

The pilot tests the harness and gives a first paired signal on three questions the main study will test rigorously:

1. Does a fresh, auto-maintained graph + graph-gated guidance (C2) change **cache-aware token usage**, tool behaviour, and answer quality versus no graph (C0) on this repository/model?
2. Does a **stale frozen graph** (C1) hurt relative to a fresh one (C1 vs C2)?
3. Does a **strict first-read guard** (C3) change behaviour versus soft guidance (C2), and at what quality cost? (Explored at pilot level only; the confirmatory answer is still open.)

It is deliberately small: the output is a pilot report, not a confirmatory claim.

## 2. Repository and task set

- **Repository**: `lion231226/dsh-graphify-workbench` itself (MIT; TypeScript plugin). This is a self-evaluation and is disclosed as a threat; the main study must use external repositories.
- **Head**: `3d327e2` (v0.3.0 + docs). **Stale base**: `c694741` (v0.2.2 docs commit, before the v0.3.0 auto-index/auto-scope-reuse code). Workspaces are git clones at the given refs; graphs are built by Graphify `0.9.133`.
  - Fresh head graph: **2,168 nodes / 4,561 edges / 131 communities**.
  - Stale base graph: **2,043 nodes / 4,308 edges / 122 communities**; it predates `reuseCachedPlan`, `BuildJobManager.start({auto})`, `waitForJob` and the auto-index changes, so answers about v0.3.0 behaviour cannot be reliably grounded in it.
- **Tasks** (6; full text and key facts in `tasks.json`):
  - `T1-stale-attach` (F1 architecture): trace the stale-graph refresh path, eligibility, job mode, and the exact LLM-free log line.
  - `T2-guard-and-prompt` (F1 architecture): graph-gated guidance, soft vs strict guard, intercepted tools, when the guard is inactive.
  - `T3-freshness-eligibility` (F1 architecture): how freshness/staleness is decided, when auto-update is ineligible (non-code changes → full refresh), and what the user must do.
  - `T4-impact-scope-cache` (F2 impact): what depends on `planWorkspaceScope`'s `reuseCachedPlan` fast path (production callers + affected tests).
  - `T5-impact-job-auto-flag` (F2 impact): what depends on `BuildJobManager.start`'s `auto` option (callers, tests, observable LLM-free/log behaviour).
  - `T6-impact-default-auto-mode` (F2 impact): what changes if the default `autoIndex.mode` becomes `off` (defaults, tests, behaviour for graph-less workspaces).
- Ground truth (key facts) was written by reading `src/` and `test/` at `3d327e2`, **not** by querying Graphify. Each task has 4–5 key facts with `file:line` references (see `tasks.json`).

## 3. Conditions

All runs use the same prompt template, model, reasoning settings (route defaults), permission mode (`workspace-write`), approval policy (`never`), and one fresh headless session per run.

| Condition | Graph state | Graphify plugin | Guidance | Guard |
| --- | --- | --- | --- | --- |
| **C0** no graph | none | not installed in profile (`gwb-eval-c0`) | none (no prompt section, no graph tools) | none |
| **C1** stale graph | v0.2.2 graph copied beside v0.3.0 source; `checkGraphFreshness` = `stale`, `autoUpdateEligible` = `false` (10 non-code files changed) | installed (`gwb-eval-c1`) | graph-gated `graphify:guidance` section (auto-index off) | `soft` but **inactive** because graph is not fresh |
| **C2** fresh graph + soft | v0.3.0 graph built at head; freshness = `fresh` | installed (`gwb-eval-c2`) | same guidance section | `soft`, `nudgeCap: 3` (first read allowed; up to 3 injected reminders) |
| **C3** fresh graph + strict | same fresh workspace as C2 | installed (`gwb-eval-c3`) | same guidance section | `strict` (first eligible read/search denied once per session, then allowed) |

**Auto-index is frozen off in all three graph conditions** (`autoIndex.mode: "off"`) so a background build cannot change the graph or add `.graphifyignore` during an agent run. The harness verifies graph freshness before each run and hashes `graph.json` before/after (none of the 24 pilot runs modified it; the first smoke attempt did, which led to this freeze). Auto-indexing itself is covered by the plugin test suite and `verify/VERIFICATION-v0.3.0.md`, not by the agent-facing pilot. All graph conditions therefore share the same plugin prompt text; C1 vs C2 isolates freshness, C2 vs C3 isolates guard strictness.

## 4. Harness details (what actually ran)

- **Isolation**: dedicated `DSH_HOME` (`%TEMP%\gwb-eval-home`) with four headless profiles; `/api`/web disabled; user-level skills and other desktop plugins are not loaded, so prompts/tools are limited to DSH base + headless + graphify plugin. The account-provider credentials are copied from `~/.dsh/.credentials.yaml` into the isolated home (never committed); the user's real auto-index baseline is backed up and restored around each invocation.
- **Model/route**: `deepseek-account` / `deepseek-flash` (the account route used by DSH Desktop; model listing from `api.deepseek.com/models` reported 2 models). Model snapshot date: 2026-12-29. Temperature/reasoning effort: route defaults; no explicit setting.
- **Workspace setup**: `git clone` at head/base; `graphify update <absolute-root>` (matching the plugin's `runGraphifyBuild`); the plugin's own `writeGraphifyIndexMetadata` writes `.dsh-graphify-index.json` (v3, git HEAD + working-tree fingerprint + baseline); `.graphify_root` points at the condition workspace. Freshness verified with the installed plugin code: C1 stale, C2/C3 fresh, C0 no graph.
- **Prompt** (identical across conditions except the plugin's own prompt section/tools):
  > You are working in the repository at your current workspace. Answer the question using only evidence from this repository. Do not modify any files. Cite file paths and line numbers (path:line) for each key claim. If you are unsure, say so rather than guessing. Keep the final answer under 250 words. Question: …
- **Budget / stop**: one repeat per task/condition; process timeout 240 s; the task prompt asks for ≤250 words; no hard tool-call/token budget is enforced in the pilot. `reason.kind` records normal completion vs error; timed-out runs are counted as incomplete (no timeout occurred; the first battery had 9 account-quota failures that were later resumed — see §8).
- **Events captured**: `dsh --json` NDJSON stream; per model step `status.usage` (`inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `totalTokens`); `tool_call` / `tool_result` (tool name, short arguments, status, denial); `final.text`. Raw streams are in `traces/`; derived per-run JSON is in `results/`.

## 5. Metrics and scoring

- **Usage**: sum of per-step usage. `inputTokens` is the uncached input component; `cacheReadTokens` is cached prompt input; `cacheWriteTokens` (0 here); `outputTokens` includes visible + reasoning output under the provider's accounting; `totalTokens` = their sum. Pilot reports each component separately (no single “savings” composite).
- **Behaviour**: model steps, tool-call count, tool mix (graphify vs file/shell tools), guard denials (failed `tool_result` carrying the guard deny reason), wall time.
- **Correctness**: for each task, count how many of the pre-written key facts the final answer substantively states with correct file/symbol grounding; `score = hits / total facts × 100`. Partial credit is per fact. A fact that is stated but attributed to the wrong file/symbol does not count. Grading is by the author alone, not blind (disclosed); answers in `results/` can be regraded blindly by a second rater. Citation accuracy is spot-checked; fabricated symbols are recorded qualitatively.
- **USD/pricing**: not computed (no public per-token price sheet for the account route on this machine). No dollar claims; no “X% savings” headline. Tokens are reported as raw counts (`pilot` only).

## 6. Deviations from the main protocol (and why)

| Main protocol | Pilot | Reason |
| --- | --- | --- |
| 24–30 tasks, 3 reps, external repos, holdout | 6 self-authored tasks, 1 rep, own repo, no holdout | Time/budget/tooling for this exploratory round; enables full pipeline validation and quick feedback. |
| Pre-registration before main runs | No pre-registration; design + tasks + rubric frozen before the 24 runs and recorded in this repo | Pilot is not confirmatory; protocol changes are allowed and documented. |
| Independent ground truth via external toolchain | Author-written key facts from source/test reading | Architecture/impact tasks; ground truth is explicit and auditable; main study needs independent impact oracle. |
| Auto-index default on in all conditions | Frozen `off` in all graph conditions | Avoid background builds modifying graph/files during measurement; isolate freshness/guard. |
| Hard tool/token budget | 240 s timeout + prompt-level “≤250 words”; no hard tool cap | Harness has no per-run tool/token cap exposed yet; note for main study. |
| Two blind raters, α/κ | One author rater, not blind | No second rater available this round; results exploratory. |
| USD from pinned price sheet | Tokens only | Account route has no price sheet exposed; avoids inventing prices. |
| Counterbalanced/randomised order | Fixed c0→c1→c2→c3, task order T1→T6 | Cache/order confound possible; pilot only. |
| 3–5 repetitions for within-task variance | 1 rep | No variance estimate; cannot test significance robustly with n=6 tasks. |

## 7. What the pilot can/cannot support

**Can**: demonstrate that the harness works end-to-end; show observed per-task token/tool/quality patterns for all four conditions (6 tasks each); verify that the workspace states were as intended (no graph / stale graph / fresh graph) and that the guard manipulation fired (C3 had one denial in every run; C0/C1/C2 had none); surface operational pitfalls (root marker, `.graphifyignore`/auto-build interference, prompt/tool overhead, account-quota interruption and resume); motivate main-study design and power calculation. One strict-profile probe also confirmed the deny-then-allow sequence; it is not part of the 24-run data.

**Cannot**: claim statistically significant token savings or general superiority; estimate USD savings; separate model temperature/noise from condition effects; claim external validity beyond this repository and `deepseek-flash` on 2026-12-29; claim blind/inter-rater reliability; claim auto-index performance (not exercised here); claim that the strict guard always costs more (it was cheaper on 2 of 6 tasks here) or that it improves quality (the rubric is at ceiling). Any percentages quoted from pilot data are descriptive medians/ratios of 6 paired single runs, not confirmatory effects.

## 8. Execution outcome and deviations actually encountered (2026-12-29)

- **First battery: 15 valid, 9 quota failures.** The first battery (02:34–02:42 Asia/Shanghai) completed C0, C1 and C2 T1–T3 (15 runs). At `c2-T4` the account route returned `ACCOUNT_QUOTA: Insufficient Balance`; the 9 cells `c2-T4`..`c2-T6` and `c3-T1`..`c3-T6` failed immediately after the quota was exhausted (8 with zero completed steps and zero tokens, `c2-T4` with one completed step and 15,941 tokens). Those partial tokens are not included in the final tables.
- **Top-up and resume: all 24 valid.** After the account was topped up, `node evaluation/scripts/run-pilot.mjs --resume` was run against the same prepared environment (~02:52–02:56). It skipped the 15 existing valid results and re-ran exactly the 9 missing cells; all 9 completed with `exitCode: 0`. The final dataset is **24 valid / 0 failed** (C0 6/6, C1 6/6, C2 6/6, C3 6/6); the 15 earlier result files were left unchanged. The resumed results carry the same model, plugin build, profiles, prompts and conditions; their `startedAt`/`endedAt` timestamps in `results/` show the roughly ten-minute gap.
- **No valid run timed out, modified `graph.json`, or left the workspace dirty** (in either battery).
- **Resume note for reproducibility**: the 9 historical failures are no longer present as failed files; RESULTS.md §3 records the history. `run-pilot.mjs --resume` was added after the first battery; it skips a cell only when its existing result has `exitCode: 0`, no timeout and a non-empty final answer, and never deletes results.
- **Auto-index remained frozen off** in every run; the graph was prepared and freshness-verified by the harness. The pilot therefore does not measure automatic refresh latency or the auto-build path; those are covered by the test suite and `verify/VERIFICATION-v0.3.0.md`.
- **Harness sanity checks outside the battery** (not counted in RESULTS): after the root-marker fix and profile freeze, a strict-profile probe (`gwb-eval-c3`) had its first `read` denied with the guard's reason, then called `graphify_query_graph` and read successfully after; a `soft`-profile probe made no denial. These checks show the plugin surfaces were wired as intended; they are not outcome data because they used a scratch copy and a different prompt.
- **Manipulation in the 24-run data**: C3 (strict) recorded exactly one guard denial in each of its six runs; C0, C1 and C2 recorded zero. C3 used `graphify_*` tools in five of six runs (T6 made none after its single denial), C2 in four of six, C0 and C1 in none.
- **No pre-registration** was submitted; the pilot task set and rubric were frozen in this repository before the valid runs and the only post-run rubric edits are recorded in `GRADING.md` (a wrong scheduler class name in two key facts and the T4 `reuseCachedPlan` consequence wording). The T2 key fact set was not altered.
