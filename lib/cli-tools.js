/**
 * Native CLI-backed Graphify tools for DeepSeek Harness.
 *
 * Registers `graphify_build` always, and additionally `graphify_export`, `graphify_lookup`,
 * `graphify_advanced` in full tool mode. Every tool:
 * - accepts an optional `path` project directory (defaults to the session workspace via ProjectResolver);
 * - rejects an explicit `path` outside the session workspace unless `config.allowExternalProjects` is true;
 * - validates arguments before spawning the Graphify CLI (see cli-ops.ts for the allowlists);
 * - returns the baseline `{ text, isError? }` output contract and never throws to the pipeline.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ADVANCED_ACTIONS, ADVANCED_TIMEOUT_MS, DEFAULT_CLI_TIMEOUT_MS, EXPORT_FORMATS, EXPORT_TIMEOUT_MS, FULL_TIMEOUT_MS, LOOKUP_ACTIONS, isPathInside, planAdvancedToolCall, planLookup, runGraphifyBuild, runGraphifyCli, runGraphifyExport, } from "./cli-ops.js";
const CLI_TOOL_OUTPUT_SCHEMA = {
    type: 'object',
    properties: {
        text: { type: 'string', description: 'Rendered text output from the Graphify CLI operation' },
        isError: { type: 'boolean', description: 'Whether the operation resulted in an error' },
    },
    required: ['text'],
};
function renderCliOutput(_args, value) {
    if (value && typeof value === 'object' && 'text' in value) {
        return [{ type: 'text', text: String(value.text ?? '') }];
    }
    return [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }];
}
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
function asRecord(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
function okOutput(text) {
    return { text, isError: false };
}
function errorOutput(text) {
    return { text, isError: true };
}
function safeLog(logger, level, ...args) {
    try {
        const fn = logger?.[level];
        if (typeof fn === 'function')
            fn.apply(logger, args);
    }
    catch {
        // Logging must never break tool registration or execution.
    }
}
function positiveTimeout(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}
function readFlagsArg(value) {
    if (value === undefined || value === null)
        return { ok: true, flags: [] };
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
        return { ok: false, error: 'Parameter "flags" must be an array of strings.' };
    }
    return { ok: true, flags: value };
}
const PROJECT_PATH_DESCRIPTION = 'Optional project directory. Defaults to the session workspace. Relative paths resolve from the session workspace; must stay inside it unless allowExternalProjects is enabled in cordis.yml.';
const ADVANCED_PARAMETERS = {
    type: 'object',
    properties: {
        action: {
            type: 'string',
            enum: [...ADVANCED_ACTIONS],
            description: 'Advanced Graphify action to run. Each action accepts only the parameters listed for it in the descriptions below; anything else is rejected.',
        },
        path: { type: 'string', description: PROJECT_PATH_DESCRIPTION },
        question: { type: 'string', description: 'save-result: the question that was asked (required, max 4000 chars).' },
        answer: { type: 'string', description: 'save-result: the answer text to store (required, max 50000 chars).' },
        type: { type: 'string', enum: ['query', 'path_query', 'explain'], default: 'query', description: 'save-result: query type (default "query").' },
        outcome: { type: 'string', enum: ['useful', 'dead_end', 'corrected'], description: 'save-result: work-memory signal for the saved result.' },
        correction: { type: 'string', description: 'save-result: corrected answer (max 8000 chars); requires outcome "corrected".' },
        nodes: { type: 'array', items: { type: 'string' }, description: 'save-result: source node labels cited in the answer (max 50, each max 300 chars).' },
        memory_dir: { type: 'string', description: 'save-result / reflect: memory directory inside the project (default graphify-out/memory).' },
        url: { type: 'string', description: 'add-url / clone-repo: http(s) URL; clone-repo accepts GitHub repository URLs only.' },
        author: { type: 'string', description: 'add-url: tag the content author.' },
        contributor: { type: 'string', description: 'add-url: tag who added the content.' },
        dir: { type: 'string', description: 'add-url: target directory inside the project (default ./raw).' },
        branch: { type: 'string', description: 'clone-repo: branch to check out.' },
        out: {
            type: 'string',
            description: 'tree / reflect / merge-graphs / clone-repo: output path inside the project. clone-repo without out uses graphify\'s own ~/.graphify/repos cache; an explicit out must stay inside the project.',
        },
        graph: { type: 'string', description: 'tree / reflect / prs / benchmark / global-add / diagnose / section / cycles: graph.json path inside the project.' },
        graphs: { type: 'array', items: { type: 'string' }, description: 'merge-graphs: two or more graph.json paths inside the project (required).' },
        previous: { type: 'string', description: 'merge-graphs: previous merged graph.json inside the project (restores community ids).' },
        tag: { type: 'string', description: 'global-add: repo tag (--as); global-remove: tag to remove. Letters, digits, ".", "_", "-" (max 80).' },
        label: { type: 'string', description: 'tree: project label shown in the page header.' },
        root: { type: 'string', description: 'tree: filesystem root inside the project for the hierarchy.' },
        provider: { type: 'string', description: 'provider-show / provider-add / provider-remove: custom provider name.' },
        base_url: { type: 'string', description: 'provider-add: http(s) base URL of the OpenAI-compatible endpoint (required).' },
        default_model: { type: 'string', description: 'provider-add: default model name (required).' },
        env_key: { type: 'string', description: 'provider-add: environment variable holding the API key, e.g. DEEPSEEK_API_KEY (required).' },
        pricing_input: { type: 'number', description: 'provider-add: USD price per 1M input tokens (default 0).' },
        pricing_output: { type: 'number', description: 'provider-add: USD price per 1M output tokens (default 0).' },
        section: { type: 'string', description: 'section: Markdown section heading (or "docs/api.md#Heading").' },
        max_chars: { type: 'integer', description: 'section: maximum characters to print.' },
        max_children: { type: 'integer', description: 'tree: cap visible children per node (default 200).' },
        top_k_edges: { type: 'integer', description: 'tree: top-K outbound edges per symbol in the inspector.' },
        half_life_days: { type: 'number', description: 'reflect: signal weight half-life in days (default 30).' },
        min_corroboration: { type: 'integer', description: 'reflect: distinct useful results needed to prefer a node (default 2).' },
        if_stale: { type: 'boolean', description: 'reflect: skip when LESSONS.md is already newer than every input.' },
        max_examples: { type: 'integer', description: 'diagnose: max same-endpoint examples to print (default 5).' },
        directed: { type: 'boolean', description: 'diagnose: force directed post-build simulation (mutually exclusive with undirected).' },
        undirected: { type: 'boolean', description: 'diagnose: force undirected post-build simulation.' },
        extract_path: { type: 'string', description: 'diagnose: extractor source path inside the project for suppression scan.' },
        max_length: { type: 'integer', description: 'cycles: maximum cycle length to report (default 5).' },
        top: { type: 'integer', description: 'cycles: maximum number of cycles to show (default 20).' },
        json: { type: 'boolean', description: 'diagnose / cycles: emit machine-readable JSON.' },
        triage: { type: 'boolean', description: 'prs: include graph-impact triage.' },
        worktrees: { type: 'boolean', description: 'prs: include worktree mapping.' },
        conflicts: { type: 'boolean', description: 'prs: include conflict detection.' },
        wrong_base: { type: 'boolean', description: 'prs: show PRs against the wrong base.' },
        pr: { type: 'integer', description: 'prs: show details for one PR number.' },
        base: { type: 'string', description: 'prs: base branch filter.' },
        repo: { type: 'string', description: 'prs: GitHub repo as owner/repo (defaults to current repo).' },
        backend: { type: 'string', description: 'cluster / label: LLM backend for community naming (e.g. deepseek, openai, gemini, ollama).' },
        model: { type: 'string', description: 'label: model override for community naming.' },
        max_concurrency: { type: 'integer', description: 'cluster / label: parallel community-labeling LLM calls (default 4).' },
        batch_size: { type: 'integer', description: 'cluster / label: communities per labeling LLM call.' },
        no_viz: { type: 'boolean', description: 'cluster / label: skip graph.html generation (--no-viz).' },
        no_label: { type: 'boolean', description: 'cluster: keep "Community N" placeholders and skip LLM community naming.' },
        missing_only: { type: 'boolean', description: 'label: keep existing labels and only name missing/placeholder communities.' },
    },
    required: ['action'],
};
/**
 * Creates the CLI-backed Graphify tool definitions (full surface: build, export, lookup, advanced).
 * `registerCliTools` filters this list down to `graphify_build` in compact tool mode.
 */
export function createCliToolDefinitions(deps) {
    const { config, resolver } = deps;
    const logger = deps.logger;
    const baseTimeout = positiveTimeout(config?.timeoutMs, DEFAULT_CLI_TIMEOUT_MS);
    function resolveTarget(rawArgs, exec) {
        const rawPath = rawArgs.path;
        if (rawPath !== undefined && rawPath !== null && typeof rawPath !== 'string') {
            return { ok: false, output: errorOutput('Parameter "path" must be a string when provided.') };
        }
        const explicitRaw = typeof rawPath === 'string' ? rawPath.trim() : '';
        const workspaceRaw = exec?.agent?.session?.header?.cwd?.trim() || (typeof config?.cwd === 'string' ? config.cwd.trim() : '') || process.cwd();
        const workspace = path.resolve(workspaceRaw || process.cwd());
        let explicitPath;
        if (explicitRaw) {
            if (explicitRaw.includes('\0'))
                return { ok: false, output: errorOutput('Parameter "path" must not contain NUL bytes.') };
            explicitPath = path.isAbsolute(explicitRaw) ? path.resolve(explicitRaw) : path.resolve(workspace, explicitRaw);
            if (!config.allowExternalProjects && !isPathInside(workspace, explicitPath)) {
                return {
                    ok: false,
                    output: errorOutput(`Access to external project path "${explicitRaw}" is blocked: model-invoked Graphify tools are restricted to the active session workspace ("${workspace}"). Set \`allowExternalProjects: true\` in cordis.yml to allow access outside the workspace.`),
                };
            }
        }
        let project;
        try {
            project = resolver.resolve({ explicitPath, toolContext: exec });
        }
        catch (error) {
            return { ok: false, output: errorOutput(`Could not resolve the project: ${errorMessage(error)}`) };
        }
        const projectRoot = path.resolve(project.projectRoot);
        try {
            const stat = fs.statSync(projectRoot);
            if (!stat.isDirectory())
                return { ok: false, output: errorOutput(`Project path is not a directory: ${projectRoot}`) };
        }
        catch {
            return { ok: false, output: errorOutput(`Project path does not exist: ${projectRoot}`) };
        }
        return { ok: true, projectRoot };
    }
    async function runSafely(toolName, body) {
        try {
            return await body();
        }
        catch (error) {
            const message = errorMessage(error);
            safeLog(logger, 'warn', `[graphify] ${toolName} failed: ${message}`);
            return errorOutput(`Error executing ${toolName}: ${message}`);
        }
    }
    function flagError(toolName, message) {
        return errorOutput(`Invalid arguments for ${toolName}: ${message}`);
    }
    const buildTool = {
        name: 'graphify_build',
        description: 'Build or update this project\'s Graphify knowledge graph with the local Graphify CLI. mode "code" (default) or "update" runs the AST-only incremental `graphify update` (fast, no LLM/API key). mode "full" runs headless `graphify extract` (AST + semantic LLM; needs an LLM backend API key such as DEEPSEEK_API_KEY — without a key use the graphify skill via DSH subagents instead, or mode "code"). Returns the CLI output plus a short success/failure summary.',
        parameters: {
            type: 'object',
            properties: {
                mode: {
                    type: 'string',
                    enum: ['code', 'update', 'full'],
                    default: 'code',
                    description: 'code/update: AST-only incremental `graphify update` (no API key needed). full: `graphify extract` headless full pipeline (semantic LLM extraction; needs an API key).',
                },
                path: { type: 'string', description: PROJECT_PATH_DESCRIPTION },
                flags: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Optional safe Graphify flags as strings. code/update allow only --force and --no-cluster. full additionally allows --code-only, --no-gitignore, --no-dedup, --mode=deep, --backend=<name>, --model=<name>, --max-workers=N, --token-budget=N, --max-concurrency=N, --api-timeout=S. Any other flag is rejected before running.',
                },
            },
            required: [],
        },
        output: { schema: CLI_TOOL_OUTPUT_SCHEMA, render: renderCliOutput },
        timeoutMs: Math.max(baseTimeout, FULL_TIMEOUT_MS),
        execute: async (rawArgs, exec) => runSafely('graphify_build', async () => {
            const args = asRecord(rawArgs);
            const target = resolveTarget(args, exec);
            if (!target.ok)
                return target.output;
            const modeRaw = args.mode === undefined || args.mode === null ? 'code' : args.mode;
            if (modeRaw !== 'code' && modeRaw !== 'update' && modeRaw !== 'full') {
                return errorOutput(`Invalid mode "${String(modeRaw)}" for graphify_build. Use "code", "update", or "full".`);
            }
            const flags = readFlagsArg(args.flags);
            if (!flags.ok)
                return flagError('graphify_build', flags.error);
            const result = await runGraphifyBuild(config, {
                mode: modeRaw,
                projectRoot: target.projectRoot,
                flags: flags.flags,
                signal: exec?.signal,
            });
            const label = modeRaw === 'full' ? 'full extraction (graphify extract)' : 'AST-only update (graphify update)';
            if (result.ok) {
                return okOutput(`Graphify ${label} succeeded for ${target.projectRoot}.\n\n${result.text}`);
            }
            const status = result.exitCode !== null ? ` (exit code ${result.exitCode})` : '';
            return errorOutput(`Graphify ${label} failed for ${target.projectRoot}${status}.\n\n${result.text}`);
        }),
    };
    const exportTool = {
        name: 'graphify_export',
        description: 'Export the project\'s Graphify graph to a local artifact (inside the project) with the Graphify CLI. Formats: html (interactive graph.html; optional flags --no-viz, --no-hulls, --node-limit=N), callflow-html (flags --output=<html>, --lang=auto|en|zh-CN, --report=<md>, --sections=<json>, --max-sections=N, --diagram-scale=N, --max-diagram-nodes=N, --max-diagram-edges=N), obsidian (--dir=<vault dir>), wiki, svg, graphml, neo4j / falkordb (emit graphify-out/cypher.txt only; remote --push is blocked). All formats accept --graph=<path> and --labels=<path>; every path flag must resolve inside the project. Note: svg export uses a networkx spring layout, so it needs scipy in addition to matplotlib and is skipped with a hint when the graph has more than 5,000 nodes; use html/wiki/graphml/obsidian for large graphs.',
        parameters: {
            type: 'object',
            properties: {
                format: {
                    type: 'string',
                    enum: [...EXPORT_FORMATS],
                    description: 'Export format: html, svg, graphml, obsidian, wiki, callflow-html, neo4j (Cypher file), or falkordb (Cypher file).',
                },
                path: { type: 'string', description: PROJECT_PATH_DESCRIPTION },
                flags: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Optional safe format-specific flags as strings ("--no-viz" or "--output=graphify-out/flow.html"). Path-valued flags (--graph, --labels, --report, --sections, --output, --dir) must resolve inside the project. Unknown flags, duplicate flags, and --push/--user/--password are rejected.',
                },
            },
            required: ['format'],
        },
        output: { schema: CLI_TOOL_OUTPUT_SCHEMA, render: renderCliOutput },
        timeoutMs: Math.max(baseTimeout, EXPORT_TIMEOUT_MS),
        execute: async (rawArgs, exec) => runSafely('graphify_export', async () => {
            const args = asRecord(rawArgs);
            const target = resolveTarget(args, exec);
            if (!target.ok)
                return target.output;
            const formatRaw = args.format;
            if (typeof formatRaw !== 'string' || !EXPORT_FORMATS.includes(formatRaw.trim().toLowerCase())) {
                return errorOutput(`Invalid format "${String(formatRaw ?? '')}" for graphify_export. Allowed: ${EXPORT_FORMATS.join(', ')}.`);
            }
            const format = formatRaw.trim().toLowerCase();
            const flags = readFlagsArg(args.flags);
            if (!flags.ok)
                return flagError('graphify_export', flags.error);
            const result = await runGraphifyExport(config, {
                format,
                projectRoot: target.projectRoot,
                flags: flags.flags,
                signal: exec?.signal,
            });
            if (result.ok) {
                return okOutput(`Graphify export (${format}) succeeded for ${target.projectRoot}.\n\n${result.text}`);
            }
            const status = result.exitCode !== null ? ` (exit code ${result.exitCode})` : '';
            return errorOutput(`Graphify export (${format}) failed for ${target.projectRoot}${status}.\n\n${result.text}`);
        }),
    };
    const lookupTool = {
        name: 'graphify_lookup',
        description: 'Token-cheap structural lookup in the project\'s graph.json (reads the graph only, no LLM). Actions: def (where a symbol is defined: file:line + source), callers (call sites into a symbol; depth 2-10 follows callers-of-callers), callees (call sites out of a symbol), chain (shortest call path from name to target), importers (files importing a file/module), tests (test files exercising a symbol), outline (symbols in a file with line numbers). A symbol name accepts "Class.method" or "FILE:NAME" to disambiguate. Requires an existing graph (run graphify_build first if missing).',
        parameters: {
            type: 'object',
            properties: {
                action: {
                    type: 'string',
                    enum: [...LOOKUP_ACTIONS],
                    description: 'Lookup action: def, callers, callees, chain, importers, tests, or outline.',
                },
                name: {
                    type: 'string',
                    description: 'Symbol name, file path (outline / importers), or source node (chain). Must not start with "-".',
                },
                target: {
                    type: 'string',
                    description: 'chain only: destination symbol name. Required for chain; rejected for other actions.',
                },
                depth: {
                    type: 'integer',
                    description: 'callers only: how many caller hops to follow (1-10, default 1). Rejected for other actions.',
                },
                path: { type: 'string', description: PROJECT_PATH_DESCRIPTION },
            },
            required: ['action', 'name'],
        },
        output: { schema: CLI_TOOL_OUTPUT_SCHEMA, render: renderCliOutput },
        timeoutMs: baseTimeout,
        execute: async (rawArgs, exec) => runSafely('graphify_lookup', async () => {
            const args = asRecord(rawArgs);
            const target = resolveTarget(args, exec);
            if (!target.ok)
                return target.output;
            const actionRaw = args.action;
            if (typeof actionRaw !== 'string' || !LOOKUP_ACTIONS.includes(actionRaw.trim().toLowerCase())) {
                return errorOutput(`Invalid action "${String(actionRaw ?? '')}" for graphify_lookup. Allowed: ${LOOKUP_ACTIONS.join(', ')}.`);
            }
            const action = actionRaw.trim().toLowerCase();
            const plan = planLookup(action, args.name, args.target, args.depth);
            if (!plan.ok)
                return flagError('graphify_lookup', plan.error);
            const result = await runGraphifyCli(config, {
                operation: `lookup ${action}`,
                args: plan.args,
                cwd: target.projectRoot,
                timeoutMs: baseTimeout,
                ...(exec?.signal ? { signal: exec.signal } : {}),
            });
            if (result.ok)
                return okOutput(result.text);
            const status = result.exitCode !== null ? ` (exit code ${result.exitCode})` : '';
            return errorOutput(`Graphify lookup (${action}) failed for ${target.projectRoot}${status}.\n\n${result.text}`);
        }),
    };
    const advancedTool = {
        name: 'graphify_advanced',
        description: 'Run one allowlisted advanced Graphify CLI action in the project (structured parameters only — no arbitrary flags or shell). Actions: cluster (re-cluster; LLM names communities unless no_label), label (re-name communities), tree (collapsible-tree HTML), reflect (aggregate saved Q&A outcomes into LESSONS.md), save-result (store a Q&A lesson; requires question + answer), merge-graphs (graphs[]; optional out/previous), global-add / global-list / global-remove / global-path (cross-repo global graph in ~/.graphify), hook-status / hook-install / hook-uninstall (git hooks in the project), add-url (fetch a URL into ./raw), clone-repo (clone a GitHub repo; default cache ~/.graphify/repos, explicit out must stay in the project), prs (GitHub PR dashboard via gh), benchmark, check-update, diagnose (multigraph), provider-list / provider-show / provider-add / provider-remove (custom LLM providers in ~/.graphify), section (print a Markdown section), cycles (import cycles). Parameters not allowed for the chosen action are rejected; path fields (out/graph/graphs/dir/root/previous/memory_dir/extract_path) must resolve inside the project.',
        parameters: ADVANCED_PARAMETERS,
        output: { schema: CLI_TOOL_OUTPUT_SCHEMA, render: renderCliOutput },
        timeoutMs: Math.max(baseTimeout, ADVANCED_TIMEOUT_MS),
        execute: async (rawArgs, exec) => runSafely('graphify_advanced', async () => {
            const args = asRecord(rawArgs);
            const target = resolveTarget(args, exec);
            if (!target.ok)
                return target.output;
            const plan = planAdvancedToolCall(target.projectRoot, args);
            if (!plan.ok)
                return flagError('graphify_advanced', plan.error);
            const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : 'advanced';
            const result = await runGraphifyCli(config, {
                operation: `advanced:${action}`,
                args: plan.args,
                cwd: target.projectRoot,
                timeoutMs: Math.max(baseTimeout, ADVANCED_TIMEOUT_MS),
                ...(exec?.signal ? { signal: exec.signal } : {}),
            });
            if (result.ok)
                return okOutput(result.text);
            const status = result.exitCode !== null ? ` (exit code ${result.exitCode})` : '';
            return errorOutput(`Graphify ${action} failed for ${target.projectRoot}${status}.\n\n${result.text}`);
        }),
    };
    return [buildTool, exportTool, lookupTool, advancedTool];
}
/**
 * Registers the CLI-backed tools on `ctx.tools`. Compact tool mode registers only
 * `graphify_build`; full mode registers all four. Returns a disposer that unregisters them.
 * Fails softly (no throw) when `ctx.tools` is unavailable.
 */
export function registerCliTools(ctx, deps) {
    let tools;
    try {
        tools = ctx?.tools;
    }
    catch {
        tools = undefined;
    }
    if (!tools || typeof tools.register !== 'function') {
        safeLog(deps?.logger, 'debug', '[graphify] ctx.tools is unavailable; CLI-backed tools were not registered.');
        return () => { };
    }
    let definitions;
    try {
        definitions = createCliToolDefinitions(deps);
    }
    catch (error) {
        safeLog(deps?.logger, 'warn', `[graphify] Failed to build CLI tool definitions: ${errorMessage(error)}`);
        return () => { };
    }
    const compact = deps?.config?.toolMode === 'compact';
    const selected = compact ? definitions.filter((definition) => definition.name === 'graphify_build') : definitions;
    const disposers = [];
    for (const definition of selected) {
        try {
            const dispose = tools.register(definition);
            if (typeof dispose === 'function')
                disposers.push(dispose);
        }
        catch (error) {
            safeLog(deps?.logger, 'warn', `[graphify] Failed to register ${definition.name}: ${errorMessage(error)}`);
        }
    }
    return () => {
        for (const dispose of disposers.splice(0).reverse()) {
            try {
                dispose();
            }
            catch {
                // Ignore unregister errors during disposal.
            }
        }
    };
}
