import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Config } from './config.ts'
import type { ProjectResolver } from './project-resolver.ts'
import { resolveCliRuntime, runGraphifyBuild } from './cli-ops.ts'
import type { BuildRequest, CliOpResult } from './cli-ops.ts'
import { checkGraphFreshness } from './freshness.ts'
import type { BuildJobManager, BuildJobMode } from './build-jobs.ts'

/**
 * Auto-index activation mode.
 * - `auto`: watch all registered workspaces, auto-build missing graphs for new
 *   workspaces / newly opened sessions, and refresh existing graphs after edits.
 * - `watch`: legacy mode that only watches workspaces which already have a graph.
 */
export type AutoIndexMode = 'off' | 'watch' | 'auto'

/** Normalized `config.autoIndex` values used by the watcher scheduler. */
export interface AutoIndexSettings {
  mode: AutoIndexMode
  debounceMs: number
  minIntervalMs: number
  autoBuild: boolean
  autoBuildDelayMs: number
  maxConcurrentRuns: number
  maxAutoBuildFiles: number
  discoverIntervalMs: number
}

/** Optional logger shape shared with the rest of the plugin. */
export interface AutoIndexLogger {
  debug?(...args: unknown[]): void
  info?(...args: unknown[]): void
  warn?(...args: unknown[]): void
}

/** Defaults frozen by `docs/CONTRACTS.md`. */
export const DEFAULT_AUTO_INDEX_SETTINGS: Readonly<AutoIndexSettings> = Object.freeze({
  mode: 'auto',
  debounceMs: 5000,
  minIntervalMs: 15000,
  autoBuild: true,
  autoBuildDelayMs: 1500,
  maxConcurrentRuns: 1,
  maxAutoBuildFiles: 30000,
  discoverIntervalMs: 5000,
})

const DEFAULT_DEBOUNCE_MS = 5000
const DEFAULT_MIN_INTERVAL_MS = 15000
const DEFAULT_AUTO_BUILD_DELAY_MS = 1500
const DEFAULT_DISCOVER_INTERVAL_MS = 5000
const MAX_LOG_TEXT = 400

function normalizeDelay(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return fallback
  return Math.floor(value)
}

/**
 * Reads and validates `config.autoIndex`. Unknown or malformed values fall back
 * to the contract defaults (`auto`).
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
  const mode: AutoIndexMode =
    record.mode === 'off' || record.mode === 'watch' || record.mode === 'auto'
      ? record.mode
      : DEFAULT_AUTO_INDEX_SETTINGS.mode
  const rawConcurrency = record.maxConcurrentRuns
  const maxConcurrentRuns =
    typeof rawConcurrency === 'number' && Number.isFinite(rawConcurrency) && Number.isInteger(rawConcurrency) && rawConcurrency >= 1
      ? rawConcurrency
      : DEFAULT_AUTO_INDEX_SETTINGS.maxConcurrentRuns
  return {
    mode,
    debounceMs: normalizeDelay(record.debounceMs, DEFAULT_DEBOUNCE_MS),
    minIntervalMs: normalizeDelay(record.minIntervalMs, DEFAULT_MIN_INTERVAL_MS),
    autoBuild: record.autoBuild !== false,
    autoBuildDelayMs: normalizeDelay(record.autoBuildDelayMs, DEFAULT_AUTO_BUILD_DELAY_MS),
    maxConcurrentRuns,
    maxAutoBuildFiles: normalizeDelay(record.maxAutoBuildFiles, DEFAULT_AUTO_INDEX_SETTINGS.maxAutoBuildFiles),
    discoverIntervalMs: normalizeDelay(record.discoverIntervalMs, DEFAULT_DISCOVER_INTERVAL_MS),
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

// Directories skipped when estimating a graph-less workspace's size for the
// eager-bootstrap limit. Kept narrower than the watch filter so generated
// `lib/` or `dist/` trees that may be source still count.
const AUTO_BUILD_COUNT_SKIP = new Set([
  'graphify-out',
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  '.dsh',
  '.venv',
  'venv',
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
  /** Injected CLI availability probe; production resolves the real Graphify CLI. */
  isCliAvailable?: () => boolean
  /** Injected freshness probe; production calls `checkGraphFreshness`. */
  checkFreshness?: (root: string) => AutoIndexFreshness
  /** Shared background job manager; when present auto runs reuse build-job state and logs. */
  jobs?: BuildJobManager
  /** Auto mode: path of the known-workspace baseline file (tests inject a temp path). */
  stateFile?: string
  /** `null` explicitly disables watching (used to exercise the no-capability path). */
  watch?: AutoIndexWatch | null
  setTimeout?: (callback: () => void, milliseconds: number) => unknown
  clearTimeout?: (handle: unknown) => void
}

/** Minimal freshness shape consumed by the auto-index scheduler. */
export interface AutoIndexFreshness {
  state: 'fresh' | 'stale' | 'unknown'
  reason?: string
  autoUpdateEligible?: boolean
  autoUpdateBlockReason?: string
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
  queued: boolean
  pending: boolean
  attachChecked: boolean
  bootstrapBlocked: boolean
  closed: boolean
}

function rootKey(root: string): string {
  return process.platform === 'win32' ? root.toLowerCase() : root
}

function workspaceRootsFor(
  registry: { environments?: { mainDirectory?: (id: unknown) => unknown } },
  workspace: unknown,
  logger?: AutoIndexLogger,
  includeSessionHeaders = true,
): string[] {
  const roots: string[] = []
  if (!workspace || typeof workspace !== 'object') return roots
  const ws = workspace as Record<string, unknown>
  try {
    const envId = ws.defaultEnvironmentId
    const mainDirectory = envId === undefined ? undefined : registry.environments?.mainDirectory?.(envId)
    if (typeof mainDirectory === 'string' && mainDirectory.trim()) roots.push(mainDirectory.trim())
  } catch (error) {
    safeLog(logger, 'debug', `auto-index ignored workspace environment: ${errorMessage(error)}`)
  }
  for (const key of ['mainDirectory', 'path'] as const) {
    const value = ws[key]
    if (typeof value === 'string' && value.trim()) roots.push(value.trim())
  }
  if (includeSessionHeaders) {
    try {
      const getSessionHeaders = ws.getSessionHeaders
      const headers = typeof getSessionHeaders === 'function' ? getSessionHeaders.call(workspace) : []
      if (Array.isArray(headers)) {
        for (const header of headers) {
          const cwd = header && typeof header === 'object' ? (header as { cwd?: unknown }).cwd : undefined
          if (typeof cwd === 'string' && cwd.trim()) roots.push(cwd.trim())
        }
      }
    } catch (error) {
      safeLog(logger, 'debug', `auto-index ignored workspace session headers: ${errorMessage(error)}`)
    }
  }
  return roots
}

function collectWorkspaceRoots(
  registry: unknown,
  logger: AutoIndexLogger | undefined,
  includeSessionHeaders: boolean,
): string[] | null {
  if (!registry || typeof registry !== 'object') return []
  const source = registry as {
    list?: () => unknown
    environments?: { mainDirectory?: (id: unknown) => unknown }
  }
  let workspaces: unknown
  try {
    workspaces = typeof source.list === 'function' ? source.list() : []
  } catch (error) {
    safeLog(logger, 'warn', `cannot list workspaces for auto-index: ${errorMessage(error)}`)
    return null
  }
  if (!Array.isArray(workspaces)) return []
  const roots: string[] = []
  const seen = new Set<string>()
  for (const workspace of workspaces) {
    for (const candidate of workspaceRootsFor(source, workspace, logger, includeSessionHeaders)) {
      if (seen.has(candidate)) continue
      seen.add(candidate)
      roots.push(candidate)
    }
  }
  return roots
}

/**
 * Workspace and session roots exposed by an injected workspace registry.
 * Returns `null` when the registry cannot be listed (callers treat that as
 * unknown, not empty).
 */
export function listWorkspaceRoots(registry: unknown, logger?: AutoIndexLogger): string[] | null {
  return collectWorkspaceRoots(registry, logger, true)
}

/**
 * Only the registered workspace main directories (no session cwds). Used to
 * detect newly created workspaces without treating a new session in an old
 * workspace as a new workspace.
 */
export function listWorkspaceMainRoots(registry: unknown, logger?: AutoIndexLogger): string[] | null {
  return collectWorkspaceRoots(registry, logger, false)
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
  private readonly runImpl: ((config: Config, request: BuildRequest) => Promise<CliOpResult>) | null
  private readonly watchImpl: AutoIndexWatch | null
  private readonly setTimer: (callback: () => void, milliseconds: number) => unknown
  private readonly clearTimer: (handle: unknown) => void
  private readonly jobs: BuildJobManager | undefined
  private readonly isCliAvailable: () => boolean
  private readonly checkFreshness: (root: string) => AutoIndexFreshness
  /** `auto` enables bootstrap builds; `watch` keeps the legacy watch-only behavior. */
  readonly mode: AutoIndexMode
  /** Whether a missing graph may be built automatically (auto mode only). */
  readonly autoBuild: boolean
  /** Delay before a requested bootstrap build starts. */
  readonly autoBuildDelayMs: number
  /** Maximum concurrent auto runs across all roots. */
  readonly maxConcurrentRuns: number
  /** Auto mode: skip eager bootstrap when a workspace has more files than this. */
  readonly maxAutoBuildFiles: number
  /** Debounce window in milliseconds; from `config.autoIndex.debounceMs` unless overridden. */
  readonly debounceMs: number
  /** Minimum start-to-start spacing between auto runs for one root. */
  readonly minIntervalMs: number
  private readonly states = new Map<string, ProjectState>()
  private readonly runQueue: ProjectState[] = []
  private activeRuns = 0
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
    this.runImpl = typeof options.run === 'function' ? options.run : null
    this.jobs = options.jobs
    this.mode = settings.mode === 'auto' ? 'auto' : settings.mode === 'watch' ? 'watch' : 'off'
    this.autoBuild = settings.autoBuild
    this.autoBuildDelayMs = settings.autoBuildDelayMs
    this.maxConcurrentRuns = settings.maxConcurrentRuns
    this.maxAutoBuildFiles = settings.maxAutoBuildFiles
    this.isCliAvailable =
      typeof options.isCliAvailable === 'function'
        ? options.isCliAvailable
        : () => {
            if (this.runImpl) return true
            try {
              return resolveCliRuntime(this.config).available
            } catch {
              return true
            }
          }
    this.checkFreshness =
      typeof options.checkFreshness === 'function'
        ? options.checkFreshness
        : (root) => {
            const graphJsonPath = path.join(root, 'graphify-out', 'graph.json')
            const info = checkGraphFreshness(
              {
                projectRoot: root,
                graphJsonPath,
                graphDir: path.dirname(graphJsonPath),
                hasGraph: true,
              },
              { maxScanFiles: 20000 },
            )
            return {
              state: info.state,
              reason: info.reason,
              autoUpdateEligible: info.autoUpdateEligible,
              autoUpdateBlockReason: info.autoUpdateBlockReason,
            }
          }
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
   * Starts watching one candidate project root. In `watch` mode a graph must
   * already exist. In `auto` mode graph-less roots are watched too: a new
   * workspace or a session opened in that workspace requests a bootstrap build,
   * and a file change schedules one after the debounce window.
   *
   * @param rawRoot - Session cwd or workspace directory.
   * @param options - `autoBuild: true` requests a bootstrap build when no graph exists.
   * @returns Canonical watched root, or `null` when skipped, disposed, or watch failed.
   */
  observeRoot(rawRoot: unknown, options: { autoBuild?: boolean } = {}): string | null {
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
      if (existing.closed) return null
      if (this.mode === 'auto' && this.graphExists(existing.root) && !existing.attachChecked) {
        existing.attachChecked = true
        this.checkAttachFreshness(existing)
      }
      if (options.autoBuild === true) this.requestBootstrap(existing)
      return existing.root
    }
    const hasGraph = this.graphExists(root)
    if (!hasGraph && !(this.mode === 'auto' && this.autoBuild)) {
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
      queued: false,
      pending: false,
      attachChecked: hasGraph,
      bootstrapBlocked: false,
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
    if (hasGraph) {
      if (this.mode === 'auto') this.checkAttachFreshness(state)
    } else if (options.autoBuild === true) {
      this.requestBootstrap(state)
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
    return this.observeRoot(cwd, { autoBuild: true })
  }

  /**
   * Observes roots of workspaces listed by `ctx.get('workspaceRegistry')`
   * (`list()`, `environments.mainDirectory(defaultEnvironmentId)`, session
   * headers and a plain `mainDirectory` fallback).
   *
   * @param registry - Workspace registry service or compatible object.
   * @returns Canonical roots attached or already watched from this scan.
   */
  observeWorkspaceRegistry(
    registry: unknown,
    options: { autoBuild?: (root: string) => boolean } = {},
  ): string[] {
    const attached: string[] = []
    if (this.isDisposed || !registry || typeof registry !== 'object') return attached
    const roots = listWorkspaceRoots(registry, this.logger)
    if (roots === null) return attached
    for (const candidate of roots) {
      const autoBuild = options.autoBuild ? options.autoBuild(candidate) === true : false
      const root = this.observeRoot(candidate, { autoBuild })
      if (root !== null && !attached.includes(root)) attached.push(root)
    }
    return attached
  }

  /**
   * Observes cwds of live agents from `ctx.get('agents').list()`.
   *
   * @param agents - Agent registry service or compatible object/array.
   * @returns Canonical roots attached or already watched from this scan.
   */
  observeAgents(agents: unknown, options: { autoBuild?: boolean } = {}): string[] {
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
      const cwd = extractAgentCwd({ agent })
      if (!cwd) continue
      // Existing live agents found by registry discovery do not eagerly build
      // graph-less baseline workspaces; a new `agent/created` event or an edit
      // still does. This keeps a plugin reload from launching large builds for
      // every session that happened to be open.
      const root = this.observeRoot(cwd, { autoBuild: options.autoBuild === true })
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
    this.runQueue.splice(0)
    for (const state of this.states.values()) {
      state.closed = true
      state.pending = false
      state.queued = false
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

  /** An empty workspace is not worth a graph yet; the first file event builds it. */
  private directoryEmpty(root: string): boolean {
    try {
      const entries = fs.readdirSync(root, { withFileTypes: true })
      return entries.length === 0
    } catch {
      return false
    }
  }

  /** Counts files (bounded by `limit + 1`) outside dependency/VCS directories. */
  private countFilesUpTo(root: string, limit: number): number {
    let count = 0
    const stack: string[] = [root]
    while (stack.length > 0) {
      const dir = stack.pop()!
      let entries: fs.Dirent[]
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (!AUTO_BUILD_COUNT_SKIP.has(entry.name.toLowerCase())) stack.push(path.join(dir, entry.name))
        } else {
          count += 1
          if (count > limit) return count
        }
      }
    }
    return count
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
    // Directory-only events (for example a directory mtime change caused by the
    // indexer itself) carry no source content change; the file event that
    // matters is reported separately. Ignoring them avoids a redundant
    // follow-up update right after a build.
    if (rawName !== null && rawName !== '') {
      try {
        if (fs.statSync(path.resolve(state.root, rawName)).isDirectory()) return
      } catch {
        // Deleted paths and unresolvable names are treated as real changes.
      }
    }
    const nameless = rawName === null || rawName === ''
    // A nameless event during our own run cannot be attributed to a path; ignore it
    // so graphify's graphify-out writes cannot retrigger the update.
    if (nameless && (state.running || state.queued)) return
    const hasGraph = this.graphExists(state.root)
    if (!hasGraph && !(this.mode === 'auto' && this.autoBuild)) {
      safeLog(
        this.logger,
        'debug',
        `ignoring change in ${state.root}: graphify-out/graph.json no longer exists`,
      )
      return
    }
    state.lastChangeAt = this.now()
    if (state.running || state.queued) {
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

  private schedule(state: ProjectState, delayOverride?: number): void {
    if (this.isDisposed || state.closed || state.running || state.queued) return
    this.clearProjectTimer(state)
    const now = this.now()
    const baseDelay = delayOverride === undefined ? this.debounceMs : Math.max(0, delayOverride)
    const debounceDue = state.lastChangeAt + baseDelay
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
    if (state.running || state.queued) {
      state.pending = true
      return
    }
    if (this.activeRuns >= this.maxConcurrentRuns) {
      state.queued = true
      if (!this.runQueue.includes(state)) this.runQueue.push(state)
      return
    }
    this.startRun(state)
  }

  private requestBootstrap(state: ProjectState): void {
    if (this.isDisposed || state.closed || this.mode !== 'auto' || !this.autoBuild) return
    if (this.graphExists(state.root)) {
      if (!state.attachChecked) {
        state.attachChecked = true
        this.checkAttachFreshness(state)
      }
      return
    }
    if (state.running || state.queued) return
    state.lastChangeAt = this.now()
    this.schedule(state, this.autoBuildDelayMs)
  }

  private checkAttachFreshness(state: ProjectState): void {
    if (this.isDisposed || state.closed || this.mode !== 'auto') return
    if (!this.graphExists(state.root)) return
    let info: AutoIndexFreshness
    try {
      info = this.checkFreshness(state.root)
    } catch (error) {
      safeLog(this.logger, 'debug', `freshness check failed for ${state.root}: ${errorMessage(error)}`)
      return
    }
    if (!info || info.state !== 'stale') return
    if (info.autoUpdateEligible === false) {
      safeLog(
        this.logger,
        'info',
        `graph is stale for ${state.root} but cannot be auto-updated: ${
          info.autoUpdateBlockReason ?? info.reason ?? 'non-code changes require a full refresh'
        }`,
      )
      return
    }
    safeLog(this.logger, 'info', `graph is stale for ${state.root}; scheduling auto update`)
    state.lastChangeAt = this.now()
    this.schedule(state)
  }

  private canRunCli(): boolean {
    try {
      return this.isCliAvailable()
    } catch {
      return true
    }
  }

  private async execute(request: BuildRequest): Promise<CliOpResult> {
    if (this.runImpl) return this.runImpl(this.config, request)
    if (this.jobs) {
      try {
        // Mark the job as automatic so the shared manager keeps it LLM-free:
        // cached scope plan is reused, and no AI scope review runs.
        const started = this.jobs.start(request.projectRoot, request.mode as BuildJobMode, { auto: true })
        const view = await this.jobs.waitForJob(request.projectRoot, started.job.id)
        if (!view) return { ok: false, exitCode: null, text: 'auto build job did not settle' }
        const ok = view.status === 'succeeded'
        return {
          ok,
          exitCode: view.exitCode ?? null,
          text: view.error || (ok ? `job ${view.mode} ${view.status}` : `job ${view.status}`),
        }
      } catch (error) {
        return { ok: false, exitCode: null, text: errorMessage(error) }
      }
    }
    return runGraphifyBuild(this.config, request)
  }

  private drainQueue(): void {
    while (!this.isDisposed && this.activeRuns < this.maxConcurrentRuns && this.runQueue.length > 0) {
      const next = this.runQueue.shift()!
      if (next.queued) next.queued = false
      if (next.closed || next.running || this.states.get(next.key) !== next) continue
      this.startRun(next)
    }
  }

  private startRun(state: ProjectState): void {
    state.pending = false
    const hasGraph = this.graphExists(state.root)
    let buildMode: BuildJobMode
    if (hasGraph) {
      buildMode = 'update'
    } else if (this.mode === 'auto' && this.autoBuild) {
      if (state.bootstrapBlocked) return
      if (this.directoryEmpty(state.root)) {
        safeLog(this.logger, 'debug', `auto build deferred for empty workspace ${state.root}`)
        return
      }
      if (this.maxAutoBuildFiles > 0) {
        const files = this.countFilesUpTo(state.root, this.maxAutoBuildFiles)
        if (files > this.maxAutoBuildFiles) {
          state.bootstrapBlocked = true
          safeLog(
            this.logger,
            'warn',
            `auto build skipped for ${state.root}: more than ${this.maxAutoBuildFiles} files; run a build manually or raise autoIndex.maxAutoBuildFiles`,
          )
          return
        }
      }
      buildMode = 'code'
    } else {
      state.pending = false
      safeLog(
        this.logger,
        'debug',
        `skipping auto-index update for ${state.root}: graphify-out/graph.json not found`,
      )
      return
    }
    if (!this.canRunCli()) {
      state.lastRunStartedAt = this.now()
      safeLog(
        this.logger,
        'warn',
        `skipping auto ${buildMode === 'code' ? 'build' : 'update'} for ${state.root}: Graphify CLI is not available`,
      )
      return
    }
    const label = buildMode === 'code' ? 'build' : 'update'
    state.running = true
    state.attachChecked = true
    state.lastRunStartedAt = this.now()
    this.activeRuns += 1
    const request: BuildRequest = { mode: buildMode, projectRoot: state.root, timeoutMs: 0 }
    let pendingRun: Promise<CliOpResult>
    try {
      pendingRun = Promise.resolve(this.execute(request))
    } catch (error) {
      pendingRun = Promise.reject(error)
    }
    safeLog(this.logger, 'debug', `auto ${label} started for ${state.root}`)
    const finish = async (): Promise<void> => {
      try {
        const result = await pendingRun
        if (this.isDisposed || state.closed) return
        if (result && result.ok) {
          const summary = summarizeText(result.text)
          safeLog(
            this.logger,
            'info',
            `auto ${label} finished for ${state.root}${summary ? `: ${summary}` : ''}`,
          )
        } else {
          const exitCode =
            result && typeof result.exitCode === 'number' ? ` (exit ${result.exitCode})` : ''
          const summary = summarizeText(result ? result.text : '')
          safeLog(
            this.logger,
            'warn',
            `auto ${label} failed for ${state.root}${exitCode}${summary ? `: ${summary}` : ''}`,
          )
        }
      } catch (error) {
        if (this.isDisposed || state.closed) return
        safeLog(this.logger, 'warn', `auto ${label} failed for ${state.root}: ${errorMessage(error)}`)
      } finally {
        state.running = false
        this.activeRuns = Math.max(0, this.activeRuns - 1)
        if (!this.isDisposed && !state.closed && state.pending) {
          state.pending = false
          this.schedule(state)
        }
        this.drainQueue()
      }
    }
    void finish().catch((error: unknown) => {
      safeLog(
        this.logger,
        'warn',
        `auto ${label} bookkeeping error for ${state.root}: ${errorMessage(error)}`,
      )
    })
  }
}

/** Dependencies for {@link registerAutoIndex}. */
export interface AutoIndexRegisterDeps {
  config: Config
  resolver: ProjectResolver
  logger?: AutoIndexLogger
  /** Shared background job manager (production passes the plugin-level manager). */
  jobs?: BuildJobManager
  /** Optional injection points for deterministic tests; production uses Node fs/timers and the real CLI. */
  runtime?: AutoIndexRuntime
}

const NOOP = (): void => {}

const AUTO_INDEX_STATE_VERSION = 1

/** Default baseline file for auto-mode known workspaces. */
export function defaultAutoIndexStateFile(): string {
  return path.join(os.homedir(), '.dsh', 'graphify-workbench', 'auto-index-state.json')
}

function readKnownWorkspaceRoots(file: string): Set<string> | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const record = parsed as { version?: unknown; roots?: unknown }
    if (record.version !== AUTO_INDEX_STATE_VERSION || !Array.isArray(record.roots)) return null
    const roots = new Set<string>()
    for (const entry of record.roots) {
      if (typeof entry === 'string' && entry.trim()) roots.add(rootKey(path.resolve(entry)))
    }
    return roots
  } catch {
    return null
  }
}

function writeKnownWorkspaceRoots(file: string, roots: Set<string>): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(
    file,
    `${JSON.stringify({ version: AUTO_INDEX_STATE_VERSION, roots: Array.from(roots).sort() }, null, 2)}\n`,
    'utf8',
  )
}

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
  if (settings.mode !== 'watch' && settings.mode !== 'auto') {
    safeLog(logger, 'debug', 'disabled (set autoIndex.mode to "watch" or "auto" to enable)')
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
      isCliAvailable: runtime.isCliAvailable,
      checkFreshness: runtime.checkFreshness,
      jobs: deps.jobs ?? runtime.jobs,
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
  const autoMode = settings.mode === 'auto'
  const stateFile = autoMode ? (runtime.stateFile ?? defaultAutoIndexStateFile()) : ''
  let knownWorkspaceRoots = autoMode && stateFile ? readKnownWorkspaceRoots(stateFile) : null
  let baselineReady = knownWorkspaceRoots !== null
  let released = false
  const timerSet =
    typeof runtime.setTimeout === 'function'
      ? runtime.setTimeout
      : (callback: () => void, milliseconds: number) => setTimeout(callback, milliseconds)
  const timerClear =
    typeof runtime.clearTimeout === 'function'
      ? runtime.clearTimeout
      : (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>)
  const scheduleHandle = (callback: () => void, milliseconds: number): unknown => {
    const handle = timerSet(callback, milliseconds)
    try {
      ;(handle as { unref?: () => void } | undefined)?.unref?.()
    } catch {
      // Unref is best effort (fake timers return numeric handles).
    }
    return handle
  }
  const persistKnownRoots = (): void => {
    if (!autoMode || !stateFile || knownWorkspaceRoots === null) return
    try {
      writeKnownWorkspaceRoots(stateFile, knownWorkspaceRoots)
    } catch (error) {
      safeLog(logger, 'debug', `cannot persist auto-index baseline ${stateFile}: ${errorMessage(error)}`)
    }
  }
  let domainTimer: unknown
  let periodicTimer: unknown
  const runDiscoverSafely = (): void => {
    if (released) return
    try {
      discover()
    } catch (error) {
      safeLog(logger, 'warn', `workspace discovery failed: ${errorMessage(error)}`)
    }
  }
  const discover = (): void => {
    const registry = readService('workspaceRegistry')
    let autoBuild: ((root: string) => boolean) | undefined
    if (autoMode && registry && stateFile) {
      const mainRoots = listWorkspaceMainRoots(registry, logger)
      if (mainRoots !== null) {
        const current = mainRoots.map((root) => rootKey(path.resolve(root)))
        const newRoots = new Set<string>()
        if (!baselineReady || knownWorkspaceRoots === null) {
          // First activation establishes the baseline: existing workspaces are
          // not rebuilt eagerly; a session opened in them triggers a build and
          // any later workspace registration is treated as new.
          knownWorkspaceRoots = new Set(current)
          baselineReady = true
          persistKnownRoots()
        } else {
          for (const root of current) {
            if (!knownWorkspaceRoots.has(root)) {
              knownWorkspaceRoots.add(root)
              newRoots.add(root)
            }
          }
          if (newRoots.size > 0) persistKnownRoots()
        }
        if (newRoots.size > 0) autoBuild = (rawRoot) => newRoots.has(rootKey(path.resolve(rawRoot)))
      }
    }
    try {
      scheduler.observeWorkspaceRegistry(registry, { autoBuild })
    } catch (error) {
      safeLog(logger, 'warn', `workspace discovery failed: ${errorMessage(error)}`)
    }
    try {
      scheduler.observeAgents(readService('agents'), { autoBuild: false })
    } catch (error) {
      safeLog(logger, 'warn', `agent discovery failed: ${errorMessage(error)}`)
    }
  }
  const scheduleDiscovery = (): void => {
    if (released || domainTimer !== undefined) return
    domainTimer = scheduleHandle(() => {
      domainTimer = undefined
      if (released) return
      runDiscoverSafely()
    }, 300)
  }
  const schedulePeriodicDiscovery = (): void => {
    if (released || !autoMode || settings.discoverIntervalMs <= 0) return
    periodicTimer = scheduleHandle(() => {
      periodicTimer = undefined
      if (released) return
      runDiscoverSafely()
      schedulePeriodicDiscovery()
    }, settings.discoverIntervalMs)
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
          runDiscoverSafely()
        } catch (error) {
          safeLog(logger, 'warn', `agent discovery failed: ${errorMessage(error)}`)
        }
      })
      if (typeof off === 'function') disposers.push(off as () => void)
    } catch (error) {
      safeLog(logger, 'warn', `cannot subscribe to agent/created: ${errorMessage(error)}`)
    }
    if (autoMode) {
      try {
        // Workspace registry writes land in the domain store; any domain change
        // triggers a debounced re-scan that detects newly created workspaces.
        const offDomain = on.call(ctx, 'domain/changed', () => {
          try {
            scheduleDiscovery()
          } catch (error) {
            safeLog(logger, 'debug', `domain change handling failed: ${errorMessage(error)}`)
          }
        })
        if (typeof offDomain === 'function') disposers.push(offDomain as () => void)
      } catch (error) {
        safeLog(logger, 'debug', `cannot subscribe to domain/changed: ${errorMessage(error)}`)
      }
    }
  } else {
    safeLog(logger, 'debug', 'ctx.on is unavailable; relying on workspace discovery only')
  }

  discover()
  schedulePeriodicDiscovery()

  const release = (): void => {
    if (released) return
    released = true
    for (const handle of [domainTimer, periodicTimer]) {
      if (handle !== undefined) {
        try {
          timerClear(handle)
        } catch {
          // Timer may have already fired.
        }
      }
    }
    domainTimer = undefined
    periodicTimer = undefined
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
