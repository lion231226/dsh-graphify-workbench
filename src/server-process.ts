import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import type { Config } from './config.ts'
import type { GraphifyCommandRequest } from './commands.ts'

/** Tested default Graphify version pinned for reproducible marketplace deployments. */
export const DEFAULT_GRAPHIFY_VERSION = '0.9.133'

/** Minimal logger surface used by runtime discovery / provisioning helpers. */
export interface RuntimeLogger {
  debug?(...args: unknown[]): void
  info?(...args: unknown[]): void
  warn?(...args: unknown[]): void
}

/** Command used to start a local Graphify process. */
export interface GraphifyCommand {
  readonly command: string
  readonly args: string[]
}

export interface RuntimeResolutionAvailable {
  readonly available: true
  readonly command: string
  readonly args: string[]
  readonly source: 'installed' | 'python' | 'uv' | 'custom'
  readonly version?: string
}

export interface RuntimeResolutionUnavailable {
  readonly available: false
  readonly reason: string
  readonly remediation: string
}

/** Structured result from attempting to discover the Graphify MCP server runtime. */
export type RuntimeResolution = RuntimeResolutionAvailable | RuntimeResolutionUnavailable

export interface CliRuntimeResolutionAvailable {
  readonly available: true
  readonly command: string
  readonly args: string[]
  readonly source: 'installed' | 'uv' | 'custom'
}

export interface CliRuntimeResolutionUnavailable {
  readonly available: false
  readonly reason: string
  readonly remediation: string
}

/** Structured result from attempting to discover the Graphify CLI runtime. */
export type CliRuntimeResolution = CliRuntimeResolutionAvailable | CliRuntimeResolutionUnavailable

/**
 * Resolves diagnostic and launch information for the Graphify MCP runtime without throwing.
 * Gracefully reports `available: false` when Graphify is not yet installed.
 */
export function resolveGraphifyRuntime(
  config: Config,
  graphPath?: string
): RuntimeResolution {
  if (config.command !== 'auto') {
    const args = [...config.args]
    if (graphPath && !args.includes('--graph') && !args.includes(graphPath)) {
      args.push('--graph', graphPath)
    }
    if (
      (config.command.startsWith('/') || config.command.startsWith('./') || config.command.startsWith('../')) &&
      !fs.existsSync(config.command)
    ) {
      return {
        available: false,
        reason: `Configured Graphify command does not exist: "${config.command}".`,
        remediation: 'Verify the path specified in `command` in your cordis.yml configuration.',
      }
    }
    return { available: true, command: config.command, args, source: 'custom' }
  }

  const installedMcp = findCommand('graphify-mcp')
  if (installedMcp) {
    const args: string[] = []
    if (graphPath) {
      args.push(graphPath)
    }
    const detectedMcpVersion = getDetectedGraphifyVersion()
    return {
      available: true,
      command: installedMcp,
      args,
      source: 'installed',
      ...(detectedMcpVersion ? { version: detectedMcpVersion } : {}),
    }
  }

  const installedPython = findInstalledGraphifyPython()
  if (installedPython) {
    const args = ['-m', 'graphify.serve']
    if (graphPath) {
      args.push(graphPath)
    }
    const detectedPyVersion = getDetectedGraphifyVersion()
    return {
      available: true,
      command: installedPython,
      args,
      source: 'python',
      ...(detectedPyVersion ? { version: detectedPyVersion } : {}),
    }
  }

  if (isCommandAvailable('uv')) {
    const version = config.graphifyVersion || DEFAULT_GRAPHIFY_VERSION
    const packageSpec = `graphifyy[mcp]==${version}`
    const args = ['run', '--with', packageSpec, '-m', 'graphify.serve']
    if (graphPath) {
      args.push(graphPath)
    }
    return {
      available: true,
      command: 'uv',
      args,
      source: 'uv',
      version,
    }
  }

  return {
    available: false,
    reason: 'Graphify runtime is not installed and uv is not available on PATH.',
    remediation: `Install Graphify with:\n  uv tool install 'graphifyy[mcp]==${DEFAULT_GRAPHIFY_VERSION}'\nor configure \`command\` in cordis.yml.`,
  }
}

/**
 * Resolves the command and arguments to launch the Graphify MCP server.
 * Throws an actionable error if the runtime is unavailable.
 */
export function resolveGraphifyCommand(
  config: Config,
  graphPath?: string,
): GraphifyCommand {
  const res = resolveGraphifyRuntime(config, graphPath)
  if (!res.available) {
    throw new Error(`${res.reason} ${res.remediation}`)
  }
  return { command: res.command, args: res.args }
}

/**
 * Resolves diagnostic and launch information for the Graphify CLI runtime without throwing.
 */
export function resolveGraphifyCliRuntime(
  config: Config,
  request: GraphifyCommandRequest
): CliRuntimeResolution {
  const operation = request.operation === 'update' ? ['update'] : []
  if (config.cliCommand) {
    return {
      available: true,
      command: config.cliCommand,
      args: [...config.cliArgs, ...operation, request.projectRoot, ...request.flags],
      source: 'custom',
    }
  }

  const installed = findCommand('graphify')
  if (installed) {
    return {
      available: true,
      command: installed,
      args: [...operation, request.projectRoot, ...request.flags],
      source: 'installed',
    }
  }

  if (isCommandAvailable('uv')) {
    const version = config.graphifyVersion || DEFAULT_GRAPHIFY_VERSION
    const packageSpec = `graphifyy==${version}`
    return {
      available: true,
      command: 'uv',
      args: ['run', '--with', packageSpec, 'graphify', ...operation, request.projectRoot, ...request.flags],
      source: 'uv',
    }
  }

  return {
    available: false,
    reason: 'Graphify CLI is not installed and uv is not available on PATH.',
    remediation: `Install Graphify with:\n  uv tool install 'graphifyy[mcp]==${DEFAULT_GRAPHIFY_VERSION}'\nor configure \`cliCommand\` in cordis.yml.`,
  }
}

/** Resolves the CLI used by the direct build and update command. */
export function resolveGraphifyCliCommand(config: Config, request: GraphifyCommandRequest): GraphifyCommand {
  const res = resolveGraphifyCliRuntime(config, request)
  if (!res.available) {
    throw new Error(`${res.reason} ${res.remediation}`)
  }
  return { command: res.command, args: res.args }
}

/** Probes for installed Graphify version via `graphify --version`. */
export function getDetectedGraphifyVersion(): string | undefined {
  const executable = findCommand('graphify') || findCommand('graphify-mcp')
  if (!executable) return undefined
  try {
    const res = spawnSync(executable, ['--version'], { encoding: 'utf8', timeout: 1000 })
    if (res.status === 0 && res.stdout) {
      const match = /(\d+\.\d+\.\d+)/.exec(res.stdout)
      if (match) return match[1]
    }
  } catch {
    // Ignore version probe errors
  }
  return undefined
}

/** Resolves the interpreter behind an installed Graphify console script. */
function findInstalledGraphifyPython(): string | undefined {
  const executable = findCommand('graphify')
  if (!executable) return undefined

  try {
    const firstLine = fs.readFileSync(executable, 'utf8').split(/\r?\n/, 1)[0]
    const match = /^#!(.+)$/.exec(firstLine)
    if (match && fs.existsSync(match[1])) {
      return match[1]
    }
  } catch {
    // A non-script launcher falls through to the uv fallback.
  }

  return undefined
}

/**
 * Inspects and returns diagnostic information regarding the resolved Graphify runtime.
 */
export function getRuntimeInfo(config: Config): {
  command: string
  source: 'installed' | 'python' | 'uv' | 'custom' | 'unknown'
  version?: string
} {
  const resolution = resolveGraphifyRuntime(config)
  if (resolution.available) {
    return {
      command: resolution.command,
      source: resolution.source,
      ...(resolution.version ? { version: resolution.version } : {}),
    }
  }

  return {
    command: config.command !== 'auto' ? config.command : 'auto',
    source: 'unknown',
  }
}

export function isCommandAvailable(cmd: string): boolean {
  return findCommand(cmd) !== undefined
}

/**
 * Home directory used for `~/.local/bin` discovery. `DSH_GRAPHIFY_HOME`
 * overrides the OS home so tests can isolate themselves from a real install.
 */
export function getGraphifyHomeDir(): string {
  const override = process.env.DSH_GRAPHIFY_HOME
  if (typeof override === 'string' && override.trim()) return override.trim()
  return os.homedir()
}

const uvToolBinCache = new Map<string, string | undefined>()

/** Parses `uv tool dir --bin` stdout: last non-empty trimmed line, or undefined. */
export function parseUvToolBinDirOutput(stdout: unknown): string | undefined {
  if (typeof stdout !== 'string') return undefined
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  return lines.length > 0 ? lines[lines.length - 1] : undefined
}

/**
 * Best-effort `uv tool dir --bin` lookup. Cached per resolved `uv` executable;
 * returns undefined when uv is absent, fails, or prints nothing usable.
 * `DSH_GRAPHIFY_UV_BIN` overrides the probed directory (used by tests and
 * unusual installs where uv's bin directory differs).
 */
export function getUvToolBinDirectory(uvCommand?: string): string | undefined {
  try {
    const override = process.env.DSH_GRAPHIFY_UV_BIN
    if (typeof override === 'string' && override.trim()) return override.trim()
    const home = getGraphifyHomeDir()
    const uvSearchDirs = [...getPathDirectories(), ...(home ? [path.join(home, '.local', 'bin')] : [])]
    const uv = uvCommand || findInDirs('uv', uvSearchDirs)
    if (!uv) return undefined
    if (uvToolBinCache.has(uv)) return uvToolBinCache.get(uv)
    let binDir: string | undefined
    try {
      const res = spawnSync(uv, ['tool', 'dir', '--bin'], {
        encoding: 'utf8',
        timeout: 2000,
        windowsHide: true,
      })
      if (res.status === 0) binDir = parseUvToolBinDirOutput(res.stdout)
    } catch {
      binDir = undefined
    }
    uvToolBinCache.set(uv, binDir)
    return binDir
  } catch {
    return undefined
  }
}

/** PATH entries only; used to locate `uv` without recursing into uv's own tool bin. */
function getPathDirectories(): string[] {
  try {
    return (process.env.PATH || '')
      .split(path.delimiter)
      .map((entry) => entry.trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

/**
 * Directories searched for Graphify executables, in priority order:
 * 1. PATH entries
 * 2. `~/.local/bin` (Windows `.exe` launchers land here; often absent from the DSH host PATH)
 * 3. uv's tool bin directory (`uv tool dir --bin`), best-effort
 */
export function getGraphifyBinDirectories(): string[] {
  const dirs: string[] = []
  const seen = new Set<string>()
  const add = (dir: string | undefined): void => {
    if (!dir) return
    const key = process.platform === 'win32' ? dir.toLowerCase() : dir
    if (seen.has(key)) return
    seen.add(key)
    dirs.push(dir)
  }

  for (const dir of getPathDirectories()) add(dir)
  const home = getGraphifyHomeDir()
  if (home) add(path.join(home, '.local', 'bin'))
  try {
    add(getUvToolBinDirectory())
  } catch {
    // uv tool bin discovery is strictly best-effort
  }
  return dirs
}

/**
 * Finds an executable on PATH, in `~/.local/bin`, or in uv's tool bin directory.
 * On Windows PATHEXT extensions are honored case-insensitively.
 */
export function findCommand(cmd: string): string | undefined {
  try {
    if (!cmd || typeof cmd !== 'string') return undefined
    return findInDirs(cmd, getGraphifyBinDirectories())
  } catch {
    // Ignore stat errors
  }
  return undefined
}

/** Searches an explicit list of directories for `cmd` (no home/uv expansion). */
function findInDirs(cmd: string, dirs: readonly string[]): string | undefined {
  const isWindows = process.platform === 'win32'
  const rawExtensions = isWindows
    ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';')
    : ['']
  const extensions: string[] = []
  const seenExtensions = new Set<string>()
  for (const raw of rawExtensions) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const withDot = trimmed.startsWith('.') ? trimmed : `.${trimmed}`
    const candidates = isWindows ? [withDot.toLowerCase(), withDot.toUpperCase()] : [withDot]
    for (const ext of candidates) {
      if (seenExtensions.has(ext)) continue
      seenExtensions.add(ext)
      extensions.push(ext)
    }
  }
  if (!isWindows) extensions.unshift('')

  const isFile = (full: string): boolean => {
    try {
      return fs.existsSync(full) && fs.statSync(full).isFile()
    } catch {
      return false
    }
  }

  for (const dir of dirs) {
    if (!dir) continue
    // Exact name first (covers commands passed with an extension or on POSIX).
    if (isFile(path.join(dir, cmd))) return path.join(dir, cmd)
    for (const ext of extensions) {
      const full = path.join(dir, `${cmd}${ext}`)
      if (isFile(full)) return full
    }
  }
  return undefined
}

// ---------------------------------------------------------------------------
// Runtime auto-provisioning
// ---------------------------------------------------------------------------

/** Package spec installed by `autoProvision` / recommended in remediation text. */
export function getGraphifyProvisionSpec(config: Config): string {
  const configured = typeof config?.graphifyVersion === 'string' ? config.graphifyVersion.trim() : ''
  const version = configured || DEFAULT_GRAPHIFY_VERSION
  return `graphifyy[mcp]==${version}`
}

export interface AutoProvisionDeps {
  logger?: RuntimeLogger
  /** Injectable spawn for tests (defaults to `child_process.spawn`). */
  spawn?: typeof spawn
  /** Injectable uv lookup (defaults to `findCommand('uv')`). */
  findUv?: () => string | undefined
  /** Injectable runtime probe (defaults to `resolveGraphifyRuntime(config)`). */
  resolveRuntime?: () => RuntimeResolution
  env?: NodeJS.ProcessEnv
}

export interface AutoProvisionDecision {
  readonly needed: boolean
  readonly reason: string
  readonly uvCommand?: string
}

export interface AutoProvisionResult {
  readonly started: boolean
  readonly reason?: string
  readonly command?: string
  readonly args?: readonly string[]
  readonly spec?: string
}

/**
 * Decides whether `autoProvision` should install the Graphify runtime: enabled,
 * no explicit MCP `command` override, no installed runtime (graphify-mcp or the
 * installed Python module), and `uv` is available. Fail-open and pure.
 */
export function evaluateAutoProvision(config: Config, deps?: AutoProvisionDeps): AutoProvisionDecision {
  if (config?.autoProvision !== true) {
    return { needed: false, reason: 'autoProvision is disabled' }
  }
  if (config.command !== 'auto') {
    return { needed: false, reason: 'an explicit MCP command is configured' }
  }
  let runtime: RuntimeResolution
  try {
    runtime = (deps?.resolveRuntime ?? (() => resolveGraphifyRuntime(config)))()
  } catch (error) {
    return { needed: false, reason: `runtime probe failed: ${error instanceof Error ? error.message : String(error)}` }
  }
  if (runtime.available && (runtime.source === 'installed' || runtime.source === 'python' || runtime.source === 'custom')) {
    return { needed: false, reason: `Graphify runtime is already installed (${runtime.source})` }
  }
  let uv: string | undefined
  try {
    uv = (deps?.findUv ?? (() => findInDirs('uv', getPathDirectories()) ?? findCommand('uv')))()
  } catch {
    uv = undefined
  }
  if (!uv) {
    return { needed: false, reason: 'uv is not available; cannot auto-provision' }
  }
  return { needed: true, reason: 'Graphify runtime is missing; installing with uv', uvCommand: uv }
}

/**
 * Starts the one-shot background `uv tool install "graphifyy[mcp]==<version>"`
 * when {@link evaluateAutoProvision} says it is needed. Never throws, never
 * blocks plugin startup, and only logs the outcome. Returns immediately.
 */
export function startAutoProvision(config: Config, deps?: AutoProvisionDeps): AutoProvisionResult {
  const logger = deps?.logger
  try {
    const decision = evaluateAutoProvision(config, deps)
    if (!decision.needed || !decision.uvCommand) {
      try {
        logger?.debug?.(`[dsh-graphify] auto-provision skipped: ${decision.reason}`)
      } catch {
        // Logging must never break plugin mount.
      }
      return { started: false, reason: decision.reason }
    }

    const spec = getGraphifyProvisionSpec(config)
    const args = ['tool', 'install', spec]
    const spawnFn = deps?.spawn ?? spawn
    let child: ChildProcess
    try {
      child = spawnFn(decision.uvCommand, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        env: deps?.env ?? process.env,
      })
    } catch (error) {
      const reason = `failed to start uv: ${error instanceof Error ? error.message : String(error)}`
      try {
        logger?.warn?.(`[dsh-graphify] auto-provision ${reason}`)
      } catch {
        // ignore
      }
      return { started: false, reason }
    }

    let stderrTail = ''
    const append = (current: string, chunk: unknown): string => {
      const next = current + String(chunk)
      return next.length > 4000 ? next.slice(-4000) : next
    }
    try {
      child.stdout?.on('data', () => {})
      child.stderr?.on('data', (chunk: unknown) => {
        stderrTail = append(stderrTail, chunk)
      })
      child.once('error', (error: unknown) => {
        try {
          logger?.warn?.(`[dsh-graphify] auto-provision failed: ${error instanceof Error ? error.message : String(error)}`)
        } catch {
          // ignore
        }
      })
      child.once('close', (code: number | null, signal: NodeJS.Signals | null) => {
        try {
          if (code === 0) {
            logger?.info?.(`[dsh-graphify] auto-provision installed ${spec}`)
          } else {
            const tail = stderrTail.trim().split(/\r?\n/).slice(-3).join(' ')
            logger?.warn?.(`[dsh-graphify] auto-provision failed (${signal ?? `exit ${code ?? 'unknown'}`})${tail ? `: ${tail}` : ''}`)
          }
        } catch {
          // ignore
        }
      })
    } catch {
      // Listener wiring is best-effort; a started install is still useful.
    }
    try {
      child.unref?.()
    } catch {
      // ignore
    }
    try {
      logger?.info?.(`[dsh-graphify] auto-provision: running "uv tool install ${spec}" in the background`)
    } catch {
      // ignore
    }
    return { started: true, command: decision.uvCommand, args, spec }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    try {
      logger?.warn?.(`[dsh-graphify] auto-provision error: ${reason}`)
    } catch {
      // ignore
    }
    return { started: false, reason }
  }
}

/**
 * Gracefully terminates a child process using SIGTERM, escalating to SIGKILL
 * after a grace period if the process has not yet exited.
 * Resolves when the child process has confirmed closed/exited, or immediately
 * if the process is already dead.
 */
export function terminateChildProcess(
  child: ChildProcess,
  graceMs = 1500
): Promise<void> {
  return new Promise((resolve) => {
    // If the child has already exited, resolve immediately
    if (typeof child.exitCode === 'number' || typeof child.signalCode === 'string') {
      resolve()
      return
    }

    let resolved = false
    let killTimer: NodeJS.Timeout | null = null

    const finish = () => {
      if (resolved) return
      resolved = true
      if (killTimer) {
        clearTimeout(killTimer)
        killTimer = null
      }
      child.removeListener('close', finish)
      child.removeListener('exit', finish)
      child.removeListener('error', finish)
      resolve()
    }

    child.once('close', finish)
    child.once('exit', finish)
    child.once('error', finish)

    // Re-check exit status in case child exited right before listeners attached
    if (typeof child.exitCode === 'number' || typeof child.signalCode === 'string') {
      finish()
      return
    }

    // Only send SIGTERM if a termination signal has not already been sent
    if (!child.killed) {
      try {
        child.kill('SIGTERM')
      } catch {
        // Signal error (e.g. process already dead ESRCH); wait for close or timeout
      }
    }

    killTimer = setTimeout(() => {
      if (!resolved) {
        try {
          child.kill('SIGKILL')
        } catch {
          // Ignore
        }
      }
    }, graceMs)
  })
}
