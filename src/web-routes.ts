/**
 * Graphify workbench — Host HTTP routes.
 *
 * Registers one prefix route, `/graphify-workbench`, on the Web server:
 *
 *   GET  /graphify-workbench/api/workspaces
 *   GET  /graphify-workbench/api/status?path=<project>
 *   GET  /graphify-workbench/api/report?path=<project>
 *   GET  /graphify-workbench/graph.html?path=<project>
 *   POST /graphify-workbench/api/build   { mode: 'code' | 'update' | 'full', path? }
 *   POST /graphify-workbench/api/export  { format, path? }
 *
 * Security boundary:
 * - A project directory is accepted only when it is a directory registered in
 *   the DSH `workspaceRegistry` (its main directory), or `config.cwd`, or
 *   `process.cwd()`. Everything else is rejected with a JSON 403.
 * - Artifact paths are fixed below `<project>/graphify-out`; a request cannot
 *   choose a file. Reads are capped (report 2 MB, graph.html 20 MB, graph.json
 *   stats 64 MB, analysis sidecar 2 MB) and symlinks escaping the project root
 *   are rejected.
 * - JSON request bodies are capped at 1 MB. No request data ever reaches a
 *   shell: build/export delegate to `cli-ops.ts`, which spawns the installed
 *   graphify CLI with argument arrays only.
 * - Every response carries `Cache-Control: no-store`; errors are JSON with an
 *   `{ ok: false, error: { code, message } }` envelope.
 *
 * All JSON routes use the envelope `{ ok: true, value }` on success and
 * `{ ok: false, error }` on failure. Build/export answer HTTP 200 with a CLI
 * result inside `value` (`{ ok, text, exitCode, mode|format, project }`): a
 * non-zero CLI exit is a completed operation with `value.ok === false`, not a
 * transport error.
 *
 * @module dsh-graphify-workbench/web-routes
 */
import fs from 'node:fs'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type { Config } from './config.ts'
import type { ProjectResolver } from './project-resolver.ts'
import type { GraphFreshnessInfo, ResolvedProject } from './types.ts'
import { runGraphifyBuild, runGraphifyExport } from './cli-ops.ts'
import { checkGraphFreshness, evaluateAutoUpdateEligibility } from './freshness.ts'
import { resolveGraphifyCliRuntime, getDetectedGraphifyVersion } from './server-process.ts'
import { BuildJobManager, scopeAiFromConfig, type BuildJobView, type BuildJobMode } from './build-jobs.ts'
import { applyScopePlan, planWorkspaceScope, type ScopePlan, type ScopePlanOptions } from './scope.ts'
import { createHostLlmText, type HostLlmText } from './host-llm.ts'

/** Build/export operations; defaults to the real CLI operations from `cli-ops.ts`. */
export interface WebRoutesOps {
  build?: (config: Config, request: { mode: BuildMode; projectRoot: string; signal?: AbortSignal }) => Promise<{
    ok: boolean
    text: string
    exitCode: number | null
  }>
  export?: (config: Config, request: { format: string; projectRoot: string; signal?: AbortSignal }) => Promise<{
    ok: boolean
    text: string
    exitCode: number | null
  }>
}

export interface WebRoutesDeps {
  config: Config
  resolver: ProjectResolver
  logger?: { debug?(...args: unknown[]): void; info?(...args: unknown[]): void; warn?(...args: unknown[]): void }
  /** Optional test seam for the CLI operations; production omits it and uses cli-ops.ts directly. */
  ops?: WebRoutesOps
  /** Optional background job manager (production creates one at registration; tests may inject). */
  jobs?: BuildJobManager
  /** Optional test seams for automatic workspace scope analysis. */
  scopeOps?: {
    plan?: (root: string, options?: ScopePlanOptions) => Promise<ScopePlan>
    apply?: (root: string, plan: ScopePlan) => Promise<{ changed: boolean }>
  }
  /** Optional DSH host model adapter for AI scope review (production sets it lazily from ctx). */
  hostLlm?: HostLlmText
}

/** Prefix under which every route of this plugin is mounted. */
export const WEB_ROUTE_PREFIX = '/graphify-workbench'

const GRAPHIFY_OUT = 'graphify-out'
const GRAPH_FILE = 'graph.json'
const REPORT_FILE = 'GRAPH_REPORT.md'
const HTML_FILE = 'graph.html'
const WIKI_INDEX = path.join('wiki', 'index.md')
const ANALYSIS_FILE = '.graphify_analysis.json'

/** Read caps enforced by the routes (bytes). */
export const WEB_LIMITS = {
  reportBytes: 2 * 1024 * 1024,
  htmlBytes: 20 * 1024 * 1024,
  // A whole-workspace graph can be much larger than a single-repo graph
  // (the 7.5k-file Dokimel AI workspace produced a ~69 MB graph.json).
  graphBytes: 256 * 1024 * 1024,
  analysisBytes: 2 * 1024 * 1024,
  bodyBytes: 1024 * 1024,
} as const

/** Export formats accepted by POST /api/export. */
export const EXPORT_FORMATS = ['wiki', 'html', 'svg', 'graphml', 'obsidian', 'callflow-html', 'neo4j', 'falkordb'] as const
export type ExportFormat = (typeof EXPORT_FORMATS)[number]

/** Build modes accepted by POST /api/build. */
export const BUILD_MODES = ['code', 'update', 'full'] as const
export type BuildMode = (typeof BUILD_MODES)[number]

/** One workspace/project option the page may target. */
export interface WorkspaceOption {
  id: string | null
  title: string
  path: string
}

/** Minimal structural view of `ctx.webServer` used by this module. */
interface WebServerLike {
  register?(route: {
    kind: 'prefix'
    path: string
    handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
  }): (() => void) | void
}

/**
 * One live prefix registration per WebServer object. Module reloads (DSH HMR
 * or a plugin disable/enable cycle) create a new module instance and can mount
 * it before the previous instance is disposed. Registering the same prefix
 * twice throws, so without a process-wide hub the new instance fails to
 * register, the old one later releases the route, and /graphify-workbench
 * starts returning 404. The hub keeps one stable registration and swaps the
 * current request handler underneath it.
 */
interface WebRouteHub {
  handler: ((req: IncomingMessage, res: ServerResponse) => void) | null
  unregister: (() => void) | null
  mounts: number
}

const WEB_ROUTE_HUBS_KEY = Symbol.for('dsh-graphify-workbench.web-route-hubs.v1')

function webRouteHubFor(webServer: object): WebRouteHub {
  const host = globalThis as unknown as Record<symbol, unknown>
  let hubs = host[WEB_ROUTE_HUBS_KEY] as WeakMap<object, WebRouteHub> | undefined
  if (!hubs) {
    hubs = new WeakMap<object, WebRouteHub>()
    host[WEB_ROUTE_HUBS_KEY] = hubs
  }
  let hub = hubs.get(webServer)
  if (!hub) {
    hub = { handler: null, unregister: null, mounts: 0 }
    hubs.set(webServer, hub)
  }
  return hub
}

/** Minimal structural view of `ctx.workspaceRegistry` on DSH 0.4.0-rc.1. */
interface WorkspaceLike {
  id?: unknown
  title?: unknown
  defaultEnvironmentId?: unknown
  /** Older/alternative shapes, tolerated defensively but not required. */
  mainDirectory?: unknown
  path?: unknown
}

interface WorkspaceRegistryLike {
  list?(): WorkspaceLike[]
  resolveByPath?(path: string): Promise<WorkspaceLike | undefined>
  environments?: { mainDirectory?(id: string): string }
}

interface WebConfigLike {
  web?: { enabled?: boolean }
  guard?: { mode?: string; nudgeCap?: number }
  toolMode?: 'compact' | 'full'
  cwd?: string
  cliCommand?: string
  graphifyVersion?: string
}

/** Coerce anything thrown into a single-line message. */
function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : String(error)
  const line = raw.split(/\r?\n/).map((entry) => entry.trim()).find((entry) => entry !== '') ?? ''
  return line.length > 400 ? `${line.slice(0, 400)}…` : line || 'unknown error'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Read one optional service without requiring Cordis module augmentation. */
function getService<T>(ctx: Context, name: string): T | undefined {
  try {
    const getter = (ctx as unknown as { get?: (key: string, strict?: boolean) => unknown }).get
    if (typeof getter === 'function') {
      const value = getter.call(ctx, name)
      if (value !== undefined && value !== null) return value as T
    }
  } catch {
    // Optional service lookup must never fail the request.
  }
  return undefined
}

function pathKey(resolvedPath: string): string {
  const normalized = path.resolve(resolvedPath)
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

/** Resolve an existing directory to its canonical real path, or null. */
function canonicalDirectory(input: string): string | null {
  try {
    const resolved = path.resolve(input)
    const stat = fs.statSync(resolved)
    if (!stat.isDirectory()) return null
    return fs.realpathSync.native(resolved)
  } catch {
    return null
  }
}

/** Whether `target` (already canonical) lies inside `root` (already canonical). */
function isInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

function filePresence(filePath: string): { exists: boolean; size: number } {
  try {
    const stat = fs.statSync(filePath)
    if (!stat.isFile()) return { exists: false, size: 0 }
    return { exists: true, size: stat.size }
  } catch {
    return { exists: false, size: 0 }
  }
}

/** Collect the project directories the Web page is allowed to address. */
async function allowedProjects(ctx: Context, config: Config): Promise<{ projects: WorkspaceOption[]; defaultProject: string }> {
  const seen = new Map<string, WorkspaceOption>()
  const add = (rawPath: unknown, title?: unknown, id?: unknown) => {
    const candidate = textOf(rawPath)
    if (candidate === '') return
    const canonical = canonicalDirectory(candidate)
    if (canonical === null) return
    const key = pathKey(canonical)
    if (seen.has(key)) return
    const label = textOf(title) || path.basename(canonical) || canonical
    seen.set(key, {
      id: typeof id === 'string' && id !== '' ? id : null,
      title: label,
      path: canonical,
    })
  }

  const registry = getService<WorkspaceRegistryLike>(ctx, 'workspaceRegistry')
  if (registry && typeof registry.list === 'function') {
    try {
      const list = registry.list()
      if (Array.isArray(list)) {
        for (const workspace of list) {
          if (!isRecord(workspace)) continue
          let mainDir = ''
          const envId = workspace.defaultEnvironmentId
          if (typeof envId === 'string' && envId !== '' && registry.environments && typeof registry.environments.mainDirectory === 'function') {
            try {
              mainDir = textOf(registry.environments.mainDirectory(envId))
            } catch {
              mainDir = ''
            }
          }
          // Tolerate registry-like fakes or older shapes that expose the directory directly.
          if (mainDir === '') mainDir = textOf(workspace.mainDirectory) || textOf(workspace.path)
          add(mainDir, workspace.title, workspace.id)
        }
      }
    } catch {
      // A broken/unavailable registry degrades to the config/process fallback roots.
    }
  }

  const configured = textOf(config.cwd)
  if (configured !== '') add(configured, undefined, undefined)
  // Only fall back to the host's launch directory when no workspace root and
  // no configured project root exist. Otherwise process.cwd() (which can be a
  // home or drive root depending on how DSH was started) would silently become
  // an allowlisted project root.
  if (seen.size === 0) add(process.cwd(), undefined, undefined)

  const defaultProject =
    canonicalDirectory(configured) ?? [...seen.values()][0]?.path ?? canonicalDirectory(process.cwd()) ?? process.cwd()
  return { projects: [...seen.values()], defaultProject }
}

class RouteError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'RouteError'
    this.status = status
    this.code = code
  }
}

interface AllowedProject {
  /** Canonical project root, validated as an allowed workspace. */
  path: string
  resolved: ResolvedProject
}

/**
 * Validate the requested project path against the allowlist and derive the
 * fixed graphify-out paths for it. Never reads outside the project root.
 */
async function resolveAllowedProject(ctx: Context, config: Config, requestedRaw: string | null): Promise<AllowedProject> {
  const requested = textOf(requestedRaw)
  let candidate: string
  if (requested === '') {
    candidate = textOf(config.cwd) || process.cwd()
  } else {
    if (requested.includes('\0')) throw new RouteError(400, 'graphify/invalid-path', 'project path contains a NUL byte')
    if (!path.isAbsolute(requested)) {
      throw new RouteError(400, 'graphify/invalid-path', 'project path must be an absolute directory path')
    }
    candidate = requested
  }

  const canonical = canonicalDirectory(candidate)
  if (canonical === null) {
    throw new RouteError(404, 'graphify/project-not-found', `project directory not found: ${candidate}`)
  }

  const allow = await allowedProjects(ctx, config)
  const key = pathKey(canonical)
  // Deliberate boundary: a registered workspace (or configured cwd) grants
  // access to its own directory and any directory inside it (monorepos,
  // packages, this plugin's own checkout inside a larger workspace). Paths
  // outside every allowed root remain forbidden. Only fixed graphify-out
  // artifact names are read, and build/export write only under graphify-out/
  // of the addressed project. See README "Security and limits" and docs/UI.md.
  let allowed = allow.projects.some((entry) => pathKey(entry.path) === key || isInsideRoot(entry.path, canonical))

  if (!allowed) {
    const registry = getService<WorkspaceRegistryLike>(ctx, 'workspaceRegistry')
    if (registry && typeof registry.resolveByPath === 'function') {
      try {
        const workspace = await registry.resolveByPath(canonical)
        if (workspace !== undefined && workspace !== null) allowed = true
      } catch {
        // Unresolvable paths are treated as not allowed.
      }
    }
  }

  if (!allowed) {
    throw new RouteError(403, 'graphify/path-not-allowed', `project is not a registered workspace: ${canonical}`)
  }

  const outDir = path.join(canonical, GRAPHIFY_OUT)
  const graphJsonPath = path.join(outDir, GRAPH_FILE)
  const reportPath = path.join(outDir, REPORT_FILE)
  const wikiIndexPath = path.join(outDir, WIKI_INDEX)
  const graphState = filePresence(graphJsonPath)

  const resolved: ResolvedProject = {
    projectRoot: canonical,
    graphJsonPath: graphState.exists ? graphJsonPath : null,
    graphDir: outDir,
    reportPath: filePresence(reportPath).exists ? reportPath : undefined,
    wikiIndexPath: filePresence(wikiIndexPath).exists ? wikiIndexPath : undefined,
    hasGraph: graphState.exists,
  }
  return { path: canonical, resolved }
}

/** Read one fixed artifact under `<project>/graphify-out`, capped and contained. */
function readArtifact(
  projectRoot: string,
  filePath: string,
  maxBytes: number,
  missingCode: string,
  tooLargeCode: string,
): Buffer {
  const root = canonicalDirectory(projectRoot)
  if (root === null) throw new RouteError(404, 'graphify/project-not-found', `project directory not found: ${projectRoot}`)

  // Resolve the artifact through symlinks first so a link cannot point outside the project.
  let real: string
  try {
    real = fs.realpathSync.native(filePath)
  } catch {
    throw new RouteError(404, missingCode, `artifact not found: ${path.relative(root, filePath)}`)
  }
  if (!isInsideRoot(root, real)) {
    throw new RouteError(403, 'graphify/artifact-outside-project', 'artifact resolves outside the project directory')
  }
  let stat: fs.Stats
  try {
    stat = fs.statSync(real)
  } catch {
    throw new RouteError(404, missingCode, `artifact not found: ${path.relative(root, filePath)}`)
  }
  if (!stat.isFile()) throw new RouteError(404, missingCode, `artifact is not a file: ${path.relative(root, filePath)}`)
  if (stat.size > maxBytes) {
    throw new RouteError(413, tooLargeCode, `artifact exceeds the ${maxBytes} byte read cap (${stat.size} bytes)`)
  }
  try {
    return fs.readFileSync(real)
  } catch (error) {
    throw new RouteError(500, 'graphify/read-failed', `could not read artifact: ${errorMessage(error)}`)
  }
}

interface ConfidenceCounts {
  extracted: number
  inferred: number
  ambiguous: number
}

interface GodNode {
  id: string
  label: string
  degree: number
}

interface CommunitySummary {
  id: number
  name: string
  size: number
  labels: string[]
}

interface GraphStats {
  nodes: number
  edges: number
  communities: number
  confidence: ConfidenceCounts & {
    total: number
    edges: ConfidenceCounts
    nodes: ConfidenceCounts
  }
  godNodes: GodNode[]
  communitiesTop: CommunitySummary[]
}

function emptyConfidence(): ConfidenceCounts {
  return { extracted: 0, inferred: 0, ambiguous: 0 }
}

function addConfidence(tag: unknown, counts: ConfidenceCounts): void {
  const normalized = String(tag ?? '').toUpperCase()
  if (normalized === 'EXTRACTED') counts.extracted += 1
  else if (normalized === 'INFERRED') counts.inferred += 1
  else if (normalized === 'AMBIGUOUS') counts.ambiguous += 1
}

function emptyStats(): GraphStats {
  const edges = emptyConfidence()
  const nodes = emptyConfidence()
  return {
    nodes: 0,
    edges: 0,
    communities: 0,
    confidence: {
      ...emptyConfidence(),
      total: 0,
      edges,
      nodes,
    },
    godNodes: [],
    communitiesTop: [],
  }
}

function readAnalysisGods(analysisPath: string, projectRoot: string): GodNode[] {
  const presence = filePresence(analysisPath)
  if (!presence.exists || presence.size > WEB_LIMITS.analysisBytes) return []
  try {
    const real = fs.realpathSync.native(analysisPath)
    const root = canonicalDirectory(projectRoot)
    if (root === null || !isInsideRoot(root, real)) return []
    const parsed: unknown = JSON.parse(fs.readFileSync(real, 'utf8'))
    if (!isRecord(parsed) || !Array.isArray(parsed.gods)) return []
    const gods: GodNode[] = []
    for (const entry of parsed.gods) {
      if (!isRecord(entry)) continue
      const id = textOf(entry.id) || textOf(entry.label)
      const label = textOf(entry.label) || id
      if (id === '' && label === '') continue
      const degree = typeof entry.degree === 'number' && Number.isFinite(entry.degree) ? entry.degree : 0
      gods.push({ id: id || label, label, degree })
      if (gods.length >= 20) break
    }
    return gods
  } catch {
    return []
  }
}

/**
 * Parse graph.json into the summary the workbench renders. Any unreadable
 * graph degrades to zeros plus a `graphError` string instead of failing status.
 */
function readGraphStats(projectRoot: string, graphPath: string, analysisPath: string): { stats: GraphStats; graphError: string | null; version: string | null; bytes: number | null; modifiedAt: string | null } {
  let stat: fs.Stats
  try {
    stat = fs.statSync(graphPath)
    if (!stat.isFile()) return { stats: emptyStats(), graphError: 'graph.json is not a file', version: null, bytes: null, modifiedAt: null }
  } catch {
    return { stats: emptyStats(), graphError: null, version: null, bytes: null, modifiedAt: null }
  }
  const base = { bytes: stat.size, modifiedAt: new Date(stat.mtimeMs).toISOString() }
  if (stat.size > WEB_LIMITS.graphBytes) {
    return { stats: emptyStats(), graphError: `graph.json exceeds the ${WEB_LIMITS.graphBytes} byte stats cap`, version: null, ...base }
  }
  let data: unknown
  try {
    const real = fs.realpathSync.native(graphPath)
    const root = canonicalDirectory(projectRoot)
    if (root === null || !isInsideRoot(root, real)) {
      return { stats: emptyStats(), graphError: 'graph.json resolves outside the project directory', version: null, ...base }
    }
    data = JSON.parse(fs.readFileSync(real, 'utf8'))
  } catch (error) {
    return { stats: emptyStats(), graphError: `graph.json is not readable JSON: ${errorMessage(error)}`, version: null, ...base }
  }
  if (!isRecord(data)) return { stats: emptyStats(), graphError: 'graph.json is not a JSON object', version: null, ...base }

  const rawNodes = Array.isArray(data.nodes) ? data.nodes : []
  const rawLinks = Array.isArray(data.links) ? data.links : Array.isArray(data.edges) ? data.edges : []
  const edgeConfidence = emptyConfidence()
  const nodeConfidence = emptyConfidence()
  const communities = new Map<number, CommunitySummary>()
  const labelsById = new Map<string, string>()
  const degreeById = new Map<string, number>()

  for (const node of rawNodes) {
    if (!isRecord(node)) continue
    addConfidence(node.confidence, nodeConfidence)
    const id = textOf(node.id)
    const label = textOf(node.label) || id
    if (id !== '') {
      labelsById.set(id, label || id)
      if (!degreeById.has(id)) degreeById.set(id, 0)
    }
    if (typeof node.community === 'number' && Number.isFinite(node.community)) {
      let entry = communities.get(node.community)
      if (entry === undefined) {
        entry = { id: node.community, name: textOf(node.community_name) || `Community ${node.community}`, size: 0, labels: [] }
        communities.set(node.community, entry)
      }
      entry.size += 1
      if (entry.labels.length < 4 && label !== '' && !entry.labels.includes(label)) entry.labels.push(label)
    }
  }

  for (const link of rawLinks) {
    if (!isRecord(link)) continue
    addConfidence(link.confidence, edgeConfidence)
    const source = textOf(link.source) || textOf(link._src)
    const target = textOf(link.target) || textOf(link._tgt)
    if (source !== '') degreeById.set(source, (degreeById.get(source) ?? 0) + 1)
    if (target !== '' && target !== source) degreeById.set(target, (degreeById.get(target) ?? 0) + 1)
    else if (target !== '' && source === '') degreeById.set(target, (degreeById.get(target) ?? 0) + 1)
  }

  const sortedCommunities = [...communities.values()].sort((left, right) => right.size - left.size || left.id - right.id)

  let godNodes = readAnalysisGods(analysisPath, projectRoot)
  if (godNodes.length === 0 && degreeById.size > 0) {
    godNodes = [...degreeById.entries()]
      .map(([id, degree]) => ({ id, label: labelsById.get(id) || id, degree }))
      .filter((entry) => entry.degree > 0)
      .sort((left, right) => right.degree - left.degree || left.label.localeCompare(right.label))
      .slice(0, 20)
  } else {
    godNodes = godNodes.slice(0, 20)
  }

  const extracted = edgeConfidence.extracted + nodeConfidence.extracted
  const inferred = edgeConfidence.inferred + nodeConfidence.inferred
  const ambiguous = edgeConfidence.ambiguous + nodeConfidence.ambiguous

  const version =
    (isRecord(data.graph) ? textOf(data.graph.graphify_version) : '') || textOf(data.graphify_version) || null

  return {
    stats: {
      nodes: rawNodes.length,
      edges: rawLinks.length,
      communities: communities.size,
      confidence: { extracted, inferred, ambiguous, total: extracted + inferred + ambiguous, edges: edgeConfidence, nodes: nodeConfidence },
      godNodes,
      communitiesTop: sortedCommunities.slice(0, 10),
    },
    graphError: null,
    version,
    ...base,
  }
}

function safeFreshness(project: ResolvedProject): GraphFreshnessInfo {
  try {
    return checkGraphFreshness(project)
  } catch (error) {
    return { state: 'unknown', reason: `freshness check failed: ${errorMessage(error)}` }
  }
}

/**
 * Adds structured auto-update eligibility for stale graphs so the workbench can
 * explain why "stale" remains after a code build without parsing English reason
 * strings: `requires-full-refresh` means non-code changes cannot be refreshed
 * incrementally; `eligible` means Update can clear it; `unknown` means the
 * baseline is untrustworthy and a full rebuild is needed.
 */
function freshnessWithEligibility(
  project: ResolvedProject,
  freshness: GraphFreshnessInfo,
): GraphFreshnessInfo & { autoUpdate?: Record<string, unknown> } {
  if (freshness.state !== 'stale') return freshness
  try {
    const eligibility = evaluateAutoUpdateEligibility(project)
    if (eligibility.kind === 'eligible') {
      return {
        ...freshness,
        autoUpdate: {
          kind: 'eligible',
          eligible: true,
          changedCount: eligibility.changedSources.length,
          unsupportedCount: 0,
          unsupportedSample: [],
          reason: null,
        },
      }
    }
    if (eligibility.kind === 'requires-full-refresh') {
      return {
        ...freshness,
        autoUpdate: {
          kind: eligibility.kind,
          eligible: false,
          changedCount: eligibility.changedSources.length,
          unsupportedCount: eligibility.unsupportedSources.length,
          unsupportedSample: eligibility.unsupportedSources.slice(0, 3).map((file) => file.path),
          reason: eligibility.reason,
        },
      }
    }
    return {
      ...freshness,
      autoUpdate: {
        kind: eligibility.kind,
        eligible: false,
        changedCount: typeof freshness.changedFilesCount === 'number' ? freshness.changedFilesCount : null,
        unsupportedCount: null,
        unsupportedSample: [],
        reason: eligibility.reason,
      },
    }
  } catch {
    return freshness
  }
}

let cachedVersion: { value: string | undefined; at: number } | null = null

function runtimeVersion(): string | undefined {
  const now = Date.now()
  if (cachedVersion !== null && now - cachedVersion.at < 60_000) return cachedVersion.value
  let value: string | undefined
  try {
    value = getDetectedGraphifyVersion()
  } catch {
    value = undefined
  }
  cachedVersion = { value, at: now }
  return value
}

function runtimeInfo(config: Config, projectRoot: string) {
  const augmented = config as Config & WebConfigLike
  try {
    const runtime = resolveGraphifyCliRuntime(config, { operation: 'build', projectRoot, flags: [] })
    if (runtime.available) {
      const reported = (runtime as { version?: unknown }).version
      // A custom `cliCommand` is not necessarily the `graphify` on PATH, so only
      // report a probed version when the runtime is auto-discovered.
      const version =
        typeof reported === 'string' && reported !== ''
          ? reported
          : runtime.source === 'custom'
            ? undefined
            : runtimeVersion()
      return {
        available: true,
        command: runtime.command,
        source: runtime.source,
        ...(version ? { version } : {}),
        remediation: '',
      }
    }
    return {
      available: false,
      command: textOf(augmented.cliCommand) || 'graphify',
      source: 'unknown' as const,
      remediation: runtime.remediation || 'Install graphify with `uv tool install graphifyy` or configure `cliCommand`.',
    }
  } catch (error) {
    return {
      available: false,
      command: textOf(augmented.cliCommand) || 'graphify',
      source: 'unknown' as const,
      remediation: `Graphify CLI could not be resolved: ${errorMessage(error)}`,
    }
  }
}

function buildStatusPayload(ctx: Context, config: Config, allowed: AllowedProject) {
  const augmented = config as Config & WebConfigLike
  const { path: root, resolved } = allowed
  const outDir = resolved.graphDir
  const reportPath = path.join(outDir, REPORT_FILE)
  const htmlPath = path.join(outDir, HTML_FILE)
  const wikiPath = path.join(outDir, WIKI_INDEX)
  const graphJsonPath = path.join(outDir, GRAPH_FILE)
  const analysisPath = path.join(outDir, ANALYSIS_FILE)
  const graphState = filePresence(graphJsonPath)
  const statsResult = graphState.exists
    ? readGraphStats(root, graphJsonPath, analysisPath)
    : { stats: emptyStats(), graphError: null, version: null, bytes: null, modifiedAt: null }

  const freshness = resolved.hasGraph
    ? freshnessWithEligibility(resolved, safeFreshness(resolved))
    : { state: 'unknown' as const, reason: 'No graph.json found in graphify-out.' }

  return {
    project: root,
    graphPath: graphJsonPath,
    graphDir: outDir,
    hasGraph: resolved.hasGraph,
    graphError: statsResult.graphError,
    graphBytes: statsResult.bytes ?? (graphState.exists ? graphState.size : null),
    modifiedAt: statsResult.modifiedAt,
    version: statsResult.version,
    stats: statsResult.stats,
    artifacts: {
      report: filePresence(reportPath).exists,
      html: filePresence(htmlPath).exists,
      wiki: filePresence(wikiPath).exists,
      graphJson: graphState.exists,
      analysis: filePresence(analysisPath).exists,
      reportPath,
      htmlPath,
      wikiPath,
      graphJsonPath,
      analysisPath,
    },
    freshness,
    runtime: runtimeInfo(config, root),
    config: {
      toolMode: augmented.toolMode === 'compact' ? 'compact' : 'full',
      guard: {
        mode: textOf(augmented.guard?.mode) || 'soft',
        nudgeCap: typeof augmented.guard?.nudgeCap === 'number' ? augmented.guard.nudgeCap : 3,
      },
    },
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown, extraHeaders?: Record<string, string>): void {
  if (res.headersSent || res.writableEnded) return
  try {
    const body = JSON.stringify(payload)
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(body),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extraHeaders,
    })
    res.end(body)
  } catch {
    try {
      if (!res.writableEnded) res.end()
    } catch {
      // The connection may already be gone; nothing else to do.
    }
  }
}

function sendError(res: ServerResponse, status: number, code: string, message: string): void {
  sendJson(res, status, { ok: false, error: { code, message } })
}

function sendArtifact(
  res: ServerResponse,
  body: Buffer,
  contentType: string,
  extraHeaders?: Record<string, string>,
): void {
  if (res.headersSent || res.writableEnded) return
  res.writeHead(200, {
    'content-type': contentType,
    'content-length': body.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  })
  res.end(body)
}

/** Read a JSON object body with a hard byte cap. */
function readJsonBody(req: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0
    let done = false
    const chunks: Buffer[] = []
    const finish = (fn: () => void) => {
      if (done) return
      done = true
      fn()
    }
    req.on('data', (chunk: Buffer | string) => {
      if (done) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
      size += buffer.length
      if (size > limit) {
        finish(() => {
          try {
            req.pause?.()
          } catch {
            // Draining is best-effort once the cap is hit.
          }
          reject(new RouteError(413, 'graphify/body-too-large', `request body exceeds ${limit} bytes`))
        })
        return
      }
      chunks.push(buffer)
    })
    req.on('end', () => {
      finish(() => {
        const text = Buffer.concat(chunks).toString('utf8').trim()
        if (text === '') {
          resolve({})
          return
        }
        try {
          const parsed: unknown = JSON.parse(text)
          if (!isRecord(parsed)) {
            reject(new RouteError(400, 'graphify/invalid-json', 'request body must be a JSON object'))
            return
          }
          resolve(parsed)
        } catch {
          reject(new RouteError(400, 'graphify/invalid-json', 'request body is not valid JSON'))
        }
      })
    })
    req.on('error', (error) => {
      finish(() => reject(new RouteError(400, 'graphify/body-read-failed', `could not read request body: ${errorMessage(error)}`)))
    })
  })
}

const KNOWN_ROUTES: Record<string, string> = {
  [`${WEB_ROUTE_PREFIX}/api/workspaces`]: 'GET',
  [`${WEB_ROUTE_PREFIX}/api/status`]: 'GET',
  [`${WEB_ROUTE_PREFIX}/api/report`]: 'GET',
  [`${WEB_ROUTE_PREFIX}/graph.html`]: 'GET',
  [`${WEB_ROUTE_PREFIX}/api/build`]: 'POST',
  [`${WEB_ROUTE_PREFIX}/api/build/jobs`]: 'POST',
  [`${WEB_ROUTE_PREFIX}/api/build/jobs/current`]: 'GET',
  [`${WEB_ROUTE_PREFIX}/api/build/jobs/cancel`]: 'POST',
  [`${WEB_ROUTE_PREFIX}/api/scope`]: 'GET',
  [`${WEB_ROUTE_PREFIX}/api/scope/plan`]: 'POST',
  [`${WEB_ROUTE_PREFIX}/api/export`]: 'POST',
}

const lazyJobManagers = new WeakMap<WebRoutesDeps, BuildJobManager>()

function createJobManager(deps: WebRoutesDeps): BuildJobManager {
  return new BuildJobManager({
    config: deps.config,
    logger: deps.logger,
    scopeEnabled: deps.config.scope?.enabled !== false,
    scopeAi: scopeAiFromConfig(deps.config, deps.hostLlm),
    planScope: deps.scopeOps?.plan,
    applyScope: deps.scopeOps?.apply,
  })
}

/** Resolve the job manager for a request. Injected in production; lazy for direct test calls. */
function jobsFor(deps: WebRoutesDeps): BuildJobManager {
  if (deps.jobs) return deps.jobs
  let manager = lazyJobManagers.get(deps)
  if (!manager) {
    manager = createJobManager(deps)
    lazyJobManagers.set(deps, manager)
  }
  return manager
}

function scopePlanFile(root: string): string {
  return path.join(root, 'graphify-out', '.dsh-graphify-scope.json')
}

function readStoredScopePlan(root: string): ScopePlan | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(scopePlanFile(root), 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const record = parsed as Record<string, unknown>
    if (record.version !== 1 || !Array.isArray(record.excludes) || !Array.isArray(record.decisions)) return null
    return parsed as ScopePlan
  } catch {
    return null
  }
}

/** Parse a JSON request body's optional `mode` (defaults to 'code'). */
function readBuildMode(body: Record<string, unknown>): BuildMode {
  if (body.mode !== undefined && body.mode !== null && typeof body.mode !== 'string') {
    throw new RouteError(400, 'graphify/invalid-mode', `mode must be one of ${BUILD_MODES.join(', ')}`)
  }
  const rawMode = textOf(body.mode).toLowerCase()
  const mode = rawMode === '' ? 'code' : rawMode
  if (!(BUILD_MODES as readonly string[]).includes(mode)) {
    throw new RouteError(400, 'graphify/invalid-mode', `mode must be one of ${BUILD_MODES.join(', ')}`)
  }
  return mode as BuildMode
}

/**
 * Dispatch one `/graphify-workbench/**` request.
 * Exported for tests; the registered handler calls it with the plugin context.
 */
export async function handleGraphifyWebRequest(
  ctx: Context,
  deps: WebRoutesDeps,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const { config } = deps
  let url: URL
  try {
    url = new URL(req.url ?? '/', 'http://localhost')
  } catch {
    sendError(res, 400, 'graphify/invalid-url', 'request URL is not valid')
    return
  }
  const rawPath = url.pathname.replace(/\/+$/, '') || '/'
  const method = (req.method ?? 'GET').toUpperCase()
  const routeKey = `${method} ${rawPath}`

  try {
    // Wrong method on a known path: 405 with the allowed method.
    if (KNOWN_ROUTES[rawPath] !== undefined && KNOWN_ROUTES[rawPath] !== method) {
      sendJson(
        res,
        405,
        { ok: false, error: { code: 'graphify/method-not-allowed', message: `use ${KNOWN_ROUTES[rawPath]} for ${rawPath}` } },
        { allow: KNOWN_ROUTES[rawPath] },
      )
      return
    }

    if (routeKey === `GET ${WEB_ROUTE_PREFIX}/api/workspaces`) {
      const allowed = await allowedProjects(ctx, config)
      sendJson(res, 200, { ok: true, value: allowed })
      return
    }

    if (routeKey === `GET ${WEB_ROUTE_PREFIX}/api/status`) {
      const allowed = await resolveAllowedProject(ctx, config, url.searchParams.get('path'))
      sendJson(res, 200, { ok: true, value: buildStatusPayload(ctx, config, allowed) })
      return
    }

    if (routeKey === `GET ${WEB_ROUTE_PREFIX}/api/report`) {
      const allowed = await resolveAllowedProject(ctx, config, url.searchParams.get('path'))
      const body = readArtifact(
        allowed.path,
        path.join(allowed.resolved.graphDir, REPORT_FILE),
        WEB_LIMITS.reportBytes,
        'graphify/no-report',
        'graphify/report-too-large',
      )
      sendArtifact(res, body, 'text/markdown; charset=utf-8')
      return
    }

    if (routeKey === `GET ${WEB_ROUTE_PREFIX}/graph.html`) {
      const allowed = await resolveAllowedProject(ctx, config, url.searchParams.get('path'))
      const body = readArtifact(
        allowed.path,
        path.join(allowed.resolved.graphDir, HTML_FILE),
        WEB_LIMITS.htmlBytes,
        'graphify/no-html',
        'graphify/html-too-large',
      )
      // graphify's generated page is third-party HTML rendered from repository
      // content: sandbox it into an opaque origin so it cannot reach the DSH
      // origin's APIs or credentials while its inline scripts and CDN script load.
      sendArtifact(res, body, 'text/html; charset=utf-8', {
        'content-security-policy': 'sandbox allow-scripts allow-popups allow-downloads allow-forms',
        'referrer-policy': 'no-referrer',
      })
      return
    }

    if (routeKey === `POST ${WEB_ROUTE_PREFIX}/api/build/jobs`) {
      const body = await readJsonBody(req, WEB_LIMITS.bodyBytes)
      const mode = readBuildMode(body)
      if (body.path !== undefined && body.path !== null && typeof body.path !== 'string') {
        throw new RouteError(400, 'graphify/invalid-path', 'path must be a string')
      }
      const allowed = await resolveAllowedProject(ctx, config, typeof body.path === 'string' ? body.path : null)
      let result: { job: BuildJobView; attached: boolean }
      try {
        result = jobsFor(deps).start(allowed.path, mode as BuildJobMode)
      } catch (error) {
        throw new RouteError(500, 'graphify/build-job-failed', errorMessage(error))
      }
      sendJson(res, 200, { ok: true, value: result })
      return
    }

    if (routeKey === `GET ${WEB_ROUTE_PREFIX}/api/build/jobs/current`) {
      const allowed = await resolveAllowedProject(ctx, config, url.searchParams.get('path'))
      sendJson(res, 200, { ok: true, value: { job: jobsFor(deps).get(allowed.path) } })
      return
    }

    if (routeKey === `POST ${WEB_ROUTE_PREFIX}/api/build/jobs/cancel`) {
      const body = await readJsonBody(req, WEB_LIMITS.bodyBytes)
      if (body.path !== undefined && body.path !== null && typeof body.path !== 'string') {
        throw new RouteError(400, 'graphify/invalid-path', 'path must be a string')
      }
      const allowed = await resolveAllowedProject(ctx, config, typeof body.path === 'string' ? body.path : null)
      sendJson(res, 200, { ok: true, value: { job: jobsFor(deps).cancel(allowed.path) } })
      return
    }

    if (routeKey === `GET ${WEB_ROUTE_PREFIX}/api/scope`) {
      const allowed = await resolveAllowedProject(ctx, config, url.searchParams.get('path'))
      sendJson(res, 200, {
        ok: true,
        value: { plan: readStoredScopePlan(allowed.path), enabled: config.scope?.enabled !== false },
      })
      return
    }

    if (routeKey === `POST ${WEB_ROUTE_PREFIX}/api/scope/plan`) {
      const body = await readJsonBody(req, WEB_LIMITS.bodyBytes)
      if (body.path !== undefined && body.path !== null && typeof body.path !== 'string') {
        throw new RouteError(400, 'graphify/invalid-path', 'path must be a string')
      }
      const allowed = await resolveAllowedProject(ctx, config, typeof body.path === 'string' ? body.path : null)
      const planFn = deps.scopeOps?.plan ?? planWorkspaceScope
      const applyFn = deps.scopeOps?.apply ?? applyScopePlan
      let plan: ScopePlan
      try {
        plan = await planFn(allowed.path, { ai: scopeAiFromConfig(config, deps.hostLlm), logger: deps.logger, force: true })
      } catch (error) {
        throw new RouteError(500, 'graphify/scope-failed', errorMessage(error))
      }
      let changed = false
      try {
        if (plan.excludes.length > 0) {
          const applied = await applyFn(allowed.path, plan)
          changed = applied.changed === true
        }
      } catch (error) {
        throw new RouteError(500, 'graphify/scope-apply-failed', errorMessage(error))
      }
      sendJson(res, 200, { ok: true, value: { plan, changed } })
      return
    }

    if (routeKey === `POST ${WEB_ROUTE_PREFIX}/api/build`) {
      const body = await readJsonBody(req, WEB_LIMITS.bodyBytes)
      if (body.mode !== undefined && body.mode !== null && typeof body.mode !== 'string') {
        throw new RouteError(400, 'graphify/invalid-mode', `mode must be one of ${BUILD_MODES.join(', ')}`)
      }
      const rawMode = textOf(body.mode).toLowerCase()
      const mode = rawMode === '' ? 'code' : rawMode
      if (!(BUILD_MODES as readonly string[]).includes(mode)) {
        throw new RouteError(400, 'graphify/invalid-mode', `mode must be one of ${BUILD_MODES.join(', ')}`)
      }
      if (body.path !== undefined && body.path !== null && typeof body.path !== 'string') {
        throw new RouteError(400, 'graphify/invalid-path', 'path must be a string')
      }
      const allowed = await resolveAllowedProject(ctx, config, typeof body.path === 'string' ? body.path : null)
      const controller = new AbortController()
      if (typeof (res as unknown as { on?: unknown }).on === 'function') {
        res.on('close', () => {
          if ((res as unknown as { writableEnded?: boolean }).writableEnded !== true) controller.abort()
        })
      }
      try {
        const build = deps.ops?.build ?? runGraphifyBuild
        const result = await build(config, {
          mode: mode as BuildMode,
          projectRoot: allowed.path,
          signal: controller.signal,
        })
        sendJson(res, 200, {
          ok: true,
          value: {
            ok: result?.ok === true,
            text: typeof result?.text === 'string' ? result.text : '',
            exitCode: typeof result?.exitCode === 'number' ? result.exitCode : null,
            mode,
            project: allowed.path,
          },
        })
      } catch (error) {
        sendError(res, 500, 'graphify/build-failed', errorMessage(error))
      }
      return
    }

    if (routeKey === `POST ${WEB_ROUTE_PREFIX}/api/export`) {
      const body = await readJsonBody(req, WEB_LIMITS.bodyBytes)
      if (body.format !== undefined && body.format !== null && typeof body.format !== 'string') {
        throw new RouteError(400, 'graphify/invalid-format', `format must be one of ${EXPORT_FORMATS.join(', ')}`)
      }
      const format = textOf(body.format).toLowerCase() || 'wiki'
      if (!(EXPORT_FORMATS as readonly string[]).includes(format)) {
        throw new RouteError(400, 'graphify/invalid-format', `format must be one of ${EXPORT_FORMATS.join(', ')}`)
      }
      if (body.path !== undefined && body.path !== null && typeof body.path !== 'string') {
        throw new RouteError(400, 'graphify/invalid-path', 'path must be a string')
      }
      const allowed = await resolveAllowedProject(ctx, config, typeof body.path === 'string' ? body.path : null)
      const controller = new AbortController()
      if (typeof (res as unknown as { on?: unknown }).on === 'function') {
        res.on('close', () => {
          if ((res as unknown as { writableEnded?: boolean }).writableEnded !== true) controller.abort()
        })
      }
      try {
        const exportOp = deps.ops?.export ?? runGraphifyExport
        const result = await exportOp(config, {
          format,
          projectRoot: allowed.path,
          signal: controller.signal,
        })
        sendJson(res, 200, {
          ok: true,
          value: {
            ok: result?.ok === true,
            text: typeof result?.text === 'string' ? result.text : '',
            exitCode: typeof result?.exitCode === 'number' ? result.exitCode : null,
            format,
            project: allowed.path,
          },
        })
      } catch (error) {
        sendError(res, 500, 'graphify/export-failed', errorMessage(error))
      }
      return
    }

    sendError(res, 404, 'graphify/not-found', `unknown route ${method} ${rawPath}`)
  } catch (error) {
    if (error instanceof RouteError) {
      sendError(res, error.status, error.code, error.message)
      return
    }
    deps.logger?.warn?.('[dsh-graphify-workbench] web route failed', error)
    sendError(res, 500, 'graphify/internal', errorMessage(error))
  }
}

/**
 * Register the workbench's HTTP surface on `ctx.webServer`.
 *
 * Returns a disposer. When the context exposes `ctx.effect`, the route is also
 * owned by an effect so plugin disposal (or the returned disposer) removes it;
 * disposing twice is harmless. Missing or failing webServer never throws.
 */
export function registerGraphifyWebRoutes(ctx: Context, deps: WebRoutesDeps): () => void {
  const { config, logger } = deps
  const augmented = config as Config & WebConfigLike
  if (augmented.web?.enabled === false) return () => {}

  let disposed = false
  // Use the DSH host's configured model for the optional AI scope review when
  // available (no extra API key); fall back to the configured env-key endpoint.
  const hostLlm = deps.hostLlm ?? createHostLlmText(ctx)
  const baseDeps: WebRoutesDeps = hostLlm ? { ...deps, hostLlm } : deps
  const ownedJobs = deps.jobs ? null : createJobManager(baseDeps)
  const routeDeps: WebRoutesDeps = ownedJobs ? { ...baseDeps, jobs: ownedJobs } : baseDeps

  const mount = (): (() => void) => {
    if (disposed) return () => {}
    const webServer =
      (ctx as unknown as { webServer?: WebServerLike }).webServer ?? getService<WebServerLike>(ctx, 'webServer')
    if (!webServer || typeof webServer.register !== 'function') return () => {}
    const register = webServer.register
    const hub = webRouteHubFor(webServer)
    const activeHandler = (req: IncomingMessage, res: ServerResponse): void => {
      void handleGraphifyWebRequest(ctx, routeDeps, req, res).catch((error) => {
        logger?.warn?.('[dsh-graphify-workbench] unhandled web route error', error)
        sendError(res, 500, 'graphify/internal', errorMessage(error))
      })
    }
    hub.handler = activeHandler
    hub.mounts += 1
    let released = false

    const registerWithRetry = (attempt: number): void => {
      if (hub.unregister !== null || hub.mounts <= 0 || hub.handler !== activeHandler) return
      try {
        const result = register.call(webServer, {
          kind: 'prefix',
          path: WEB_ROUTE_PREFIX,
          handler: (req, res) => {
            const current = hub.handler
            if (current !== null) current(req, res)
            else sendError(res, 503, 'graphify/unavailable', 'Graphify workbench is not active')
          },
        })
        hub.unregister = typeof result === 'function' ? result : () => {}
      } catch (error) {
        if (attempt < 8 && hub.mounts > 0 && hub.handler === activeHandler) {
          // HMR can mount the replacement before the old route is released;
          // retry briefly so the new handler takes over the prefix.
          const timer = setTimeout(() => registerWithRetry(attempt + 1), 150 * (attempt + 1))
          timer.unref?.()
          return
        }
        logger?.warn?.('[dsh-graphify-workbench] could not register web routes', error)
      }
    }
    registerWithRetry(0)

    return () => {
      if (released) return
      released = true
      hub.mounts = Math.max(0, hub.mounts - 1)
      if (hub.handler === activeHandler) hub.handler = null
      // Any build still running belongs to this mounted route; cancel it on disposal.
      try {
        ownedJobs?.dispose()
      } catch {
        // Ignore disposal failures.
      }
      if (hub.mounts === 0) {
        const release = hub.unregister
        hub.unregister = null
        try {
          release?.()
        } catch (error) {
          logger?.warn?.('[dsh-graphify-workbench] could not release web routes', error)
        }
      }
    }
  }

  let innerCleanup: (() => void) | undefined
  const effect = (ctx as unknown as { effect?: (fn: () => (() => void), label?: string) => unknown }).effect
  if (typeof effect === 'function') {
    try {
      effect.call(ctx, () => {
        innerCleanup = mount()
        return () => {
          innerCleanup?.()
          innerCleanup = undefined
        }
      }, 'dsh-graphify-workbench: web routes')
    } catch (error) {
      logger?.warn?.('[dsh-graphify-workbench] could not scope web routes to an effect', error)
      innerCleanup = mount()
    }
  } else {
    innerCleanup = mount()
  }

  return () => {
    disposed = true
    const release = innerCleanup
    innerCleanup = undefined
    try {
      release?.()
    } catch (error) {
      logger?.warn?.('[dsh-graphify-workbench] could not dispose web routes', error)
    }
  }
}
