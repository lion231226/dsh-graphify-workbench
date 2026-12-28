import Schema from '@deepseek-ai/schemastery';
/**
 * Configuration for the DeepSeek Harness Graphify Plugin.
 */
export interface Config {
    /**
     * MCP server executable. Set this with `args` to bypass automatic Graphify
     * runtime discovery.
     */
    command: string;
    /**
     * Arguments passed to a configured MCP server executable.
     */
    args: string[];
    /**
     * Optional Graphify package version used when automatic discovery falls back
     * to uv. Pin a release for reproducible deployments; omit for uv's latest
     * compatible release.
     */
    graphifyVersion?: string;
    /** Optional Graphify CLI executable for the `/graphify` command. */
    cliCommand?: string;
    /** Arguments preceding Graphify's build or update operation. */
    cliArgs: string[];
    /**
     * Optional explicit path to graph.json.
     * If omitted, the plugin automatically detects graphify-out/graph.json in the workspace.
     */
    graphPath?: string;
    /**
     * Automatically detect Graphify graphs in the workspace/cwd and parent directories.
     * Defaults to true.
     */
    autoDetect: boolean;
    /**
     * Register a system prompt guidance section instructing the model on Graphify usage.
     * Defaults to true.
     */
    enablePromptSection: boolean;
    /**
     * Per-tool-call execution timeout in milliseconds.
     * Defaults to 60000 ms (1 minute).
     */
    timeoutMs: number;
    /**
     * Optional prefix for registered tool names (e.g. 'graphify_' or '').
     * Defaults to 'graphify_' so model-facing names read graphify_query_graph,
     * graphify_get_node, graphify_shortest_path, graphify_affected, ...; plugin-owned
     * names (graphify_status, graphify_build, ...) are never double-prefixed.
     * Set to '' to keep the raw upstream names like query_graph, get_node.
     */
    toolPrefix: string;
    /**
     * Tool surface mode.
     * - 'full': Registers the complete Graphify tool surface (22 tools: 13 MCP-backed + 5 plugin-owned + 4 CLI-backed).
     * - 'compact': Registers a focused surface for smaller local models (12 tools: 6 MCP-backed + 5 plugin-owned + graphify_build).
     * Defaults to 'full'.
     */
    toolMode: 'compact' | 'full';
    /**
     * Freshness monitoring and auto-update configuration.
     */
    freshness: {
        /**
         * Freshness evaluation mode:
         * - 'off': Never check or warn about freshness.
         * - 'warn': Warn when the graph is likely stale without rebuilding.
         * - 'auto': Automatically trigger incremental graph updates before queries when stale.
         * Defaults to 'warn'.
         */
        mode: 'off' | 'warn' | 'auto';
        /** Maximum duration in milliseconds to await an incremental graph update. */
        updateTimeoutMs: number;
    };
    /**
     * Connection resilience and reconnection policy for Graphify MCP subprocess.
     */
    reconnect: {
        /** Enable automatic reconnection after lost connection (default true). */
        enabled: boolean;
        /** Initial reconnect delay in milliseconds (default 500). */
        initialDelayMs: number;
        /** Maximum delay between reconnect attempts in milliseconds (default 30000). */
        maxDelayMs: number;
        /** Maximum consecutive reconnect attempts before giving up (default 10). */
        maxAttempts: number;
    };
    /**
     * Working directory for the Graphify subprocess.
     * Defaults to the active project root or process.cwd().
     */
    cwd?: string;
    /**
     * Allow model-invoked Graphify tools to operate on projects outside the active DSH session workspace.
     * Defaults to false for security in marketplace deployments.
     */
    allowExternalProjects: boolean;
    /**
     * Pre-tool guard for raw source reads/searches when the project graph exists and is fresh.
     * - 'off': disabled.
     * - 'soft' (default): never blocks; queues a bounded reminder before raw source reads/searches.
     * - 'strict': denies the first raw source read/search per session, then allows.
     */
    guard: {
        mode: 'off' | 'soft' | 'strict';
        /** Maximum soft reminders queued per session (default 3). */
        nudgeCap: number;
    };
    /**
     * Per-workspace automatic indexing.
     * - 'auto' (default): watch every registered workspace; auto-build a graph
     *   for a newly created workspace or a workspace opened by a session, and
     *   incrementally refresh existing graphs after edits.
     * - 'watch': legacy watch-only mode for workspaces that already have a graph.
     * - 'off': disabled.
     */
    autoIndex: {
        mode: 'off' | 'watch' | 'auto';
        /** Quiet period after the last observed edit before scheduling an update (default 5000). */
        debounceMs: number;
        /** Minimum interval between two auto-index updates of the same project (default 15000). */
        minIntervalMs: number;
        /** Auto mode only: build a graph when a workspace has none (default true). */
        autoBuild: boolean;
        /** Auto mode only: delay before a bootstrap build starts (default 1500). */
        autoBuildDelayMs: number;
        /** Auto mode only: maximum concurrent auto build/update runs across workspaces (default 1). */
        maxConcurrentRuns: number;
        /** Auto mode only: skip eager bootstrap when the workspace has more files than this (default 30000). */
        maxAutoBuildFiles: number;
        /** Auto mode only: how often the workspace registry is re-scanned (default 5000; 0 disables). */
        discoverIntervalMs: number;
    };
    /** Workbench HTTP routes and page. Defaults to enabled. */
    web: {
        enabled: boolean;
    };
    /**
     * When true and the Graphify runtime is missing while `uv` is available,
     * run `uv tool install "graphifyy[mcp]==<graphifyVersion>"` once in the
     * background at plugin mount. Defaults to false.
     */
    autoProvision: boolean;
    /**
     * Automatic workspace scan scoping for builds.
     *
     * Before a page/tool build, a cheap metadata-only inventory covers the whole
     * workspace. Engineering rules skip obvious bulk assets, backups, duplicate
     * worktrees, caches and hidden config directories; the skipped patterns are
     * maintained in a managed block of `<root>/.graphifyignore`. When `ai` is
     * enabled and an LLM key is available, a small model call reviews the
     * remaining ambiguous directories (names/sizes/sample filenames only — never
     * file contents) and decides which belong in this workspace's graph.
     */
    scope: {
        /** Enable automatic scope analysis + managed `.graphifyignore` block. Default true. */
        enabled: boolean;
        /** Let an LLM review ambiguous directories when a key is available. Default true. */
        ai: boolean;
        /** Chat model used by the scope planner (default `deepseek-chat`). */
        aiModel: string;
        /** Optional OpenAI-compatible base URL; defaults to DEEPSEEK_BASE_URL or DeepSeek's endpoint. */
        aiBaseUrl?: string;
        /** Environment variable holding the planner API key (default `DEEPSEEK_API_KEY`). */
        aiApiKeyEnv: string;
        /** Timeout in milliseconds for the planner call (default 20000). */
        aiTimeoutMs: number;
    };
}
export declare const Config: Schema<Config>;
/**
 * Validates a resolved configuration object, throwing actionable errors if
 * any parameters are invalid or out of bounds.
 */
export declare function validateConfig(config: Config): void;
