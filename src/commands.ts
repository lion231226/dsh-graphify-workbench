import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Config } from './config.ts'
import {
  resolveGraphifyCliRuntime,
  resolveGraphifyRuntime,
  terminateChildProcess,
  DEFAULT_GRAPHIFY_VERSION,
} from './server-process.ts'
import {
  INDEX_METADATA_FILENAME,
  readGraphifyIndexMetadata,
  writeGraphifyIndexMetadata,
  performPostUpdateValidation,
  getChangedSourceInventory,
  isSafeChange,
} from './freshness.ts'
import { runGraphifyBuild, runGraphifyCliCommand } from './cli-ops.ts'
import { GraphifyMcpClient, type ClientLogger } from './client.ts'
import { ProjectResolver } from './project-resolver.ts'
import { collectGraphifyStatus, formatGraphifyStatus } from './status.ts'

export interface CommandInvocation {
  commandId?: unknown
  agent: {
    readonly session: {
      readonly header: {
        readonly cwd?: string
      }
    }
  }
  rawInput: string
  attachments?: readonly unknown[]
  signal: AbortSignal
}

export type CommandResult =
  | { kind: 'success'; text?: string; sourceEventSeq?: number }
  | { kind: 'error'; text: string }

export interface CommandDefinition {
  name: string
  description: string
  /** DSH 0.4.0-rc.1 `CommandInputDescriptor`: free-form hint and optional attachment admission. */
  input?: { hint: string; attachments?: boolean }
  recordInput?: boolean
  handler: (invocation: CommandInvocation) => CommandResult | Promise<CommandResult>
}

/** Parsed Graphify build/update request supported by the direct DSH command surface. */
export interface GraphifyCommandRequest {
  readonly operation: 'build' | 'update'
  readonly projectRoot: string
  readonly flags: readonly string[]
}

/** One parsed `/graphify` invocation. Build/update/full/status run in the host; everything else goes to the CLI. */
export type GraphifyAction =
  | { readonly kind: 'build'; readonly projectRoot: string; readonly flags: string[] }
  | { readonly kind: 'update'; readonly projectRoot: string; readonly flags: string[] }
  | { readonly kind: 'full'; readonly projectRoot: string; readonly flags: string[] }
  | { readonly kind: 'status'; readonly projectRoot: string }
  | { readonly kind: 'delegate'; readonly input: string; readonly projectRoot: string }

/** Optional collaborators injected by the plugin host (tests may omit them). */
export interface GraphifyCommandOptions {
  resolver?: ProjectResolver
  client?: GraphifyMcpClient
  logger?: ClientLogger
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    commands: {
      register: (def: CommandDefinition) => () => void
      [key: string]: unknown
    }
  }
}

const BUILD_FLAGS = ['--force', '--no-cluster', '--code-only'] as const
const UPDATE_FLAGS = ['--force', '--no-cluster'] as const
const FULL_FLAGS = ['--force', '--no-cluster', '--code-only'] as const

/**
 * Every flag the host-side `/graphify` grammar understands. The valid set is
 * per-subcommand: `update` accepts only `--force` and `--no-cluster` (matching
 * upstream `graphify update`), while `build`/`full` additionally accept
 * `--code-only`. Export mirrors the previous public surface.
 */
export const ALLOWED_GRAPHIFY_FLAGS = ['--force', '--no-cluster', '--code-only'] as const

function acceptedFlagsFor(kind: 'build' | 'update' | 'full'): readonly string[] {
  return kind === 'update' ? UPDATE_FLAGS : kind === 'full' ? FULL_FLAGS : BUILD_FLAGS
}

function describeAcceptedFlags(kind: 'build' | 'update' | 'full'): string {
  const flags = acceptedFlagsFor(kind)
  const quoted = flags.map((flag) => `\`${flag}\``)
  return quoted.length === 1 ? quoted[0] : `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`
}

/** Parses a single build-like argument list: at most one project path plus allowlisted flags. */
function parseBuildLike(
  tokens: readonly string[],
  baseProjectRoot: string,
  kind: 'build' | 'update' | 'full'
): { projectRoot: string; flags: string[] } {
  const flags = tokens.filter((token) => token.startsWith('-'))
  const paths = tokens.filter((token) => !token.startsWith('-'))
  if (paths.length > 1) {
    throw new Error(`Use one project path for \`/graphify ${kind}\`.`)
  }
  const accepted = acceptedFlagsFor(kind)
  const invalid = flags.find((flag) => !accepted.includes(flag))
  if (invalid !== undefined) {
    throw new Error(`Only ${describeAcceptedFlags(kind)} are accepted by \`/graphify ${kind}\` (got \`${invalid}\`).`)
  }
  return {
    projectRoot: paths[0] ? path.resolve(baseProjectRoot, paths[0]) : baseProjectRoot,
    flags,
  }
}

/**
 * Parses any `/graphify` input into a host action. Host-owned actions are
 * `build [code|update|full]`, `update`, `full`, and `status`; all other
 * subcommands (`export`, `query`, `path`, `explain`, `affected`, `god`,
 * `lookup`, `adv`, `help`, ...) are delegated verbatim to the Graphify CLI by
 * `runGraphifyCliCommand`.
 *
 * `/graphify build` and `/graphify build code` are **AST-only** builds
 * (handled as `graphify update`). `/graphify full` / `/graphify build full`
 * run semantic extraction. `/graphify build --code-only` is the extract-based
 * full scan that skips semantic sources; it deliberately records no
 * full-corpus freshness baseline.
 */
export function parseGraphifyAction(rawInput: string, projectRoot: string): GraphifyAction {
  const input = rawInput ?? ''
  const tokens = tokenize(input)
  const first = (tokens[0] ?? '').toLowerCase()

  if (first === 'status') {
    const rest = tokens.slice(1)
    const flags = rest.filter((token) => token.startsWith('-'))
    const paths = rest.filter((token) => !token.startsWith('-'))
    if (flags.length > 0) throw new Error('`/graphify status` does not accept flags.')
    if (paths.length > 1) throw new Error('`/graphify status` accepts at most one project path.')
    return { kind: 'status', projectRoot: paths[0] ? path.resolve(projectRoot, paths[0]) : projectRoot }
  }

  if (first === 'full') {
    const parsed = parseBuildLike(tokens.slice(1), projectRoot, 'full')
    return { kind: 'full', ...parsed }
  }

  if (first === '' || first === 'build') {
    const afterCommand = first === 'build' ? tokens.slice(1) : tokens
    const mode = (afterCommand[0] ?? '').toLowerCase()
    if (mode === 'full') {
      const parsed = parseBuildLike(afterCommand.slice(1), projectRoot, 'full')
      return { kind: 'full', ...parsed }
    }
    if (mode === 'update') {
      const parsed = parseBuildLike(afterCommand.slice(1), projectRoot, 'update')
      return { kind: 'update', ...parsed }
    }
    const rest = mode === 'code' ? afterCommand.slice(1) : afterCommand
    const parsed = parseBuildLike(rest, projectRoot, 'build')
    return { kind: 'build', ...parsed }
  }

  if (first === 'update') {
    const parsed = parseBuildLike(tokens.slice(1), projectRoot, 'update')
    return { kind: 'update', ...parsed }
  }

  return { kind: 'delegate', input, projectRoot }
}

/**
 * Parses `/graphify [build|update] [path] [flags]` against the receiving
 * Session's project root. Kept for build/update callers; other subcommands are
 * routed through {@link parseGraphifyAction} / `runGraphifyCliCommand`.
 */
export function parseGraphifyCommand(rawInput: string, projectRoot: string): GraphifyCommandRequest {
  const action = parseGraphifyAction(rawInput, projectRoot)
  if (action.kind === 'build' || action.kind === 'update') {
    return { operation: action.kind, projectRoot: action.projectRoot, flags: action.flags }
  }
  if (action.kind === 'full') {
    throw new Error('`/graphify build full` runs the full extraction path; use `/graphify build full` or the `graphify_build` tool.')
  }
  throw new Error('`/graphify` queries and other subcommands are delegated to the Graphify CLI; parseGraphifyCommand only parses build/update.')
}

/** Splits the small command grammar while retaining quoted project paths. */
function tokenize(input: string): string[] {
  const tokens: string[] = []
  let token = ''
  let quote: '"' | "'" | undefined
  let escaping = false

  for (const character of input.trim()) {
    if (escaping) {
      token += character
      escaping = false
      continue
    }
    if (character === '\\') {
      escaping = true
      continue
    }
    if (quote) {
      if (character === quote) quote = undefined
      else token += character
      continue
    }
    if (character === '"' || character === "'") {
      quote = character
      continue
    }
    if (/\s/.test(character)) {
      if (token) tokens.push(token)
      token = ''
      continue
    }
    token += character
  }
  if (quote || escaping) throw new Error('The command has an unfinished quote or escape sequence.')
  if (token) tokens.push(token)
  return tokens
}

/**
 * Registers the `/graphify` host command: `status`, `build [code|update|full]`, `update`,
 * and `full` are handled in the host (freshness metadata included); every other
 * subcommand is delegated to the Graphify CLI via `runGraphifyCliCommand`.
 */
export function registerGraphifyCommand(
  ctx: Context,
  config: Config,
  defaultProjectRoot: string,
  options?: GraphifyCommandOptions
): () => void {
  const logger = options?.logger
  const resolver = options?.resolver ?? new ProjectResolver(config)
  let fallbackClient: GraphifyMcpClient | undefined

  /**
   * The shared MCP client supplied by the plugin, or a lazily created one for
   * standalone `/graphify status` calls (never connected unless probing).
   */
  const statusClientFor = (cwd: string): GraphifyMcpClient => {
    if (options?.client) return options.client
    if (!fallbackClient) {
      fallbackClient = new GraphifyMcpClient({
        cwd,
        timeoutMs: config.timeoutMs,
        reconnect: { enabled: false },
        logger,
        resolveRuntime: () => resolveGraphifyRuntime(config),
      })
    }
    return fallbackClient
  }

  const handleStatus = async (targetProjectRoot: string, signal: AbortSignal): Promise<CommandResult> => {
    if (signal?.aborted) return { kind: 'error', text: 'Graphify command cancelled' }
    const project = resolver.resolve({ explicitPath: targetProjectRoot })
    const client = statusClientFor(project.projectRoot)
    // Probe only with the plugin's shared client; a standalone status call
    // must not spawn an MCP server just to render diagnostics.
    const status = await collectGraphifyStatus(project, client, config, { probe: Boolean(options?.client) })
    return { kind: 'success', text: formatGraphifyStatus(status) }
  }

  const handleFullBuild = async (
    targetProjectRoot: string,
    flags: readonly string[],
    signal: AbortSignal
  ): Promise<CommandResult> => {
    const projectRoot = path.resolve(targetProjectRoot)
    const canonicalGraphJson = path.join(projectRoot, 'graphify-out', 'graph.json')
    const result = await runGraphifyBuild(config, {
      mode: 'full',
      projectRoot,
      flags: [...flags],
      signal,
    })
    if (!result.ok) {
      return { kind: 'error', text: result.text || 'Graphify full build failed.' }
    }
    const text = result.text
    if (performPostUpdateValidation(projectRoot, canonicalGraphJson)) {
      let meta = null
      try {
        meta = writeGraphifyIndexMetadata(projectRoot, canonicalGraphJson)
      } catch {
        // Metadata recording failure ignored
      }
      if (meta?.git?.baselineComplete === true) {
        return { kind: 'success', text }
      }
      return {
        kind: 'success',
        text: `${text}\n\nWarning: Graphify full build completed, but dsh-graphify could not capture a complete source-state baseline. Freshness remains unverified.`,
      }
    }
    return {
      kind: 'success',
      text: `${text}\n\nWarning: Post-build validation failed for graph.json. Freshness metadata was not recorded.`,
    }
  }

  const handleDelegated = async (
    input: string,
    projectRoot: string,
    signal: AbortSignal
  ): Promise<CommandResult> => {
    const result = await runGraphifyCliCommand(config, input, projectRoot, signal)
    if (result.ok) {
      return { kind: 'success', text: result.text || 'Graphify completed successfully.' }
    }
    return { kind: 'error', text: result.text || `Graphify exited with ${result.exitCode ?? 'an unknown status'}.` }
  }

  const handleBuildOrUpdate = async (
    operation: 'build' | 'update',
    requestProjectRoot: string,
    flags: readonly string[],
    signal: AbortSignal
  ): Promise<CommandResult> => {
    // `/graphify build` and `/graphify build code` are the local AST-only
    // build: run the same `graphify update` path as `graphify_build {mode:
    // "code"}` and the page's Build button. A bare `graphify <path>` is
    // `graphify extract` upstream and would require an LLM key for projects
    // containing docs/PDFs/images, so never route plain builds there.
    if (operation === 'build' && !flags.includes('--code-only')) {
      const result = await runGraphifyBuild(config, {
        mode: 'code',
        projectRoot: requestProjectRoot,
        flags: [...flags],
        signal,
      })
      if (!result.ok) {
        return { kind: 'error', text: result.text || 'Graphify build failed.' }
      }
      return { kind: 'success', text: result.text }
    }

    const request: GraphifyCommandRequest = { operation, projectRoot: requestProjectRoot, flags }
    const cliResolution = resolveGraphifyCliRuntime(config, request)
    if (!cliResolution.available) {
      return {
        kind: 'error',
        text: `Graphify is not installed.\n\nInstall it with:\n  uv tool install 'graphifyy[mcp]==${DEFAULT_GRAPHIFY_VERSION}'\n\nor configure \`cliCommand\` in cordis.yml.`,
      }
    }
    const { command, args } = cliResolution
    const canonicalGraphJson = path.join(request.projectRoot, 'graphify-out', 'graph.json')

    if (request.operation === 'build') {
      const isCodeOnly = request.flags.includes('--code-only')
      const text = await runGraphify(command, args, request.projectRoot, signal)

      if (isCodeOnly) {
        // --code-only builds skip semantic/document sources; do not establish full-corpus baseline.
        // Best-effort unlink preexisting index metadata so old baseline is not falsely assumed for new graph.
        try {
          const metaPath = path.join(path.dirname(canonicalGraphJson), INDEX_METADATA_FILENAME)
          if (fs.existsSync(metaPath)) {
            fs.unlinkSync(metaPath)
          }
        } catch {
          // Ignore unlink error
        }
        return {
          kind: 'success',
          text: `${text}\n\nNote: Graphify code-only build completed. Because --code-only skips semantic/document sources, this build does not establish a full-corpus freshness baseline.`,
        }
      }

      if (performPostUpdateValidation(request.projectRoot, canonicalGraphJson)) {
        let meta = null
        try {
          meta = writeGraphifyIndexMetadata(request.projectRoot, canonicalGraphJson)
        } catch {
          // Metadata recording failure ignored
        }
        if (meta?.git?.baselineComplete === true) {
          return { kind: 'success', text }
        }
        return {
          kind: 'success',
          text: `${text}\n\nWarning: Graphify build completed, but dsh-graphify could not capture a complete source-state baseline. Freshness remains unverified.`,
        }
      }
      return {
        kind: 'success',
        text: `${text}\n\nWarning: Post-build validation failed for graph.json. Freshness metadata was not recorded.`,
      }
    }

    // Incremental update (/graphify update)
    const priorMeta = readGraphifyIndexMetadata(request.projectRoot, canonicalGraphJson)
    let eligibleForCheckpoint = false
    let checkpointBlockReason = ''

    const isTrustworthyV3 =
      priorMeta !== null &&
      priorMeta.version === 3 &&
      priorMeta.git !== undefined &&
      priorMeta.git.baselineComplete === true &&
      priorMeta.git.indexedPaths !== undefined

    if (!isTrustworthyV3) {
      eligibleForCheckpoint = false
      checkpointBlockReason =
        'Freshness metadata predates source-state tracking or has incomplete baseline. Freshness checkpoint was not advanced. Run a full Graphify build (/graphify build) to establish a trustworthy freshness baseline.'
    } else {
      const inventory = getChangedSourceInventory(request.projectRoot, priorMeta, canonicalGraphJson)
      if (!inventory.complete) {
        eligibleForCheckpoint = false
        checkpointBlockReason =
          inventory.reason ||
          'Source state relative to indexed graph baseline could not be safely verified. Freshness checkpoint was not advanced. Run a full Graphify build (/graphify build) to make the graph fully current.'
      } else {
        const unsupportedSources = inventory.files.filter((f) => !isSafeChange(f))
        if (unsupportedSources.length > 0) {
          eligibleForCheckpoint = false
          checkpointBlockReason =
            'Semantic or unsupported source changes were detected. Freshness checkpoint was not advanced. Run a full Graphify build (/graphify build) to make the graph fully current.'
        } else {
          eligibleForCheckpoint = true
        }
      }
    }

    const text = await runGraphify(command, args, request.projectRoot, signal)

    if (eligibleForCheckpoint) {
      if (performPostUpdateValidation(request.projectRoot, canonicalGraphJson)) {
        // Re-verify that no unsupported sources were introduced concurrently during the update
        const postInventory = getChangedSourceInventory(request.projectRoot, priorMeta, canonicalGraphJson)
        const postUnsupported = postInventory.complete ? postInventory.files.filter((f) => !isSafeChange(f)) : []
        if (postInventory.complete && postUnsupported.length === 0) {
          let updatedMeta = null
          try {
            updatedMeta = writeGraphifyIndexMetadata(request.projectRoot, canonicalGraphJson)
          } catch {
            // Ignore metadata recording failure
          }
          if (updatedMeta?.git?.baselineComplete === true) {
            return { kind: 'success', text }
          }
          return {
            kind: 'success',
            text: `${text}\n\nWarning: Graphify incremental update completed, but dsh-graphify could not capture a complete source-state baseline. Freshness remains unverified.`,
          }
        }
        return {
          kind: 'success',
          text: `${text}\n\nNote: Graphify incremental update completed, but source state changed during update. Freshness checkpoint was not advanced. Run a full Graphify build (/graphify build) to make the graph fully current.`,
        }
      }
      return {
        kind: 'success',
        text: `${text}\n\nWarning: Post-update validation failed for graph.json. Freshness metadata was not recorded.`,
      }
    }
    return {
      kind: 'success',
      text: `${text}\n\nNote: Graphify incremental update completed, but ${checkpointBlockReason}`,
    }
  }

  const def: CommandDefinition = {
    name: 'graphify',
    description:
      "Graphify knowledge-graph workbench: status | build [code|update|full] | update | full (host; build/update are local AST, full is semantic extraction; freshness metadata included) and export | query | path | explain | affected | god | lookup | adv | ... (delegated to the Graphify CLI), without a model round-trip.",
    input: {
      hint: '[status | build [code|update|full] | update | full | export <format> | query "<q>" | path <a> <b> | explain <node> | affected <node> | god | lookup <def|callers|...> | adv <action>] [path] [--force] [--no-cluster] (build/full also accept --code-only)',
    },
    async handler(invocation: CommandInvocation): Promise<CommandResult> {
      try {
        const projectRoot = invocation.agent.session.header.cwd || defaultProjectRoot
        const rawInput = invocation.rawInput ?? ''
        const action = parseGraphifyAction(rawInput, projectRoot)
        switch (action.kind) {
          case 'status':
            return await handleStatus(action.projectRoot, invocation.signal)
          case 'full':
            return await handleFullBuild(action.projectRoot, action.flags, invocation.signal)
          case 'delegate':
            return await handleDelegated(action.input, action.projectRoot, invocation.signal)
          case 'build':
          case 'update':
          default:
            return await handleBuildOrUpdate(action.kind, action.projectRoot, action.flags, invocation.signal)
        }
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error)
        try {
          logger?.debug?.(`[dsh-graphify] /graphify failed: ${text}`)
        } catch {
          // Logging must never mask the error result.
        }
        return { kind: 'error', text: `Graphify failed: ${text}` }
      }
    },
  }

  const unregister = ctx.commands.register(def)
  return () => {
    try {
      unregister()
    } finally {
      if (fallbackClient) {
        const client = fallbackClient
        fallbackClient = undefined
        try {
          void client.dispose().catch(() => {})
        } catch {
          // Ignore disposal errors
        }
      }
    }
  }
}

/** Runs Graphify while preserving a bounded, useful result for the command UI. */
function runGraphify(command: string, args: readonly string[], cwd: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let stdout = ''
    let stderr = ''
    let settled = false
    const onAbort = () => {
      terminateChildProcess(child).finally(() => {
        settle(() => reject(new Error('Graphify command cancelled')))
      })
    }
    const settle = (action: () => void) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      action()
    }
    const append = (current: string, chunk: Buffer) => {
      const combined = current + chunk.toString('utf8')
      return combined.length > 65_536 ? combined.slice(-65_536) : combined
    }

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = append(stdout, chunk)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = append(stderr, chunk)
    })
    signal.addEventListener('abort', onAbort, { once: true })
    child.once('error', (error) => settle(() => reject(error)))
    child.once('close', (code, childSignal) => {
      if (signal.aborted) {
        settle(() => reject(new Error('Graphify command cancelled')))
        return
      }
      if (code === 0) {
        settle(() => resolve(stdout || 'Graphify completed successfully.'))
        return
      }
      const status = childSignal ? `signal ${childSignal}` : `code ${code ?? 'unknown'}`
      settle(() => reject(new Error(stderr || stdout || `Graphify exited with ${status}`)))
    })
  })
}
