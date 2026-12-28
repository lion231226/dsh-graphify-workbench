import type { Context } from '@deepseek-ai/cordis'
import type { PromptAssemblyContext, PromptSection, DetectedGraph, ResolvedProject } from './types.ts'
import type { Config } from './config.ts'
import { getPrefixedToolName } from './tools.ts'
import { ProjectResolver } from './project-resolver.ts'

/**
 * Extracts the session working directory from a DSH 0.4.0-rc.1 assembly context
 * (`{ session: { header: { cwd } } }`), tolerating direct `cwd` and legacy
 * `agent.session.header.cwd` shapes used by tests and older callers.
 */
export function extractPromptCwd(context: unknown): string | undefined {
  if (!context || typeof context !== 'object') return undefined
  const record = context as Record<string, unknown>
  const session = record.session as { header?: { cwd?: unknown } } | undefined
  const agent = record.agent as { session?: { header?: { cwd?: unknown } } } | undefined
  const candidates: unknown[] = [session?.header?.cwd, agent?.session?.header?.cwd, record.cwd]
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
  }
  return undefined
}

/**
 * Creates the Graphify decision-policy prompt section for coding agents.
 *
 * The section is dynamic and graph-gated: its `text(context)` resolves the
 * session project from the assembly context (or config `cwd`) through the
 * {@link ProjectResolver} and returns `''` unless a graph exists there, so
 * projects without a graph receive zero prompt injection.
 *
 * Text reflects the configured tool prefix (default `graphify_`) and
 * compact/full tool mode, and names the real model-facing tools including the
 * CLI-backed `graphify_build` / `graphify_export` / `graphify_lookup` /
 * `graphify_advanced` surface.
 */
export function createGraphifyPromptSection(
  _detectedGraph?: DetectedGraph | ResolvedProject | null,
  config?: Config,
  customResolver?: ProjectResolver
): PromptSection {
  const prefix = config?.toolPrefix ?? 'graphify_'
  const isCompact = config?.toolMode === 'compact'

  // Default resolver when the caller (e.g. a unit test) did not supply one.
  const effectiveConfig = {
    ...(config ?? {}),
    autoDetect: config?.autoDetect ?? true,
  } as Config
  const resolver = customResolver ?? new ProjectResolver(effectiveConfig)

  const tool = (baseName: string): string => getPrefixedToolName(baseName, prefix)

  const queryTool = tool('query_graph')
  const affectedTool = tool('affected')
  const nodeTool = tool('get_node')
  const sectionTool = tool('get_section')
  const neighborsTool = tool('get_neighbors')
  const pathTool = tool('shortest_path')
  const statusTool = tool('graphify_status')
  const projectResourceTool = tool('graphify_project_resource')

  const hasGraphForContext = (context: PromptAssemblyContext | undefined): boolean => {
    try {
      const sessionCwd = extractPromptCwd(context)
      return resolver.resolve(sessionCwd ? { agentCwd: sessionCwd } : undefined).hasGraph
    } catch {
      return false
    }
  }

  const buildText = (): string => {
    const lines: string[] = [
      '## Graphify Knowledge Graph & Decision Policy',
      '',
      'This workspace has a local Graphify knowledge graph (`graphify-out/graph.json`). Use it to navigate structure, dependencies, blast radius, and docs before reading raw source.',
      '',
      '### Decision Policy: When to use Graphify',
      `- Architecture or concept discovery: start with \`${queryTool}\` (BFS for broad context, DFS for deep traces).`,
      `- Exact symbol or interface details: use \`${nodeTool}\` with the symbol label or ID.`,
      `- Direct callers, callees, or dependencies: use \`${neighborsTool}\`.`,
      `- Blast radius before editing or refactoring: use \`${affectedTool}\` (reverse traversal of callers, importers, referencing files).`,
      `- Relationship or call path between two modules: use \`${pathTool}\`.`,
      `- Markdown sections and docs: use \`${sectionTool}\` to read a heading's text instead of opening the .md file.`,
      `- Graph usability, freshness, or runtime diagnostics: use \`${statusTool}\`.`,
    ]

    if (!isCompact) {
      const godTool = tool('god_nodes')
      const commTool = tool('get_community')
      const cyclesTool = tool('import_cycles')
      const prImpactTool = tool('get_pr_impact')
      lines.push(
        `- Core abstractions and high-degree hub nodes: use \`${godTool}\`.`,
        `- Cluster and module boundaries: use \`${commTool}\`.`,
        `- Circular import dependencies: use \`${cyclesTool}\`.`,
        `- Pull request review and blast radius: use \`${prImpactTool}\` or \`${tool('list_prs')}\` / \`${tool('triage_prs')}\`.`
      )
    }

    lines.push(
      `- Pre-generated reports and audits: use \`${projectResourceTool}\` (e.g. \`resource: 'report'\`, \`resource: 'wiki'\`, or \`resource: 'stats'\`).`,
      '',
      '### Building, Refreshing, and Exporting',
      '- `graphify_build` builds or refreshes the graph: `mode: "code"` or `"update"` runs the fast AST-only `graphify update` (no LLM key); `mode: "full"` runs headless `graphify extract` (AST + semantic extraction, needs an LLM backend key).'
    )

    const autoIndexMode = config?.autoIndex?.mode
    if (autoIndexMode === 'auto') {
      lines.push(
        '- Auto-indexing is enabled (`autoIndex.mode: "auto"`): new workspaces are built automatically and file edits trigger background incremental updates, so do not run `graphify_build` just to refresh after edits. Check `graphify_status` when freshness is uncertain; if it reports stale because non-code files changed, a full (`mode: "full"`) refresh may be required.'
      )
    } else if (autoIndexMode === 'watch') {
      lines.push(
        '- Auto-indexing is enabled in watch mode (`autoIndex.mode: "watch"`): edits to workspaces that already have a graph trigger background incremental updates. Check `graphify_status` when freshness is uncertain.'
      )
    }

    if (!isCompact) {
      lines.push(
        '- `graphify_export` writes a local artifact: `format: "html" | "svg" | "graphml" | "obsidian" | "wiki" | "callflow-html" | "neo4j" | "falkordb"`.',
        '- `graphify_lookup` is the cheap `file:line` surface: `def`, `callers`, `callees`, `chain`, `importers`, `tests`, `outline`.',
        '- `graphify_advanced` covers the rest of the CLI: cluster, label, tree, reflect, save-result, merge-graphs, global graph, git hooks, add URL, clone repo, PR dashboard, benchmark, check-update, diagnose, provider list.'
      )
    }

    lines.push(
      '',
      '### Authoritative Source Principle',
      '1. **Query the graph first; source files remain authoritative**: use Graphify to pinpoint relevant directories, symbols, call paths and files, then read the actual source files for implementation details.',
      '2. **Never edit blind**: Do NOT modify code based solely on graph descriptions without reading the real source file.',
      '3. **Stop querying early**: Once you locate the relevant code or have enough evidence, proceed directly with file inspection or edits. Avoid redundant graph queries.',
      '4. **Trivial tasks**: For simple single-file edits or obvious locations, use direct filesystem tools rather than Graphify.',
      '',
      '### Session Reports & Diagnostics',
      `- Use \`${statusTool}\` to inspect graph status, report locations, freshness, and runtime health for the active workspace.`,
      `- When available in the workspace, refer to \`graphify-out/GRAPH_REPORT.md\` and \`graphify-out/wiki/index.md\` for structural overviews, or read them through \`${projectResourceTool}\`.`
    )

    return lines.join('\n')
  }

  return {
    name: 'graphify:guidance',
    order: 250,
    text: (context?: PromptAssemblyContext) => {
      if (!hasGraphForContext(context)) return ''
      return buildText()
    },
  }
}

/**
 * Registers the Graphify prompt section on ctx.systemPrompt if available.
 */
export function registerGraphifyPrompt(
  ctx: Context,
  detectedGraph?: DetectedGraph | ResolvedProject | null,
  config?: Config,
  resolver?: ProjectResolver
): () => void {
  if (!ctx.systemPrompt || typeof ctx.systemPrompt.section !== 'function') {
    return () => {}
  }

  const section = createGraphifyPromptSection(detectedGraph, config, resolver)
  return ctx.systemPrompt.section(section)
}
