#!/usr/bin/env node
/**
 * Run the docs/EVALUATION.md pilot: headless DSH sessions across conditions.
 *
 * Usage (after prepare-pilot.mjs):
 *   node evaluation/scripts/run-pilot.mjs [--conditions c0,c1,c2,c3] [--tasks T1,T2] [--repeat 1]
 *                                         [--timeout-ms 240000] [--out evaluation/pilot/results]
 *                                         [--resume]
 *
 * `--resume` skips any run whose result JSON already exists in --out with
 * exitCode 0, a non-empty final answer, and no timeout. Failed runs (for
 * example an account-quota error) are retried. It never deletes results.
 *
 * Requires the isolated DSH_HOME / workspace tree created by prepare-pilot.mjs
 * (default: %TEMP%/gwb-eval-home and %TEMP%/gwb-eval-work, or GWB_EVAL_HOME /
 * GWB_EVAL_WORK). Results are written under --out as one JSON per run plus
 * summary.json. Raw event streams go to --traces (default evaluation/pilot/traces).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolveDsh, spawnDsh } from './dsh-command.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..')
const tasksFile = JSON.parse(fs.readFileSync(path.join(repoRoot, 'evaluation', 'pilot', 'tasks.json'), 'utf8'))

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}
const workDir = path.resolve(arg('work-dir', process.env.GWB_EVAL_WORK || path.join(os.tmpdir(), 'gwb-eval-work')))
const homeDir = path.resolve(arg('home-dir', process.env.GWB_EVAL_HOME || path.join(os.tmpdir(), 'gwb-eval-home')))
const outDir = path.resolve(arg('out', path.join(repoRoot, 'evaluation', 'pilot', 'results')))
const tracesDir = path.resolve(arg('traces', path.join(repoRoot, 'evaluation', 'pilot', 'traces')))
const timeoutMs = Number(arg('timeout-ms', '240000'))
const repeatCount = Number(arg('repeat', '1'))
const resume = process.argv.includes('--resume')
const conditionArg = arg('conditions', 'c0,c1,c2,c3').split(',').map((s) => s.trim()).filter(Boolean)
const taskArg = arg('tasks', 'all')
const prep = JSON.parse(fs.readFileSync(path.join(workDir, 'prep.json'), 'utf8'))
const runner = resolveDsh(process.env.DSH_BIN || 'dsh')

const selectedTasks = taskArg === 'all' ? tasksFile.tasks : tasksFile.tasks.filter((t) => taskArg.split(',').includes(t.id))
if (selectedTasks.length === 0) {
  console.error('no matching tasks')
  process.exit(2)
}

// Back up the real user auto-index baseline because defaultAutoIndexStateFile()
// resolves against os.homedir(), which is not redirected by DSH_HOME.
const realStateFile = path.join(os.homedir(), '.dsh', 'graphify-workbench', 'auto-index-state.json')
const savedState = fs.existsSync(realStateFile) ? fs.readFileSync(realStateFile) : null

fs.mkdirSync(outDir, { recursive: true })
fs.mkdirSync(tracesDir, { recursive: true })

function sha256(file) {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  } catch {
    return null
  }
}
function graphHash(ws) {
  return sha256(path.join(ws, 'graphify-out', 'graph.json'))
}
function resetWorkspace(cond, ws) {
  spawnSync('git', ['-C', ws, 'reset', '--hard', '-q'], { encoding: 'utf8' })
  spawnSync('git', ['-C', ws, 'clean', '-fdq'], { encoding: 'utf8' })
}
function restoreGraph(cond, ws) {
  const backup = path.join(workDir, 'graph-backup', cond, 'graphify-out')
  if (!fs.existsSync(backup)) return false
  fs.rmSync(path.join(ws, 'graphify-out'), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  fs.cpSync(backup, path.join(ws, 'graphify-out'), { recursive: true, force: true, preserveTimestamps: true })
  return true
}
// Save one pristine graphify-out per condition so a run cannot damage later runs.
for (const cond of conditionArg) {
  const ws = path.join(workDir, 'workspaces', cond)
  const g = path.join(ws, 'graphify-out')
  const backup = path.join(workDir, 'graph-backup', cond, 'graphify-out')
  if (fs.existsSync(g) && !fs.existsSync(backup)) {
    fs.mkdirSync(path.dirname(backup), { recursive: true })
    fs.cpSync(g, backup, { recursive: true, force: true, preserveTimestamps: true })
  }
}

function summarizeToolCalls(events) {
  const byTool = {}
  const calls = []
  const results = new Map()
  for (const ev of events) {
    if (ev.type === 'tool_result' && ev.callId) results.set(ev.callId, ev)
  }
  for (const ev of events) {
    if (ev.type !== 'tool_call') continue
    const result = results.get(ev.callId)
    const resultText = typeof result?.result === 'string' ? result.result : ''
    // A guard denial surfaces as a failed tool_result whose text is the guard's
    // deny reason. Do not regex a *successful* result: source files such as
    // guard.ts contain the same sentences as string literals.
    const denied = Boolean(result && result.status !== 'completed' && /Graphify graph is fresh for this project|first direct source read\/search|intercepted/i.test(resultText))
    const input = ev.input && typeof ev.input === 'object' ? ev.input : {}
    const shortInput = {}
    for (const key of ['file_path', 'path', 'pattern', 'command', 'query', 'action', 'mode', 'node_id', 'label', 'name', 'tool', 'target', 'format']) {
      if (input[key] !== undefined) {
        shortInput[key] = typeof input[key] === 'string' ? input[key].slice(0, 300) : input[key]
      }
    }
    calls.push({
      tool: ev.tool,
      input: shortInput,
      status: result?.status ?? 'no_result',
      resultChars: resultText.length,
      denied: Boolean(denied),
    })
  }
  for (const call of calls) byTool[call.tool] = (byTool[call.tool] ?? 0) + 1
  return { calls, byTool, deniedCount: calls.filter((c) => c.denied).length }
}

function runOne(cond, task, repeat) {
  const runId = `${cond}-${task.id}-r${repeat}`
  if (resume) {
    const existingFile = path.join(outDir, `${runId}.json`)
    if (fs.existsSync(existingFile)) {
      try {
        const existing = JSON.parse(fs.readFileSync(existingFile, 'utf8'))
        if (existing.exitCode === 0 && existing.timedOut !== true && String(existing.finalAnswer || '').trim()) {
          console.log(`${runId}: skipped (resume: valid result already present)`)
          return { skipped: true, runId }
        }
      } catch {
        // fall through and re-run a corrupt/unreadable result
      }
    }
  }
  const def = prep.conditions[cond]
  const ws = def.workspace
  resetWorkspace(cond, ws)
  if (cond === 'c0') {
    fs.rmSync(path.join(ws, 'graphify-out'), { recursive: true, force: true })
  } else if (graphHash(ws) === null) {
    restoreGraph(cond, ws)
  }
  const beforeGraph = graphHash(ws)
  const beforeFiles = spawnSync('git', ['-C', ws, 'status', '--porcelain'], { encoding: 'utf8' }).stdout || ''

  const prompt = tasksFile.promptTemplate.replace('{question}', task.question)
  const startedAt = new Date()
  return new Promise((resolve) => {
    const child = spawnDsh(
      runner,
      ['--profile', def.profile, '--permission-mode', 'workspace-write', '--approval-policy', 'never', '--json', '-'],
      { cwd: ws, env: { ...process.env, DSH_HOME: homeDir } },
    )
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const killTimer = setTimeout(() => {
      timedOut = true
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { encoding: 'utf8' })
      } else {
        child.kill('SIGKILL')
      }
    }, timeoutMs)
    child.stdout.on('data', (chunk) => { stdout += chunk.toString() })
    child.stderr.on('data', (chunk) => { stderr += chunk.toString() })
    child.on('error', (error) => { stderr += `\nspawn error: ${String(error)}` })
    child.on('close', (code) => {
      clearTimeout(killTimer)
      const endedAt = new Date()
      const events = []
      for (const line of stdout.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (!trimmed.startsWith('{')) continue
        try {
          events.push(JSON.parse(trimmed))
        } catch {
          // ignore non-JSON diagnostics on stdout
        }
      }
      const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 0 }
      let steps = 0
      for (const ev of events) {
        if (ev.type === 'status' && ev.phase === 'step_end' && ev.usage) {
          steps += 1
          for (const key of Object.keys(usage)) usage[key] += Number(ev.usage[key] ?? 0)
        }
      }
      const final = [...events].reverse().find((ev) => ev.type === 'final')
      const texts = events.filter((ev) => ev.type === 'text' && typeof ev.text === 'string').map((ev) => ev.text)
      const finalText = final?.text && String(final.text).trim() ? String(final.text) : texts.join('')
      const toolSummary = summarizeToolCalls(events)
      const afterGraph = graphHash(ws)
      const afterFiles = spawnSync('git', ['-C', ws, 'status', '--porcelain'], { encoding: 'utf8' }).stdout || ''
      const result = {
        runId,
        condition: cond,
        taskId: task.id,
        family: task.family,
        repeat,
        model: 'deepseek-account/deepseek-flash',
        profile: def.profile,
        workspace: ws,
        startedAt: startedAt.toISOString(),
        endedAt: endedAt.toISOString(),
        durationMs: endedAt - startedAt,
        exitCode: code,
        timedOut,
        reason: final?.reason ?? null,
        steps,
        usage,
        toolCalls: toolSummary.calls,
        toolCounts: toolSummary.byTool,
        deniedCount: toolSummary.deniedCount,
        finalAnswer: finalText,
        graphHashBefore: beforeGraph,
        graphHashAfter: afterGraph,
        graphModified: beforeGraph !== afterGraph,
        workspaceDirtyBefore: beforeFiles.trim(),
        workspaceDirtyAfter: afterFiles.trim(),
        stderrTail: stderr.slice(-1500),
        eventsCount: events.length,
      }
      const traceFile = path.join(tracesDir, `${runId}.jsonl`)
      fs.writeFileSync(traceFile, stdout, 'utf8')
      fs.writeFileSync(path.join(outDir, `${runId}.json`), JSON.stringify(result, null, 2), 'utf8')
      console.log(
        `${runId}: exit=${code}${timedOut ? ' TIMEOUT' : ''} dur=${(result.durationMs / 1000).toFixed(1)}s steps=${steps} ` +
        `in=${usage.inputTokens} cacheR=${usage.cacheReadTokens} out=${usage.outputTokens} tools=${toolSummary.calls.length} denied=${toolSummary.deniedCount} ` +
        `answerChars=${finalText.length} graphModified=${result.graphModified}`,
      )
      if (code !== 0 && result.stderrTail) console.log(`  stderr: ${result.stderrTail.replace(/\s+/g, ' ').slice(0, 300)}`)
      // Restore the pristine graph if a run changed it.
      if (result.graphModified && cond !== 'c0') {
        restoreGraph(cond, ws)
      }
      resolve(result)
    })
    child.stdin.write(prompt)
    child.stdin.end()
  })
}

const summaryFile = path.join(outDir, 'summary.json')
let summary = { runs: [] }
try {
  summary = JSON.parse(fs.readFileSync(summaryFile, 'utf8'))
} catch {
  // first run
}

try {
  for (const cond of conditionArg) {
    for (const task of selectedTasks) {
      for (let repeat = 1; repeat <= repeatCount; repeat += 1) {
        const result = await runOne(cond, task, repeat)
        if (result && result.skipped) continue
        summary.runs = summary.runs.filter((r) => r.runId !== result.runId)
        summary.runs.push({
          runId: result.runId,
          condition: result.condition,
          taskId: result.taskId,
          family: result.family,
          repeat: result.repeat,
          exitCode: result.exitCode,
          timedOut: result.timedOut,
          durationMs: result.durationMs,
          steps: result.steps,
          usage: result.usage,
          toolCalls: result.toolCalls.length,
          deniedCount: result.deniedCount,
          graphModified: result.graphModified,
          answerChars: result.finalAnswer.length,
          reason: result.reason,
        })
        summary.generatedAt = new Date().toISOString()
        fs.writeFileSync(summaryFile, JSON.stringify(summary, null, 2), 'utf8')
      }
    }
  }
} finally {
  // Restore the user's real auto-index baseline.
  if (savedState === null) {
    fs.rmSync(realStateFile, { force: true })
  } else {
    fs.mkdirSync(path.dirname(realStateFile), { recursive: true })
    fs.writeFileSync(realStateFile, savedState)
  }
  console.log(`done: ${summary.runs.length} runs in ${summaryFile}`)
}
