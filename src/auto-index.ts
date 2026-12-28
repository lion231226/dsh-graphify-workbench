import fs from 'node:fs'
import path from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Config } from './config.ts'
import type { ProjectResolver } from './project-resolver.ts'
import { runGraphifyBuild } from './cli-ops.ts'
import type { BuildRequest, CliOpResult } from './cli-ops.ts'

/** Auto-index activation mode. `watch` enables debounced edit-triggered updates. */
export type AutoIndexMode = 'off' | 'watch'

/** Normalized `config.autoIndex` values used by the watcher scheduler. */
export interface AutoIndexSettings {
  mode: AutoIndexMode
  debounceMs: number
  minIntervalMs: number
}

/** Optional logger shape shared with the rest of the plugin. */
export interface AutoIndexLogger {
  debug?(...args: unknown[]): void
  info?(...args: unknown[]): void
  warn?(...args: unknown[]): void
}

/** Defaults frozen by `docs/CONTRACTS.md`. */
export const DEFAULT_AUTO_INDEX_SETTINGS: Readonly<AutoIndexSettings> = Object.freeze({
  mode: 'off',
  debounceMs: 20000,
  minIntervalMs: 180000,
})

const DEFAULT_DEBOUNCE_MS = 20000
const DEFAULT_MIN_INTERVAL_MS = 180000
const MAX_LOG_TEXT = 400

function normalizeDelay(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return fallback
  return Math.floor(value)
}

/**
 * Reads and validates `config.autoIndex`. Unknown or malformed values fall back to
 * the contract defaults, and anything other than `watch` resolves to `off`.
 *
 * @param config - Full plugin config, or any object carrying an `autoIndex` field.
 * @returns Normalized settings with non-negative finite delays.
 */
export function resolveAutoIndexSettings(config: unknown): AutoIndexSettings {
  const raw =
    config && typeof config === 'object'
      ? (config as { autoIndex?: unknown }).autoIndex
      : undefined
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    mode: record.mode === 'watch' ? 'watch' : 'off',
    debounceMs: normalizeDelay(record.debounceMs, DEFAULT_DEBOUNCE_MS),
    minIntervalMs: normalizeDelay(record.minIntervalMs, DEFAULT_MIN_INTERVAL_MS),
  }
}

// Generated output, dependencies, VCS metadata and build artifacts never trigger
// an auto update. `graphify-out` is included so graphify's own writes cannot loop.
const IGNORED_PATH_SEGMENTS = new Set([
  'graphify-out',
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  '.dsh',
  '.venv',
  'venv',
  'dist',
  'lib',
  'build',
  'target',
  '.next',
  '.nuxt',
  '.turbo',
  'coverage',
  '__pycache__',
])

/**
 * Classifies a relative watch-event filename. A missing/empty filename is not
 * classified as ignored; the scheduler treats it as an unknown-path change.
 *
 * @param filename - Path reported by `fs.watch`, relative to the watched root.
 * @returns `true` when any path segment names an ignored directory or artifact.
 */
export function isIgnoredWatchPath(filename: string | null | undefined): boolean {
  if (filename == null) return false
  const normalized = String(filename).replace(/\\/g, '/')
  if (!normalized) return false
  const segments = normalized.split('/').filter((segment) => segment.length > 0 && segment !== '.')
  return segments.some((segment) => IGNORED_PATH_SEGMENTS.has(segment.toLowerCase()))
}

/**
 * Extracts the session project directory from an `agent/created` event payload.
 * Verified DSH 0.4.0-rc.1 payload: `{ agent, source, signal? }` where
 * `agent.session.header.cwd` is the session working directory; `session/created`
 * style `{ session }` payloads are accepted as a fallback.
 *
 * @param payload - Event payload or any object that may carry a session header.
 * @returns Trimmed cwd, or `null` when absent or malformed.
 */
export function extractAgentCwd(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as { agent?: unknown; session?: unknown }
  const candidates: unknown[] = []

  const collectSession = (holder: unknown): void => {
    if (!holder || typeof holder !== 'object') return
    const session = (holder as { session?: unknown }).session
    if (!session || typeof session !== 'object') return
    const header = (session as { header?: unknown }).header
    if (header && typeof header === 'object') candidates.push((header as { cwd?: unknown }).cwd)
  }

  collectSession(record.agent)
  collectSession(record)
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
  }
  return null
}

/** Listener signature used by the injected watch implementation. */
export type AutoIndexWatchListener = (eventType: string, filename: string | null) => void

/** Minimal `fs.watch` handle contract used by the scheduler. */
export interface AutoIndexWatcher {
  close(): void
  on?(event: 'error', listener: (error: unknown) => void): unknown
}

/** Injected watch implementation; production passes `fs.watch(root, { recursive: true }, ...)`. */
export type AutoIndexWatch = (
  root: string,
  options: { recursive: true },
  listener: AutoIndexWatchListener,
) => AutoIndexWatcher

/** Injectable runtime dependencies; production uses Node fs/timers and `runGraphifyBuild`. */
export interface AutoIndexRuntime {
  now?: () => number
  run?: (config: Config, request: BuildRequest) => Promise<CliOpResult>
  /** `null` explicitly disables watching (used to exercise the no-capability path). */
  watch?: AutoIndexWatch | null
  setTimeout?: (callback: () => void, milliseconds: number) => unknown
  clearTimeout?: (handle: unknown) => void
}

/** Options for {@link AutoIndexScheduler}. `debounceMs`/`minIntervalMs` override config values. */
export interface AutoIndexSchedulerOptions extends AutoIndexRuntime {
  config: Config
  resolver?: ProjectResolver
  logger?: AutoIndexLogger
  debounceMs?: number
  minIntervalMs?: number
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function summarizeText(text: unknown, limit = MAX_LOG_TEXT): string {
  const raw = typeof text === 'string' ? text.trim() : ''
  return raw.length > limit ? `${raw.slice(0, limit)}…` : raw
}

function safeLog(
  logger: AutoIndexLogger | undefined,
  level: 'debug' | 'info' | 'warn',
  ...args: unknown[]
): void {
  if (!logger) return
  const fn = logger[level]
  if (typeof fn !== 'function') return
  try {
    fn.call(logger, '[dsh-graphify] auto-index:', ...args)
  } catch {
    // Logging must never break indexing or plugin lifecycle.
  }
}

const defaultWatch: AutoIndexWatch = (root, options, listener) => {
  const watcher = fs.watch(root, { recursive: options.recursive }, (eventType, filename) => {
    listener(eventType, filename == null ? null : String(filename))
  })
  return watcher
}

interface ProjectTimer {
  handle: unknown
}

interface ProjectState {
  root: string
  key: string
  watcher: AutoIndexWatcher | null
  timer: ProjectTimer | undefined
  lastChangeAt: number
  lastRunStartedAt: number | null
  running: boolean
  pending: boolean
  closed: boolean
}

function rootKey(root: string): string {
  return process.platform === 'win32' ? root.toLowerCase() : root
}

/**
 * Debounced, rate-limited auto-index scheduler.
 *
 * Each project root gets at most one watcher and one in-flight
 * `runGraphifyBuild(config, { mode: 'update', projectRoot })` call. A relevant
 * change starts a `debounceMs` quiet window; the run starts at
 * `max(lastChangeAt + debounceMs, lastRunStartedAt + minIntervalMs)`. Changes
 * arriving while a run is in flight are coalesced into one follow-up run for
 * the next interval. All failures are logged and swallowed.
 */
export class AutoIndexScheduler {
  private readonly config: Config
  private readonly resolver: ProjectResolver | undefined
  private readonly logger: AutoIndexLogger | undefined
  private readonly now: () => number
  private readonly runImpl: (config: Config, request: BuildRequest) => Promise<CliOpResult>
  private readonly watchImpl: AutoIndexWatch | null
  private readonly setTimer: (callback: () => void, milliseconds: number) => unknown
  private readonly clearTimer: (handle: unknown) => void
  /** Debounce window in milliseconds; from `config.autoIndex.debounceMs` unless overridden. */
  readonly debounceMs: number
  /** Minimum start-to-start spacing between auto runs for one root. */
  readonly minIntervalMs: number
  private readonly states = new Map<string, ProjectState>()
  private isDisposed = false

  constructor(options: AutoIndexSchedulerOptions) {
    this.config = options.config
    const settings = resolveAutoIndexSettings(options.config)
    this.debounceMs =
      options.debounceMs === undefined
        ? settings.debounceMs
        : normalizeDelay(options.debounceMs, settings.debounceMs)
    this.minIntervalMs =
      options.minIntervalMs === undefined
        ? settings.minIntervalMs
        : normalizeDelay(options.minIntervalMs, settings.minIntervalMs)
    this.resolver = options.resolver
    this.logger = options.logger
    this.now = typeof options.now === 'function' ? options.now : Date.now
    this.runImpl = typeof options.run === 'function' ? options.run : runGraphifyBuild
    this.watchImpl = options.watch === undefined ? defaultWatch : options.watch
    this.setTimer =
      typeof options.setTimeout === 'function'
        ? options.setTimeout
        : (callback, milliseconds) => setTimeout(callback, milliseconds)
    this.clearTimer =
      typeof options.clearTimeout === 'function'
        ? options.clearTimeout
        : (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
  }

  /** Whether {@link dispose} has run. */
  get disposed(): boolean {
    return this.isDisposed
  }

  /** Canonical roots currently tracked (one entry per root). */
  get activeRoots(): string[] {
    return Array.from(this.states.values(), (state) => state.root)
  }

  /**
   * Starts watching one candidate project root if it already has
   * `graphify-out/graph.json`. A session cwd inside a project is mapped to the
   * graph's canonical project root through the resolver.
   *
   * @param rawRoot - Session cwd or workspace directory.
   * @returns Canonical watched root, or `null` when skipped, disposed, or watch failed.
   */
  observeRoot(rawRoot: unknown): string | null {
    if (this.isDisposed) return null
    if (typeof rawRoot !== 'string') return null
    const trimmed = rawRoot.trim()
    if (!trimmed) return null
    let root: string
    try {
      root = this.resolveRoot(trimmed)
    } catch (error) {
      safeLog(this.logger, 'warn', `cannot resolve project root ${trimmed}: ${errorMessage(error)}`)
      return null
    }
    const key = rootKey(root)
    const existing = this.states.get(key)
    if (existing) {
      if (!existing.closed && existing.watcher === null) this.startWatcher(existing)
      return existing.root
    }
    if (!this.graphExists(root)) {
      safeLog(this.logger, 'debug', `skipping ${root}: graphify-out/graph.json not found`)
      return null
    }
    const state: ProjectState = {
      root,
      key,
      watcher: null,
      timer: undefined,
      lastChangeAt: 0,
      lastRunStartedAt: null,
      running: false,
      pending: false,
      closed: false,
    }
    this.states.set(key, state)
    this.startWatcher(state)
    if (state.watcher === null) {
      // Without a watcher there is nothing to observe; drop the state so a later
      // observation can retry.
      if (state.timer === undefined && !state.running) {
        state.closed = true
        this.states.delete(key)
      }
      return null
    }
    return state.root
  }

  /**
   * Handles one `agent/created` payload by observing `agent.session.header.cwd`.
   *
   * @param payload - Raw event payload; malformed values are ignored.
   * @returns Canonical watched root, or `null` when nothing was observed.
   */
  observeAgentPayload(payload: unknown): string | null {
    if (this.isDisposed) return null
    const cwd = extractAgentCwd(payload)
    if (!cwd) return null
    return this.observeRoot(cwd)
  }

  /**
   * Observes roots of workspaces listed by `ctx.get('workspaceRegistry')`
   * (`list()`, `environments.mainDirectory(defaultEnvironmentId)`, session
   * headers and a plain `mainDirectory` fallback).
   *
   * @param registry - Workspace registry service or compatible object.
   * @returns Canonical roots attached or already watched from this scan.
   */
  observeWorkspaceRegistry(registry: unknown): string[] {
    const attached: string[] = []
    if (this.isDisposed || !registry || typeof registry !== 'object') return attached
    const source = registry as {
      list?: () => unknown
      environments?: { mainDirectory?: (id: unknown) => unknown }
    }
    let workspaces: unknown
    try {
      workspaces = typeof source.list === 'function' ? source.list() : []
    } catch (error) {
      safeLog(this.logger, 'warn', `cannot list workspaces for auto-index: ${errorMessage(error)}`)
      return attached
    }
    if (!Array.isArray(workspaces)) return attached
    const seen = new Set<string>()
    for (const workspace of workspaces) {
      for (const candidate of this.workspaceRoots(source, workspace)) {
        if (seen.has(candidate)) continue
        seen.add(candidate)
        const root = this.observeRoot(candidate)
        if (root !== null && !attached.includes(root)) attached.push(root)
      }
    }
    return attached
  }

  /**
   * Observes cwds of live agents from `ctx.get('agents').list()`.
   *
   * @param agents - Agent registry service or compatible object/array.
   * @returns Canonical roots attached or already watched from this scan.
   */
  observeAgents(agents: unknown): string[] {
    const attached: string[] = []
    if (this.isDisposed || !agents || typeof agents !== 'object') return attached
    let list: unknown
    try {
      if (Array.isArray(agents)) list = agents
      else {
        const source = agents as { list?: () => unknown }
        list = typeof source.list === 'function' ? source.list() : []
      }
    } catch (error) {
      safeLog(this.logger, 'warn', `cannot list live agents for auto-index: ${errorMessage(error)}`)
      return attached
    }
    if (!Array.isArray(list)) return attached
    for (const agent of list) {
      const root = this.observeAgentPayload({ agent })
      if (root !== null && !attached.includes(root)) attached.push(root)
    }
    return attached
  }

  /**
   * Clears all timers, closes all watchers, and ignores every late callback or
   * in-flight run completion. Safe to call more than once.
   */
  dispose(): void {
    if (this.isDisposed) return
    this.isDisposed = true
    for (const state of this.states.values()) {
      state.closed = true
      state.pending = false
      const timer = state.timer
      state.timer = undefined
      if (timer && timer.handle !== undefined) {
        try {
          this.clearTimer(timer.handle)
        } catch {
          // Timer may have already fired or been cleared.
        }
      }
      const watcher = state.watcher
      state.watcher = null
      if (watcher) {
        try {
          watcher.close()
        } catch {
          // Watcher may already be closed after an error.
        }
      }
    }
    this.states.clear()
  }

  // ---- internals -----------------------------------------------------------

  private resolveRoot(rawRoot: string): string {
    let root = path.resolve(rawRoot)
    if (this.resolver && typeof this.resolver.resolve === 'function') {
      try {
        const resolved = this.resolver.resolve({ agentCwd: rawRoot })
        if (
          resolved &&
          resolved.hasGraph &&
          typeof resolved.projectRoot === 'string' &&
          resolved.projectRoot.trim()
        ) {
          root = path.resolve(resolved.projectRoot)
        }
      } catch (error) {
        safeLog(this.logger, 'debug', `project resolution failed for ${rawRoot}: ${errorMessage(error)}`)
      }
    }
    return root
  }

  private graphExists(root: string): boolean {
    try {
      return fs.existsSync(path.join(root, 'graphify-out', 'graph.json'))
    } catch {
      return false
    }
  }

  private workspaceRoots(
    registry: { environments?: { mainDirectory?: (id: unknown) => unknown } },
    workspace: unknown,
  ): string[] {
    const roots: string[] = []
    if (!workspace || typeof workspace !== 'object') return roots
    const ws = workspace as Record<string, unknown>
    try {
      const envId = ws.defaultEnvironmentId
      const mainDirectory =
        envId === undefined ? undefined : registry.environments?.mainDirectory?.(envId)
      if (typeof mainDirectory === 'string' && mainDirectory.trim()) roots.push(mainDirectory.trim())
    } catch (error) {
      safeLog(this.logger, 'debug', `auto-index ignored workspace environment: ${errorMessage(error)}`)
    }
    for (const key of ['mainDirectory', 'path'] as const) {
      const value = ws[key]
      if (typeof value === 'string' && value.trim()) roots.push(value.trim())
    }
    try {
      const getSessionHeaders = ws.getSessionHeaders
      const headers = typeof getSessionHeaders === 'function' ? getSessionHeaders.call(workspace) : []
      if (Array.isArray(headers)) {
        for (const header of headers) {
          const cwd =
            header && typeof header === 'object' ? (header as { cwd?: unknown }).cwd : undefined
          if (typeof cwd === 'string' && cwd.trim()) roots.push(cwd.trim())
        }
      }
    } catch (error) {
      safeLog(this.logger, 'debug', `auto-index ignored workspace session headers: ${errorMessage(error)}`)
    }
    return roots
  }

  private startWatcher(state: ProjectState): void {
    const watchImpl = this.watchImpl
    if (this.isDisposed || state.closed || !watchImpl || state.watcher !== null) return
    let active = true
    let created: AutoIndexWatcher | null
    try {
      created = watchImpl(state.root, { recursive: true }, (eventType, filename) => {
        // A watcher closed by error or disposal never schedules work again.
        if (!active || this.isDisposed || state.closed) return
        this.handleWatchEvent(state, eventType, filename)
      })
    } catch (error) {
      safeLog(this.logger, 'warn', `cannot watch ${state.root}: ${errorMessage(error)}`)
      return
    }
    if (!created || typeof created.close !== 'function') {
      safeLog(this.logger, 'warn', `cannot watch ${state.root}: fs.watch returned no handle`)
      return
    }
    const watcher: AutoIndexWatcher = created
    state.watcher = watcher
    try {
      watcher.on?.('error', (error: unknown) => {
        active = false
        if (state.watcher === watcher) state.watcher = null
        safeLog(this.logger, 'warn', `file watch error for ${state.root}: ${errorMessage(error)}`)
        try {
          watcher.close()
        } catch {
          // Already closed.
        }
      })
    } catch (error) {
      active = false
      state.watcher = null
      try {
        watcher.close()
      } catch {
        // Already closed.
      }
      safeLog(this.logger, 'warn', `cannot watch ${state.root} for errors: ${errorMessage(error)}`)
      return
    }
    safeLog(
      this.logger,
      'debug',
      `watching ${state.root} (debounce ${this.debounceMs}ms, minInterval ${this.minIntervalMs}ms)`,
    )
  }

  private handleWatchEvent(state: ProjectState, _eventType: string, filename: string | null): void {
    if (this.isDisposed || state.closed || state.watcher === null) return
    const rawName = filename == null ? null : String(filename)
    if (rawName !== null && isIgnoredWatchPath(rawName)) return
    const nameless = rawName === null || rawName === ''
    // A nameless event during our own run cannot be attributed to a path; ignore it
    // so graphify's graphify-out writes cannot retrigger the update.
    if (nameless && state.running) return
    if (!this.graphExists(state.root)) {
      safeLog(
        this.logger,
        'debug',
        `ignoring change in ${state.root}: graphify-out/graph.json no longer exists`,
      )
      return
    }
    state.lastChangeAt = this.now()
    if (state.running) {
      state.pending = true
      return
    }
    this.schedule(state)
  }

  private clearProjectTimer(state: ProjectState): void {
    const timer = state.timer
    state.timer = undefined
    if (timer && timer.handle !== undefined) {
      try {
        this.clearTimer(timer.handle)
      } catch {
        // Timer may have already fired.
      }
    }
  }

  private schedule(state: ProjectState): void {
    if (this.isDisposed || state.closed || state.running) return
    this.clearProjectTimer(state)
    const now = this.now()
    const debounceDue = state.lastChangeAt + this.debounceMs
    const intervalDue =
      state.lastRunStartedAt === null ? debounceDue : state.lastRunStartedAt + this.minIntervalMs
    const dueAt = Math.max(debounceDue, intervalDue)
    const wait = Math.max(0, dueAt - now)
    const timer: ProjectTimer = { handle: undefined }
    state.timer = timer
    try {
      timer.handle = this.setTimer(() => {
        if (state.timer === timer) state.timer = undefined
        this.fire(state)
      }, wait)
    } catch (error) {
      if (state.timer === timer) state.timer = undefined
      safeLog(this.logger, 'warn', `cannot schedule auto-index for ${state.root}: ${errorMessage(error)}`)
    }
  }

  private fire(state: ProjectState): void {
    if (this.isDisposed || state.closed) return
    if (state.running) {
      state.pending = true
      return
    }
    if (!this.graphExists(state.root)) {
      state.pending = false
      safeLog(
        this.logger,
        'debug',
        `skipping auto-index update for ${state.root}: graphify-out/graph.json not found`,
      )
      return
    }
    state.pending = false
    state.running = true
    state.lastRunStartedAt = this.now()
    const request: BuildRequest = { mode: 'update', projectRoot: state.root }
    let pendingRun: Promise<CliOpResult>
    try {
      pendingRun = Promise.resolve(this.runImpl(this.config, request))
    } catch (error) {
      pendingRun = Promise.reject(error)
    }
    safeLog(this.logger, 'debug', `auto update started for ${state.root}`)
    const finish = async (): Promise<void> => {
      try {
        const result = await pendingRun
        if (this.isDisposed || state.closed) return
        if (result && result.ok) {
          const summary = summarizeText(result.text)
          safeLog(
            this.logger,
            'info',
            `auto update finished for ${state.root}${summary ? `: ${summary}` : ''}`,
          )
        } else {
          const exitCode =
            result && typeof result.exitCode === 'number' ? ` (exit ${result.exitCode})` : ''
          const summary = summarizeText(result ? result.text : '')
          safeLog(
            this.logger,
            'warn',
            `auto update failed for ${state.root}${exitCode}${summary ? `: ${summary}` : ''}`,
          )
        }
      } catch (error) {
        if (this.isDisposed || state.closed) return
        safeLog(this.logger, 'warn', `auto update failed for ${state.root}: ${errorMessage(error)}`)
      } finally {
        state.running = false
        if (!this.isDisposed && !state.closed && state.pending) {
          state.pending = false
          this.schedule(state)
        }
      }
    }
    void finish().catch((error: unknown) => {
      safeLog(
        this.logger,
        'warn',
        `auto update bookkeeping error for ${state.root}: ${errorMessage(error)}`,
      )
    })
  }
}

/** Dependencies for {@link registerAutoIndex}. */
export interface AutoIndexRegisterDeps {
  config: Config
  resolver: ProjectResolver
  logger?: AutoIndexLogger
  /** Optional injection points for deterministic tests; production uses Node fs/timers and the real CLI. */
  runtime?: AutoIndexRuntime
}

const NOOP = (): void => {}

/**
 * Wires optional edit-triggered auto indexing into the DSH plugin lifecycle.
 *
 * Subscribes to `agent/created` (serial event; this listener is synchronous and
 * never throws), seeds projects from `ctx.get('workspaceRegistry')` and
 * `ctx.get('agents')` when those optional services exist, and returns a
 * disposer that releases listeners, watchers and timers. Missing `ctx.on`,
 * missing `ctx.get`, missing `fs.watch`, or `autoIndex.mode !== 'watch'` degrade
 * to a safe no-op.
 *
 * @param ctx - Cordis context of the plugin fiber.
 * @param deps - Plugin config, project resolver, logger and optional runtime overrides.
 * @returns Disposer releasing the subscription and the scheduler; safe to call twice.
 */
export function registerAutoIndex(ctx: Context, deps: AutoIndexRegisterDeps): () => void {
  const logger = deps?.logger
  let settings: AutoIndexSettings
  try {
    settings = resolveAutoIndexSettings(deps?.config)
  } catch {
    settings = { ...DEFAULT_AUTO_INDEX_SETTINGS }
  }
  if (settings.mode !== 'watch') {
    safeLog(logger, 'debug', 'disabled (set autoIndex.mode to "watch" to enable)')
    return NOOP
  }
  const runtime: AutoIndexRuntime = deps?.runtime ?? {}
  const watchImpl: AutoIndexWatch | null =
    runtime.watch === null
      ? null
      : typeof runtime.watch === 'function'
        ? runtime.watch
        : typeof fs.watch === 'function'
          ? defaultWatch
          : null
  if (watchImpl === null) {
    safeLog(logger, 'warn', 'disabled: Node fs.watch is unavailable in this runtime')
    return NOOP
  }
  let scheduler: AutoIndexScheduler
  try {
    scheduler = new AutoIndexScheduler({
      config: deps.config,
      resolver: deps.resolver,
      logger,
      debounceMs: settings.debounceMs,
      minIntervalMs: settings.minIntervalMs,
      now: runtime.now,
      run: runtime.run,
      watch: watchImpl,
      setTimeout: runtime.setTimeout,
      clearTimeout: runtime.clearTimeout,
    })
  } catch (error) {
    safeLog(logger, 'warn', `disabled: cannot create scheduler: ${errorMessage(error)}`)
    return NOOP
  }

  const readService = (name: string): unknown => {
    try {
      const get = (ctx as unknown as { get?: (serviceName: string) => unknown } | null | undefined)?.get
      return typeof get === 'function' ? get.call(ctx, name) : undefined
    } catch {
      return undefined
    }
  }
  const discover = (): void => {
    try {
      scheduler.observeWorkspaceRegistry(readService('workspaceRegistry'))
    } catch (error) {
      safeLog(logger, 'warn', `workspace discovery failed: ${errorMessage(error)}`)
    }
    try {
      scheduler.observeAgents(readService('agents'))
    } catch (error) {
      safeLog(logger, 'warn', `agent discovery failed: ${errorMessage(error)}`)
    }
  }

  const disposers: Array<() => void> = []
  const on = (ctx as unknown as { on?: (event: string, listener: (payload: unknown) => void) => unknown } | null | undefined)?.on
  if (typeof on === 'function') {
    try {
      // `agent/created` is a serial event: a throw would fail agent creation, so the
      // listener is synchronous and swallows all discovery failures.
      const off = on.call(ctx, 'agent/created', (payload: unknown) => {
        try {
          scheduler.observeAgentPayload(payload)
          discover()
        } catch (error) {
          safeLog(logger, 'warn', `agent discovery failed: ${errorMessage(error)}`)
        }
      })
      if (typeof off === 'function') disposers.push(off as () => void)
    } catch (error) {
      safeLog(logger, 'warn', `cannot subscribe to agent/created: ${errorMessage(error)}`)
    }
  } else {
    safeLog(logger, 'debug', 'ctx.on is unavailable; relying on workspace discovery only')
  }

  discover()

  let released = false
  const release = (): void => {
    if (released) return
    released = true
    for (const off of disposers.splice(0)) {
      try {
        off()
      } catch {
        // Listener may already be removed with its fiber.
      }
    }
    try {
      scheduler.dispose()
    } catch {
      // Disposal must never throw during plugin unload.
    }
  }
  // Owning the cleanup as a Cordis effect makes plugin unload safe even when the
  // caller only uses `ctx.effect` around registration and never invokes the
  // returned disposer directly. Release stays idempotent for callers that do.
  try {
    const effect = (ctx as unknown as { effect?: (execute: () => () => void) => unknown } | null | undefined)?.effect
    if (typeof effect === 'function') {
      effect.call(ctx, () => () => {
        release()
      })
    }
  } catch (error) {
    safeLog(logger, 'debug', `ctx.effect hook unavailable: ${errorMessage(error)}`)
  }
  return release
}
