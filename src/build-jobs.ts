import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Config } from './config.ts'
import { runGraphifyBuild, type BuildRequest, type CliOpResult } from './cli-ops.ts'
import {
  applyScopePlan,
  formatScopeSummary,
  planWorkspaceScope,
  type ScopeAiOptions,
  type ScopeLogger,
  type ScopePlan,
  type ScopePlanOptions,
} from './scope.ts'
import type { HostLlmText } from './host-llm.ts'

/**
 * Background build jobs for the workbench page.
 *
 * A page build is a long-running server-side job, not a blocking HTTP request:
 * - starting a build returns immediately with a job snapshot;
 * - CLI output is streamed into an in-memory tail and appended to
 *   `<root>/graphify-out/.dsh-graphify-build.log`;
 * - the page can unmount/remount or switch projects and re-attach by asking for
 *   the current job of a project;
 * - only an explicit cancel (or plugin disposal) aborts the child process tree;
 * - the last job snapshot is persisted to `<root>/graphify-out/.dsh-graphify-job.json`
 *   so the log survives a DSH restart (a job caught mid-run is reported as interrupted).
 */

export type BuildJobMode = 'code' | 'update' | 'full'
export type BuildJobStatus = 'analyzing' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted'

export interface BuildJobView {
  id: string
  root: string
  mode: BuildJobMode
  status: BuildJobStatus
  startedAt: string
  endedAt?: string
  exitCode?: number | null
  error?: string
  scopeChanged?: boolean
  /** Tail of the build log (newest output last); full log is on disk. */
  log: string
  /** Path of the full persisted log file. */
  logFile: string
  plan?: ScopePlan
}

export const BUILD_JOB_FILENAME = '.dsh-graphify-job.json'
export const BUILD_LOG_FILENAME = '.dsh-graphify-build.log'
/** Maximum size of the log tail kept in memory and returned to the page. */
export const MAX_JOB_LOG_CHARS = 128 * 1024

export interface BuildJobDeps {
  config: Config
  logger?: ScopeLogger
  /** Auto scope is skipped entirely when false (scope.enabled=false). */
  scopeEnabled?: boolean
  /** AI planner configuration derived from plugin config; passed to planWorkspaceScope. */
  scopeAi?: ScopeAiOptions
  /** Test seams. Production uses the real scope engine and CLI runner. */
  planScope?: (root: string, options?: ScopePlanOptions) => Promise<ScopePlan>
  applyScope?: (root: string, plan: ScopePlan) => Promise<{ changed: boolean }>
  runBuild?: (config: Config, request: BuildRequest) => Promise<CliOpResult>
}

/**
 * Derive the AI planner options from the plugin configuration.
 * When the DSH host exposes its model service, planning uses that configured
 * model (no separate API key); otherwise it falls back to the API-key HTTP path.
 */
export function scopeAiFromConfig(config: Config, hostLlm?: HostLlmText): ScopeAiOptions {
  const scope = config.scope
  const enabled = scope?.ai !== false
  if (hostLlm && enabled) {
    return {
      enabled: true,
      model: hostLlm.label || 'DSH model',
      apiKeyEnv: scope?.aiApiKeyEnv,
      timeoutMs: scope?.aiTimeoutMs,
      generate: (input) =>
        hostLlm({
          system: input.system,
          user: input.user,
          maxTokens: 4096,
          temperature: 0,
          timeoutMs: scope?.aiTimeoutMs,
        }),
    }
  }
  return {
    enabled,
    baseUrl: scope?.aiBaseUrl,
    model: scope?.aiModel,
    apiKeyEnv: scope?.aiApiKeyEnv,
    timeoutMs: scope?.aiTimeoutMs,
  }
}

interface ActiveJob {
  id: string
  root: string
  mode: BuildJobMode
  /** Started by the auto-index scheduler (never calls an LLM for scope review). */
  auto: boolean
  status: BuildJobStatus
  startedAt: string
  endedAt?: string
  exitCode?: number | null
  error?: string
  scopeChanged?: boolean
  log: string
  logFile: string
  plan?: ScopePlan
  cancelRequested: boolean
  controller: AbortController
}

interface PersistedJob {
  id: string
  root: string
  mode: BuildJobMode
  status: BuildJobStatus
  startedAt: string
  endedAt?: string
  exitCode?: number | null
  error?: string
  scopeChanged?: boolean
  plan?: ScopePlan
}

function pathKey(root: string): string {
  const resolved = path.resolve(root)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function graphifyOut(root: string): string {
  return path.join(root, 'graphify-out')
}

function jobFilePath(root: string): string {
  return path.join(graphifyOut(root), BUILD_JOB_FILENAME)
}

function logFilePath(root: string): string {
  return path.join(graphifyOut(root), BUILD_LOG_FILENAME)
}

function localTime(date: Date): string {
  const pad = (value: number, width = 2) => String(value).padStart(width, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function oneLine(text: string, max = 300): string {
  const line = text.split(/\r?\n/).map((entry) => entry.trim()).find((entry) => entry !== '') ?? ''
  return line.length > max ? `${line.slice(0, max)}…` : line
}

function tailLog(text: string, limit = MAX_JOB_LOG_CHARS): string {
  if (text.length <= limit) return text
  return text.slice(text.length - limit)
}

function readTail(filePath: string, limit = MAX_JOB_LOG_CHARS): string {
  try {
    const stat = fs.statSync(filePath)
    const start = Math.max(0, stat.size - limit)
    const fd = fs.openSync(filePath, 'r')
    try {
      const buffer = Buffer.alloc(stat.size - start)
      fs.readSync(fd, buffer, 0, buffer.length, start)
      return buffer.toString('utf8')
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    return ''
  }
}

function ensureGraphifyOut(root: string): void {
  try {
    fs.mkdirSync(graphifyOut(root), { recursive: true })
  } catch {
    // Best effort; the CLI creates it as well.
  }
}

function persist(active: Pick<ActiveJob, 'id' | 'root' | 'mode' | 'status' | 'startedAt' | 'endedAt' | 'exitCode' | 'error' | 'scopeChanged' | 'plan'>): void {
  try {
    ensureGraphifyOut(active.root)
    const snapshot: PersistedJob = {
      id: active.id,
      root: active.root,
      mode: active.mode,
      status: active.status,
      startedAt: active.startedAt,
      endedAt: active.endedAt,
      exitCode: active.exitCode,
      error: active.error,
      scopeChanged: active.scopeChanged,
      plan: active.plan,
    }
    const target = jobFilePath(active.root)
    const temp = `${target}.${process.pid}.tmp`
    fs.writeFileSync(temp, JSON.stringify(snapshot), 'utf8')
    fs.renameSync(temp, target)
  } catch {
    // Persistence is best effort; an in-memory job still works.
  }
}

function readPersisted(root: string): PersistedJob | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(jobFilePath(root), 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const record = parsed as Record<string, unknown>
    const status = record.status
    if (status !== 'analyzing' && status !== 'running' && status !== 'succeeded' && status !== 'failed' && status !== 'cancelled' && status !== 'interrupted') return null
    if (typeof record.id !== 'string' || typeof record.startedAt !== 'string') return null
    if (record.mode !== 'code' && record.mode !== 'update' && record.mode !== 'full') return null
    return {
      id: record.id,
      root: typeof record.root === 'string' ? record.root : root,
      mode: record.mode,
      status,
      startedAt: record.startedAt,
      endedAt: typeof record.endedAt === 'string' ? record.endedAt : undefined,
      exitCode: typeof record.exitCode === 'number' ? record.exitCode : record.exitCode === null ? null : undefined,
      error: typeof record.error === 'string' ? record.error : undefined,
      scopeChanged: typeof record.scopeChanged === 'boolean' ? record.scopeChanged : undefined,
      plan: record.plan !== null && typeof record.plan === 'object' ? (record.plan as ScopePlan) : undefined,
    }
  } catch {
    return null
  }
}

function activeView(job: ActiveJob): BuildJobView {
  return {
    id: job.id,
    root: job.root,
    mode: job.mode,
    status: job.status,
    startedAt: job.startedAt,
    endedAt: job.endedAt,
    exitCode: job.exitCode,
    error: job.error,
    scopeChanged: job.scopeChanged,
    log: job.log,
    logFile: job.logFile,
    plan: job.plan,
  }
}

/**
 * Owns build jobs for all projects served by this plugin instance.
 * One active job per canonical project root; a second start attaches to the running job.
 */
export class BuildJobManager {
  private readonly deps: BuildJobDeps
  private readonly active = new Map<string, ActiveJob>()
  private readonly jobWaiters = new Map<string, Array<(view: BuildJobView) => void>>()
  private disposed = false

  constructor(deps: BuildJobDeps) {
    this.deps = deps
  }

  /** Current active job or the persisted last job for a project (tail log included). */
  get(root: string): BuildJobView | null {
    const resolved = path.resolve(root)
    const running = this.active.get(pathKey(resolved))
    if (running) return activeView(running)
    const persisted = readPersisted(resolved)
    if (!persisted) return null
    const interrupted = persisted.status === 'analyzing' || persisted.status === 'running'
    return {
      id: persisted.id,
      root: persisted.root || resolved,
      mode: persisted.mode,
      status: interrupted ? 'interrupted' : persisted.status,
      startedAt: persisted.startedAt,
      endedAt: persisted.endedAt,
      exitCode: persisted.exitCode,
      error: interrupted ? 'The DSH host restarted while this build was running. Start a new build to continue.' : persisted.error,
      scopeChanged: persisted.scopeChanged,
      log: readTail(logFilePath(resolved)),
      logFile: logFilePath(resolved),
      plan: persisted.plan,
    }
  }

  /** Start (or attach to) a background build for a project. */
  start(root: string, mode: BuildJobMode, options: { auto?: boolean } = {}): { job: BuildJobView; attached: boolean } {
    const resolved = path.resolve(root)
    const key = pathKey(resolved)
    const existing = this.active.get(key)
    if (existing && (existing.status === 'analyzing' || existing.status === 'running')) {
      return { job: activeView(existing), attached: true }
    }
    if (this.disposed) throw new Error('build job manager has been disposed')
    const logFile = logFilePath(resolved)
    ensureGraphifyOut(resolved)
    const startedAt = new Date()
    const job: ActiveJob = {
      id: randomUUID(),
      root: resolved,
      mode,
      auto: options.auto === true,
      status: 'analyzing',
      startedAt: startedAt.toISOString(),
      log: '',
      logFile,
      cancelRequested: false,
      controller: new AbortController(),
    }
    this.active.set(key, job)
    this.writeInitialLog(job, startedAt)
    persist(job)
    void this.run(job)
    return { job: activeView(job), attached: false }
  }

  /**
   * Resolves with the terminal view of a job started (or attached) by this
   * manager. Resolves immediately when the job already settled. Used by the
   * auto-index scheduler so background builds share the same job state, log and
   * single-active-job lock as page-triggered builds.
   */
  waitForJob(root: string, jobId: string): Promise<BuildJobView | null> {
    const resolved = path.resolve(root)
    const active = this.active.get(pathKey(resolved))
    if (active && active.id === jobId) {
      return new Promise<BuildJobView>((resolve) => {
        const waiters = this.jobWaiters.get(jobId) ?? []
        waiters.push(resolve)
        this.jobWaiters.set(jobId, waiters)
      })
    }
    const settled = this.get(resolved)
    return Promise.resolve(settled && settled.id === jobId ? settled : null)
  }

  /** Request cancellation of the active job (kills the CLI process tree when it is running). */
  cancel(root: string): BuildJobView | null {
    const resolved = path.resolve(root)
    const job = this.active.get(pathKey(resolved))
    if (!job) return this.get(resolved)
    job.cancelRequested = true
    try {
      job.controller.abort()
    } catch {
      // Already aborted.
    }
    return activeView(job)
  }

  /** Abort all running jobs (plugin disposal / host shutdown). */
  dispose(): void {
    this.disposed = true
    for (const job of this.active.values()) {
      job.cancelRequested = true
      try {
        job.controller.abort()
      } catch {
        // Ignore.
      }
    }
  }

  private writeInitialLog(job: ActiveJob, startedAt: Date): void {
    try {
      ensureGraphifyOut(job.root)
      fs.writeFileSync(job.logFile, '', 'utf8')
    } catch {
      // Best effort.
    }
    this.appendLog(
      job,
      `[dsh-graphify-workbench] Build started ${localTime(startedAt)} (mode: ${job.mode})\n` +
        `[dsh-graphify-workbench] Project: ${job.root}\n` +
        '[dsh-graphify-workbench] Background job: safe to leave this page; return here to re-attach or watch the log file.\n',
    )
  }

  private appendLog(job: ActiveJob, chunk: string): void {
    if (!chunk) return
    job.log = tailLog(job.log + chunk)
    try {
      fs.appendFileSync(job.logFile, chunk, 'utf8')
    } catch {
      // The in-memory tail still works if the log file cannot be written.
    }
  }

  private async run(job: ActiveJob): Promise<void> {
    const startedMs = Date.now()
    const key = pathKey(job.root)
    let sawOutput = false
    const planScope = this.deps.planScope ?? planWorkspaceScope
    const applyScope = this.deps.applyScope ?? applyScopePlan
    const runBuild = this.deps.runBuild ?? runGraphifyBuild
    try {
      // 1) Auto scope: lightweight full inventory, rules skip obvious bulk/backup/
      //    duplicate directories, optional AI review decides ambiguous ones.
      if (this.deps.scopeEnabled === false) {
        this.appendLog(job, '[scope] Automatic workspace scoping is disabled (scope.enabled=false); building the whole project as-is.\n')
        job.status = 'running'
        persist(job)
        this.appendLog(
          job,
          `[dsh-graphify-workbench] Running graphify ${job.mode === 'full' ? 'extract' : 'update'}...\n`,
        )
        const skippedScopeResult = await runBuild(this.deps.config, {
          mode: job.mode,
          projectRoot: job.root,
          signal: job.controller.signal,
          timeoutMs: 0,
          onOutput: (chunk) => {
            if (chunk) sawOutput = true
            this.appendLog(job, chunk)
          },
        })
        if (job.cancelRequested || job.controller.signal.aborted) {
          job.status = 'cancelled'
          job.error = 'Cancelled by user'
          job.exitCode = null
        } else if (skippedScopeResult.ok) {
          job.status = 'succeeded'
          job.exitCode = skippedScopeResult.exitCode ?? 0
        } else {
          job.status = 'failed'
          job.exitCode = skippedScopeResult.exitCode ?? null
          job.error = oneLine(skippedScopeResult.text) || 'The Graphify CLI exited with an error.'
        }
        if (!sawOutput && skippedScopeResult.text) this.appendLog(job, `${skippedScopeResult.text}\n`)
        job.endedAt = new Date().toISOString()
        const seconds = ((Date.now() - startedMs) / 1000).toFixed(1)
        if (job.status === 'succeeded') {
          this.appendLog(job, `\n[dsh-graphify-workbench] Build finished successfully in ${seconds}s.\n`)
        } else if (job.status === 'cancelled') {
          this.appendLog(job, `\n[dsh-graphify-workbench] Build cancelled after ${seconds}s.\n`)
        } else {
          this.appendLog(job, `\n[dsh-graphify-workbench] Build failed after ${seconds}s: ${job.error ?? 'unknown error'}\n`)
        }
        return
      }
      this.appendLog(job, '[scope] Analyzing workspace scan scope...\n')
      let plan: ScopePlan
      try {
        // Automatic runs stay free of LLM calls: reuse the cached scope plan
        // even when the inventory drifted, and never invoke the AI reviewer.
        // A manual build or "re-analyze scope" refreshes the plan as configured.
        const scopeAi = job.auto ? { ...this.deps.scopeAi, enabled: false } : this.deps.scopeAi
        if (job.auto) {
          this.appendLog(job, '[scope] Automatic run: reusing the cached scope plan without AI review.\n')
        }
        plan = await planScope(job.root, {
          ai: scopeAi,
          logger: this.deps.logger,
          force: false,
          reuseCachedPlan: job.auto,
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        job.status = 'failed'
        job.error = `Workspace scope analysis failed: ${message}`
        job.endedAt = new Date().toISOString()
        this.appendLog(job, `[scope] ERROR: ${job.error}\n`)
        return
      }
      job.plan = plan
      this.appendLog(job, `${formatScopeSummary(plan)}\n`)
      if (job.cancelRequested) {
        job.status = 'cancelled'
        job.error = 'Cancelled by user'
        job.endedAt = new Date().toISOString()
        this.appendLog(job, '[dsh-graphify-workbench] Build cancelled before the CLI started.\n')
        return
      }
      try {
        const applied = await applyScope(job.root, plan)
        job.scopeChanged = applied.changed
        if (plan.excludes.length > 0) {
          this.appendLog(
            job,
            `[scope] Applied ${plan.excludes.length} exclude rule(s) to .graphifyignore${applied.changed ? ' (updated)' : ' (unchanged)'}.\n`,
          )
        } else {
          this.appendLog(job, '[scope] No directories excluded; the whole project is in scope.\n')
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (plan.excludes.length > 0) {
          job.status = 'failed'
          job.error = `Could not write .graphifyignore (${message}); refusing to build without the scan scope.`
          job.endedAt = new Date().toISOString()
          this.appendLog(job, `[scope] ERROR: ${job.error}\n`)
          return
        }
        this.appendLog(job, `[scope] Warning: could not update .graphifyignore (${message}); continuing.\n`)
      }
      persist(job)

      // 2) Run the CLI as a background child with streaming output and no timeout.
      job.status = 'running'
      persist(job)
      this.appendLog(
        job,
        `[dsh-graphify-workbench] Running graphify ${job.mode === 'full' ? 'extract' : 'update'} (local AST${job.mode === 'full' ? ' + semantic LLM extraction' : ''})...\n`,
      )
      const result = await runBuild(this.deps.config, {
        mode: job.mode,
        projectRoot: job.root,
        signal: job.controller.signal,
        timeoutMs: 0,
        onOutput: (chunk) => {
          if (chunk) sawOutput = true
          this.appendLog(job, chunk)
        },
      })
      if (job.cancelRequested || job.controller.signal.aborted) {
        job.status = 'cancelled'
        job.error = 'Cancelled by user'
        job.exitCode = null
      } else if (result.ok) {
        job.status = 'succeeded'
        job.exitCode = result.exitCode ?? 0
      } else {
        job.status = 'failed'
        job.exitCode = result.exitCode ?? null
        job.error = oneLine(result.text) || 'The Graphify CLI exited with an error.'
      }
      if (!sawOutput && result.text) this.appendLog(job, `${result.text}\n`)
      job.endedAt = new Date().toISOString()
      const seconds = ((Date.now() - startedMs) / 1000).toFixed(1)
      if (job.status === 'succeeded') {
        this.appendLog(job, `\n[dsh-graphify-workbench] Build finished successfully in ${seconds}s.\n`)
      } else if (job.status === 'cancelled') {
        this.appendLog(job, `\n[dsh-graphify-workbench] Build cancelled after ${seconds}s.\n`)
      } else {
        this.appendLog(job, `\n[dsh-graphify-workbench] Build failed after ${seconds}s: ${job.error ?? 'unknown error'}\n`)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      job.status = job.cancelRequested ? 'cancelled' : 'failed'
      job.error = job.cancelRequested ? 'Cancelled by user' : message
      job.endedAt = new Date().toISOString()
      this.appendLog(job, `\n[dsh-graphify-workbench] ${job.status === 'cancelled' ? 'Build cancelled' : 'Build failed'}: ${message}\n`)
    } finally {
      persist(job)
      try {
        if (this.active.get(key) === job) this.active.delete(key)
      } catch {
        // Ignore.
      }
      const waiters = this.jobWaiters.get(job.id)
      if (waiters) {
        this.jobWaiters.delete(job.id)
        const finalView = activeView(job)
        for (const resolve of waiters) {
          try {
            resolve(finalView)
          } catch {
            // A waiter callback must never break job settlement.
          }
        }
      }
    }
  }
}
