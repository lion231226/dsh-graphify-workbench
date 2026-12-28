#!/usr/bin/env node
/**
 * Aggregate evaluation/pilot/results/*.json (+ ratings.json) into
 * evaluation/pilot/RESULTS.md and evaluation/pilot/data.csv.
 *
 * Pure descriptive statistics for the pilot (6 tasks x 4 conditions, 1 run).
 * Only runs that completed (exitCode 0, non-empty final answer, not timed out)
 * are summarised. Failed runs are listed separately and never treated as
 * zero-cost observations. No significance tests and no USD claims.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const pilotDir = path.resolve(here, '..', 'pilot')
const resultsDir = path.join(pilotDir, 'results')
const tasks = JSON.parse(fs.readFileSync(path.join(pilotDir, 'tasks.json'), 'utf8'))
const CONDITION_ORDER = ['c0', 'c1', 'c2', 'c3']
const CONDITION_LABEL = {
  c0: 'C0 — no graph',
  c1: 'C1 — stale graph',
  c2: 'C2 — fresh graph + soft guard',
  c3: 'C3 — fresh graph + strict guard',
}
const CONDITION_GRAPH = {
  c0: 'none',
  c1: 'v0.2.2 graph at `c694741` (stale relative to `3d327e2`)',
  c2: 'v0.3.0 graph at `3d327e2` (fresh)',
  c3: 'v0.3.0 graph at `3d327e2` (fresh)',
}
const CONDITION_PLUGIN = {
  c0: 'plugin/tools/guidance disabled (no Graphify surface)',
  c1: 'v0.3.0 plugin; `soft` guard; guidance gated on graph presence (graph is stale → guard inactive)',
  c2: 'v0.3.0 plugin; `soft` guard (≤3 reminders, never blocks)',
  c3: 'v0.3.0 plugin; `strict` guard (first eligible read denied once, then allowed)',
}

const ratingsPath = path.join(pilotDir, 'ratings.json')
let ratings = { runs: {} }
if (fs.existsSync(ratingsPath)) {
  ratings = JSON.parse(fs.readFileSync(ratingsPath, 'utf8'))
}

function isValid(r) {
  return r && r.exitCode === 0 && r.timedOut !== true && String(r.finalAnswer || '').trim().length > 0
}
function failureKind(r) {
  const s = String(r.stderrTail || '')
  if (/ACCOUNT_QUOTA|Insufficient Balance/i.test(s)) return 'account quota / insufficient balance'
  if (r.timedOut) return 'timeout'
  return r.exitCode === 0 ? 'empty answer' : `exit ${r.exitCode}`
}

const allRuns = fs
  .readdirSync(resultsDir)
  .filter((f) => f.endsWith('.json') && f !== 'summary.json')
  .map((f) => JSON.parse(fs.readFileSync(path.join(resultsDir, f), 'utf8')))
  .filter((r) => r && r.runId)
  .sort((a, b) => {
    const c = CONDITION_ORDER.indexOf(a.condition) - CONDITION_ORDER.indexOf(b.condition)
    if (c !== 0) return c
    return String(a.taskId).localeCompare(String(b.taskId))
  })
const runs = allRuns.filter(isValid)
const failedRuns = allRuns.filter((r) => !isValid(r))

function median(values) {
  const xs = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b)
  if (xs.length === 0) return null
  const mid = Math.floor(xs.length / 2)
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2
}
function fmt(n, digits = 0) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—'
  return digits === 0 ? Math.round(n).toLocaleString('en-US') : n.toFixed(digits)
}
function fmtSigned(n, digits = 0) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—'
  const s = digits === 0 ? Math.round(n).toLocaleString('en-US') : n.toFixed(digits)
  return n > 0 ? `+${s}` : s
}
function scoreOf(runId) {
  const r = ratings.runs?.[runId]
  if (!r || !Array.isArray(r.hits)) return null
  const hits = r.hits.reduce((a, b) => a + (b ? 1 : 0), 0)
  return { hits, total: r.hits.length, pct: (hits / r.hits.length) * 100 }
}

const metrics = {
  durationS: (r) => r.durationMs / 1000,
  steps: (r) => r.steps,
  inputTokens: (r) => r.usage.inputTokens,
  cacheReadTokens: (r) => r.usage.cacheReadTokens,
  cacheWriteTokens: (r) => r.usage.cacheWriteTokens,
  outputTokens: (r) => r.usage.outputTokens,
  totalTokens: (r) => r.usage.totalTokens,
  toolCalls: (r) => r.toolCalls.length,
  graphifyCalls: (r) => r.toolCalls.filter((c) => String(c.tool).startsWith('graphify_')).length,
  sourceReads: (r) => r.toolCalls.filter((c) => ['read', 'grep', 'glob', 'bash', 'pwsh'].includes(c.tool) && !c.denied).length,
  denied: (r) => r.deniedCount,
}

function validTasksIn(condition) {
  return tasks.tasks.filter((t) => runs.some((r) => r.condition === condition && r.taskId === t.id)).map((t) => t.id)
}

const lines = []
const L = (...l) => lines.push(...l)

L('# Pilot results — automatic fresh graphs and a read-first guard (6 tasks × 4 conditions × 1 run)', '')
L('> **Pilot / exploratory only — and incomplete.** This report is a harness smoke test and a first paired observation, not a confirmatory study: 6 author-written tasks on the plugin repository itself, a single non-blind author rater, one repeat, no pre-registration, and no USD pricing. **Only ' + runs.length + ' of ' + allRuns.length + ' planned runs are valid; the remaining ' + failedRuns.length + ' failed when the DeepSeek account balance ran out (`ACCOUNT_QUOTA: Insufficient Balance`), so condition C3 (strict guard) has no valid runs and C2 only covers 3 tasks.** No C3 result exists in this report. Every percentage here is a descriptive median over at most 6 paired tasks and must not be quoted as a general “X% token savings” claim. The confirmatory protocol is [docs/EVALUATION.md](../../docs/EVALUATION.md); actual pilot setup and deviations are in [DESIGN.md](./DESIGN.md); grading is in [GRADING.md](./GRADING.md).', '')

L(`- Rater: ${ratings.rater ?? '—'}`)
L('- Date: 2026-12-29 (Asia/Shanghai); model: `deepseek-account/deepseek-flash` (account route, snapshot of 2026-12-29)')
L('- Repository: `lion231226/dsh-graphify-workbench`; head `3d327e2` (fresh graph 2,168 nodes / 4,561 edges / 131 communities); stale base `c694741` (stale graph 2,043 nodes / 4,308 edges / 122 communities)')
L(`- Planned runs: 24 (6 tasks × 4 conditions × 1). Completed and valid: ${runs.length}. Failed/incomplete: ${failedRuns.length}. Per-condition valid task count: ${CONDITION_ORDER.map((c) => `${c}=${validTasksIn(c).length}/6`).join(', ')}.`)
L('- Auto-index was frozen `off` in every condition; the harness prepared and verified each graph before the run. Failed runs consumed zero or partial tokens and are excluded from all token/rubric comparisons.')
L('- Token accounting: `totalTokens` is the sum of DSH `status`/`step_end` usage fields `inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens`. `inputTokens` is uncached prompt input; `cacheReadTokens` is cache-hit prompt input; `cacheWriteTokens` was 0 in every completed pilot run. No dollar price is assigned.')
L('')

L('## 1. Conditions', '')
L('| Condition | Graph in workspace | Plugin / guidance / guard | Valid runs |', '| --- | --- | --- | ---: |')
for (const c of CONDITION_ORDER) L(`| **${CONDITION_LABEL[c]}** | ${CONDITION_GRAPH[c]} | ${CONDITION_PLUGIN[c]} | ${validTasksIn(c).length}/6 |`)
L('')
L('All conditions ran headless with the same prompt template, cwd = the condition workspace, `--permission-mode workspace-write --approval-policy never`, and the same model. C0 had the plugin removed from the profile. C1–C3 ran the released plugin `dsh-graphify-workbench@0.3.0` with `toolMode: full`, `enablePromptSection: true`, freshness `warn`, `guard.mode` soft (C1, C2) or strict (C3), and `autoIndex.mode: "off"`.', '')

L('## 2. Valid runs — per-run detail', '')
L('| Condition | Task | Family | Duration (s) | Steps | Uncached input | Cache read | Output | Total tokens | Tool calls | graphify calls | Guard denials | Facts hit | Rubric % |', '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
for (const r of runs) {
  const s = scoreOf(r.runId)
  L(`| ${r.condition} | ${r.taskId} | ${r.family} | ${fmt(metrics.durationS(r), 1)} | ${r.steps} | ${fmt(metrics.inputTokens(r))} | ${fmt(metrics.cacheReadTokens(r))} | ${fmt(metrics.outputTokens(r))} | ${fmt(metrics.totalTokens(r))} | ${metrics.toolCalls(r)} | ${metrics.graphifyCalls(r)} | ${metrics.denied(r)} | ${s ? `${s.hits}/${s.total}` : '—'} | ${s ? fmt(s.pct) : '—'} |`)
}
L('')

L('## 3. Failed / incomplete runs (excluded from comparisons)', '')
L('| Run | Exit | Timed out | Steps | Tokens billed | Reason |', '| --- | ---: | --- | ---: | ---: | --- |')
for (const r of failedRuns) {
  L(`| ${r.runId} | ${r.exitCode} | ${r.timedOut ? 'yes' : 'no'} | ${r.steps} | ${fmt(r.usage.totalTokens)} | ${failureKind(r)} |`)
}
L('')
L('These runs are kept in `results/` and `traces/` as evidence of the infrastructure failure. They are **not** zero-cost observations for C2/C3; C2/C3 means and medians below must not be read as if those conditions had completed. The exact error in `stderrTail` is `ACCOUNT_QUOTA: Insufficient Balance`. Re-running the missing cells requires a topped-up account: `node evaluation/scripts/run-pilot.mjs --resume` (skips valid results, retries failed/absent ones).', '')

L('## 4. Per-condition summary (median (min–max) over that condition\'s valid tasks)', '')
L('| Condition | n | Uncached input | Cache read | Output | Total tokens | Steps | Tool calls | graphify calls | Source reads/searches | Guard denials | Duration (s) | Rubric score |', '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
for (const c of CONDITION_ORDER) {
  const rs = runs.filter((r) => r.condition === c)
  if (rs.length === 0) {
    L(`| **${c}** | 0 | — | — | — | — | — | — | — | — | — | — | — |`)
    continue
  }
  const cells = [String(rs.length)]
  for (const m of ['inputTokens', 'cacheReadTokens', 'outputTokens', 'totalTokens', 'steps', 'toolCalls', 'graphifyCalls', 'sourceReads', 'denied']) {
    const vals = rs.map(metrics[m]).filter((v) => typeof v === 'number')
    cells.push(`${fmt(median(vals))} (${fmt(Math.min(...vals))}–${fmt(Math.max(...vals))})`)
  }
  const ds = rs.map(metrics.durationS).filter((v) => typeof v === 'number')
  cells.push(`${fmt(median(ds), 1)} (${fmt(Math.min(...ds), 1)}–${fmt(Math.max(...ds), 1)})`)
  const scores = rs.map((r) => scoreOf(r.runId)?.pct).filter((v) => typeof v === 'number')
  cells.push(scores.length ? `${fmt(median(scores), 1)} (${fmt(Math.min(...scores), 0)}–${fmt(Math.max(...scores), 0)})` : '—')
  L(`| **${c}** | ${cells.join(' | ')} |`)
}
L('')
L('**Do not compare C2 with C3 or the 6-task C0/C1 medians with the 3-task C2 medians as if the designs were balanced.** Conditional summaries by task subset are in §5 and §6.', '')

L('## 5. Paired contrasts (only tasks where both conditions have a valid run)', '')
L('For each task the difference (later condition − earlier condition) is computed; the table gives the number of paired tasks n, the median of those differences, and how many tasks are lower / higher / equal. Negative means the later condition used less. **n is shown per row group; descriptive only, no significance inference.**', '')
const contrasts = [['c0', 'c1', 'C1 − C0 (stale graph vs no graph)'], ['c0', 'c2', 'C2 − C0 (fresh graph + soft vs no graph)'], ['c1', 'c2', 'C2 − C1 (fresh vs stale graph)'], ['c2', 'c3', 'C3 − C2 (strict vs soft guard)']]
L('| Contrast | Metric | n | Median difference | Lower / higher / equal |', '| --- | --- | ---: | ---: | --- |')
for (const [a, b, label] of contrasts) {
  const pairs = []
  for (const task of tasks.tasks) {
    const aRun = runs.find((r) => r.taskId === task.id && r.condition === a)
    const bRun = runs.find((r) => r.taskId === task.id && r.condition === b)
    if (aRun && bRun) pairs.push([aRun, bRun])
  }
  if (pairs.length === 0) {
    L(`| ${label} | totalTokens | 0 | — | no valid pairs (C3 runs failed on quota) |`)
    continue
  }
  for (const m of ['totalTokens', 'inputTokens', 'cacheReadTokens', 'outputTokens', 'toolCalls', 'graphifyCalls', 'sourceReads', 'durationS', 'rubricScore']) {
    const diffs = []
    let lower = 0, higher = 0, same = 0
    for (const [aRun, bRun] of pairs) {
      let av, bv
      if (m === 'rubricScore') {
        const as = scoreOf(aRun.runId), bs = scoreOf(bRun.runId)
        if (!as || !bs) continue
        av = as.pct; bv = bs.pct
      } else {
        av = metrics[m](aRun); bv = metrics[m](bRun)
      }
      const d = bv - av
      diffs.push(d)
      if (d < 0) lower += 1
      else if (d > 0) higher += 1
      else same += 1
    }
    if (diffs.length === 0) continue
    const digits = m === 'durationS' || m === 'rubricScore' ? 1 : 0
    L(`| ${label} | ${m} | ${diffs.length} | ${fmtSigned(median(diffs), digits)} | ${lower}/${higher}/${same} |`)
  }
}
L('')

L('## 6. Per-task matrix (total tokens / rubric by condition)', '')
L('`failed` cells are quota failures, not zero. Rubric cells are blank where no valid answer exists.', '')
L('| Task | Family | ' + CONDITION_ORDER.map((c) => `${c} total tokens`).join(' | ') + ' | ' + CONDITION_ORDER.map((c) => `${c} rubric`).join(' | ') + ' |', '| --- | --- | ' + CONDITION_ORDER.map(() => '---:').join(' | ') + ' | ' + CONDITION_ORDER.map(() => '---:').join(' | ') + ' |')
for (const task of tasks.tasks) {
  const cellsTok = []
  const cellsSc = []
  for (const c of CONDITION_ORDER) {
    const r = allRuns.find((x) => x.taskId === task.id && x.condition === c)
    if (!r) { cellsTok.push('—'); cellsSc.push('—'); continue }
    const ok = isValid(r)
    const s = ok ? scoreOf(r.runId) : null
    cellsTok.push(ok ? fmt(r.usage.totalTokens) : 'failed')
    cellsSc.push(s ? `${s.hits}/${s.total} (${fmt(s.pct)})` : '—')
  }
  L(`| ${task.id} | ${task.family} | ${cellsTok.join(' | ')} | ${cellsSc.join(' | ')} |`)
}
L('')

L('## 7. Interpretation (pilot only)', '')
L('> The numbers above are generated by `summarize-pilot.mjs`; the interpretation below is written by the author and is constrained by the pilot limitations in [DESIGN.md](./DESIGN.md).', '')
if (fs.existsSync(path.join(pilotDir, 'interpretation.md'))) {
  L(fs.readFileSync(path.join(pilotDir, 'interpretation.md'), 'utf8').trim(), '')
} else {
  L('_(`interpretation.md` has not been written yet.)_', '')
}

L('## 8. Data files', '')
L('- [`data.csv`](./data.csv) — one row per planned run (all 24), with a `valid` flag, tokens, tools, denials, rubric and failure kind for re-analysis.')
L('- [`results/`](./results) — per-run JSON: final answer, tool-call list, usage, timing, graph hash before/after, dirty flag, stderr tail. Failed runs are retained.')
L('- [`traces/`](./traces) — raw headless NDJSON event streams for each run.')
L('- [`ratings.json`](./ratings.json) — per-run fact hits and rater notes (valid runs only).')
L('')
L('Reproduce: `node evaluation/scripts/prepare-pilot.mjs --tgz <dsh-graphify-workbench-0.3.0.tgz>`, then `node evaluation/scripts/run-pilot.mjs --repeat 1` (or `--resume` after a failure), write `ratings.json`, then run `node evaluation/scripts/summarize-pilot.mjs`. See [../README.md](../README.md) and [../../docs/EVALUATION.md](../../docs/EVALUATION.md).', '')

const csvHeader = ['runId', 'condition', 'taskId', 'family', 'repeat', 'valid', 'failureKind', 'exitCode', 'timedOut', 'durationS', 'steps', 'inputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'outputTokens', 'totalTokens', 'toolCalls', 'graphifyCalls', 'sourceReads', 'denied', 'rubricHits', 'rubricTotal', 'rubricPct']
const csvRows = [csvHeader.join(',')]
for (const r of allRuns) {
  const ok = isValid(r)
  const s = ok ? scoreOf(r.runId) : null
  const fk = ok ? '' : failureKind(r).replace(/,/g, ';')
  csvRows.push([
    r.runId, r.condition, r.taskId, r.family, r.repeat, ok, fk, r.exitCode, r.timedOut,
    (r.durationMs / 1000).toFixed(2), r.steps, r.usage.inputTokens, r.usage.cacheReadTokens, r.usage.cacheWriteTokens, r.usage.outputTokens, r.usage.totalTokens,
    r.toolCalls.length, metrics.graphifyCalls(r), metrics.sourceReads(r), r.deniedCount,
    s ? s.hits : '', s ? s.total : '', s ? s.pct.toFixed(1) : '',
  ].join(','))
}
fs.writeFileSync(path.join(pilotDir, 'data.csv'), csvRows.join('\n') + '\n', 'utf8')
fs.writeFileSync(path.join(pilotDir, 'RESULTS.md'), lines.join('\n') + '\n', 'utf8')
console.log(`wrote RESULTS.md and data.csv: ${runs.length} valid, ${failedRuns.length} failed, ${allRuns.length} total`)
