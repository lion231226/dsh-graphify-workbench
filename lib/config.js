import Schema from '@deepseek-ai/schemastery';
export const Config = Schema.object({
    command: Schema.string().default('auto').description('MCP server executable, or auto to discover Graphify'),
    args: Schema.array(Schema.string()).default([]).description('Arguments for a configured MCP server executable'),
    graphifyVersion: Schema.string().description('Pinned graphifyy version for uv fallback/provisioning, for example 0.9.133'),
    cliCommand: Schema.string().description('Graphify CLI executable for the direct command'),
    cliArgs: Schema.array(Schema.string()).default([]).description('Arguments preceding the direct Graphify operation'),
    graphPath: Schema.string().description('Explicit absolute or relative path to graph.json'),
    autoDetect: Schema.boolean().default(true).description('Automatically detect graphify-out/graph.json in workspace'),
    enablePromptSection: Schema.boolean().default(true).description('Register system prompt guidance for Graphify tools'),
    timeoutMs: Schema.number().default(60000).description('Per-tool-call timeout in milliseconds'),
    toolPrefix: Schema.string().default('graphify_').description('Optional prefix for registered tool names (default graphify_)'),
    toolMode: Schema.union(['compact', 'full']).default('full').description('Tool surface mode: compact for local models, full for complete suite'),
    freshness: Schema.object({
        mode: Schema.union(['off', 'warn', 'auto']).default('warn').description('Graph freshness mode (off, warn, auto)'),
        updateTimeoutMs: Schema.number().default(120000).description('Max wait time for incremental graph update'),
    }).default({ mode: 'warn', updateTimeoutMs: 120000 }).description('Graph freshness monitoring and auto-update options'),
    reconnect: Schema.object({
        enabled: Schema.boolean().default(true).description('Enable automatic reconnection on unexpected exit'),
        initialDelayMs: Schema.number().default(500).description('Initial reconnect backoff delay in milliseconds'),
        maxDelayMs: Schema.number().default(30000).description('Maximum reconnect delay in milliseconds'),
        maxAttempts: Schema.number().default(10).description('Maximum consecutive reconnect attempts'),
    }).default({ enabled: true, initialDelayMs: 500, maxDelayMs: 30000, maxAttempts: 10 }).description('Connection resilience options'),
    cwd: Schema.string().description('Explicit working directory for Graphify subprocess'),
    allowExternalProjects: Schema.boolean().default(false).description('Allow model-invoked Graphify tools to operate on projects outside the active DSH session workspace'),
    guard: Schema.object({
        mode: Schema.union(['off', 'soft', 'strict']).default('soft').description('Pre-tool guard mode: off, soft (bounded reminders), or strict (first-read deny)'),
        nudgeCap: Schema.number().default(3).description('Maximum soft reminders per session'),
    }).default({ mode: 'soft', nudgeCap: 3 }).description('Pre-tool source-read guard options'),
    autoIndex: Schema.object({
        mode: Schema.union(['off', 'watch', 'auto']).default('auto').description('Auto-index mode: off, watch (existing graphs only), or auto (auto-build new workspaces and auto-update edits)'),
        debounceMs: Schema.number().default(5000).description('Debounce window after edits in milliseconds'),
        minIntervalMs: Schema.number().default(15000).description('Minimum interval between auto-index updates in milliseconds'),
        autoBuild: Schema.boolean().default(true).description('Auto mode: build a graph when a workspace has none'),
        autoBuildDelayMs: Schema.number().default(1500).description('Auto mode: delay before a bootstrap build starts'),
        maxConcurrentRuns: Schema.number().default(1).description('Auto mode: maximum concurrent auto build/update runs across workspaces'),
        maxAutoBuildFiles: Schema.number().default(30000).description('Auto mode: skip eager bootstrap when a workspace contains more files than this'),
        discoverIntervalMs: Schema.number().default(5000).description('Auto mode: workspace registry rescan interval in milliseconds (0 disables polling)'),
    }).default({ mode: 'auto', debounceMs: 5000, minIntervalMs: 15000, autoBuild: true, autoBuildDelayMs: 1500, maxConcurrentRuns: 1, maxAutoBuildFiles: 30000, discoverIntervalMs: 5000 }).description('Per-workspace automatic indexing options'),
    web: Schema.object({
        enabled: Schema.boolean().default(true).description('Register the workbench HTTP routes and page'),
    }).default({ enabled: true }).description('Web workbench options'),
    autoProvision: Schema.boolean().default(false).description('Install graphifyy[mcp] once in the background when the runtime is missing and uv is available'),
    scope: Schema.object({
        enabled: Schema.boolean().default(true).description('Automatically analyze workspace scan scope and skip directories that do not need indexing'),
        ai: Schema.boolean().default(true).description('Use an LLM to review ambiguous workspace directories (metadata only, no file contents)'),
        aiModel: Schema.string().default('deepseek-chat').description('Model used by the AI scope planner'),
        aiBaseUrl: Schema.string().description('Optional OpenAI-compatible base URL for the AI scope planner'),
        aiApiKeyEnv: Schema.string().default('DEEPSEEK_API_KEY').description('Environment variable holding the AI scope planner API key'),
        aiTimeoutMs: Schema.number().default(20000).description('Timeout in milliseconds for the AI scope planner call'),
    }).default({ enabled: true, ai: true, aiModel: 'deepseek-chat', aiApiKeyEnv: 'DEEPSEEK_API_KEY', aiTimeoutMs: 20000 }).description('Automatic workspace scan scope options'),
});
/**
 * Validates a resolved configuration object, throwing actionable errors if
 * any parameters are invalid or out of bounds.
 */
export function validateConfig(config) {
    if (config.allowExternalProjects !== undefined && typeof config.allowExternalProjects !== 'boolean') {
        throw new Error(`Invalid dsh-graphify configuration: allowExternalProjects must be a boolean, got ${config.allowExternalProjects}.`);
    }
    if (typeof config.timeoutMs !== 'number' || config.timeoutMs <= 0 || !Number.isFinite(config.timeoutMs)) {
        throw new Error(`Invalid dsh-graphify configuration: timeoutMs must be a positive number, got ${config.timeoutMs}.`);
    }
    if (config.toolMode !== 'compact' && config.toolMode !== 'full') {
        throw new Error(`Invalid dsh-graphify configuration: toolMode must be 'compact' or 'full', got '${config.toolMode}'.`);
    }
    if (typeof config.toolPrefix !== 'string') {
        throw new Error(`Invalid dsh-graphify configuration: toolPrefix must be a string, got ${typeof config.toolPrefix}.`);
    }
    if (typeof config.autoProvision !== 'undefined' && typeof config.autoProvision !== 'boolean') {
        throw new Error(`Invalid dsh-graphify configuration: autoProvision must be a boolean, got ${config.autoProvision}.`);
    }
    if (config.guard) {
        if (config.guard.mode !== 'off' && config.guard.mode !== 'soft' && config.guard.mode !== 'strict') {
            throw new Error(`Invalid dsh-graphify configuration: guard.mode must be 'off', 'soft', or 'strict', got '${config.guard.mode}'.`);
        }
        if (typeof config.guard.nudgeCap !== 'number' || !Number.isInteger(config.guard.nudgeCap) || config.guard.nudgeCap < 0) {
            throw new Error(`Invalid dsh-graphify configuration: guard.nudgeCap must be a non-negative integer, got ${config.guard.nudgeCap}.`);
        }
    }
    if (config.autoIndex) {
        if (config.autoIndex.mode !== 'off' && config.autoIndex.mode !== 'watch' && config.autoIndex.mode !== 'auto') {
            throw new Error(`Invalid dsh-graphify configuration: autoIndex.mode must be 'off', 'watch', or 'auto', got '${config.autoIndex.mode}'.`);
        }
        if (typeof config.autoIndex.debounceMs !== 'number' || !Number.isFinite(config.autoIndex.debounceMs) || config.autoIndex.debounceMs < 0) {
            throw new Error(`Invalid dsh-graphify configuration: autoIndex.debounceMs must be a non-negative number, got ${config.autoIndex.debounceMs}.`);
        }
        if (typeof config.autoIndex.minIntervalMs !== 'number' || !Number.isFinite(config.autoIndex.minIntervalMs) || config.autoIndex.minIntervalMs < 0) {
            throw new Error(`Invalid dsh-graphify configuration: autoIndex.minIntervalMs must be a non-negative number, got ${config.autoIndex.minIntervalMs}.`);
        }
        if (typeof config.autoIndex.autoBuild !== 'boolean') {
            throw new Error(`Invalid dsh-graphify configuration: autoIndex.autoBuild must be a boolean, got ${typeof config.autoIndex.autoBuild}.`);
        }
        if (typeof config.autoIndex.autoBuildDelayMs !== 'number' || !Number.isFinite(config.autoIndex.autoBuildDelayMs) || config.autoIndex.autoBuildDelayMs < 0) {
            throw new Error(`Invalid dsh-graphify configuration: autoIndex.autoBuildDelayMs must be a non-negative number, got ${config.autoIndex.autoBuildDelayMs}.`);
        }
        if (typeof config.autoIndex.maxConcurrentRuns !== 'number' || !Number.isInteger(config.autoIndex.maxConcurrentRuns) || config.autoIndex.maxConcurrentRuns < 1) {
            throw new Error(`Invalid dsh-graphify configuration: autoIndex.maxConcurrentRuns must be a positive integer, got ${config.autoIndex.maxConcurrentRuns}.`);
        }
        if (typeof config.autoIndex.maxAutoBuildFiles !== 'number' || !Number.isFinite(config.autoIndex.maxAutoBuildFiles) || config.autoIndex.maxAutoBuildFiles < 0) {
            throw new Error(`Invalid dsh-graphify configuration: autoIndex.maxAutoBuildFiles must be a non-negative number, got ${config.autoIndex.maxAutoBuildFiles}.`);
        }
        if (typeof config.autoIndex.discoverIntervalMs !== 'number' || !Number.isFinite(config.autoIndex.discoverIntervalMs) || config.autoIndex.discoverIntervalMs < 0) {
            throw new Error(`Invalid dsh-graphify configuration: autoIndex.discoverIntervalMs must be a non-negative number, got ${config.autoIndex.discoverIntervalMs}.`);
        }
    }
    if (config.web && typeof config.web.enabled !== 'boolean') {
        throw new Error(`Invalid dsh-graphify configuration: web.enabled must be a boolean, got ${config.web.enabled}.`);
    }
    if (config.freshness) {
        if (config.freshness.mode !== 'off' && config.freshness.mode !== 'warn' && config.freshness.mode !== 'auto') {
            throw new Error(`Invalid dsh-graphify configuration: freshness.mode must be 'off', 'warn', or 'auto', got '${config.freshness.mode}'.`);
        }
        if (typeof config.freshness.updateTimeoutMs !== 'number' || config.freshness.updateTimeoutMs <= 0 || !Number.isFinite(config.freshness.updateTimeoutMs)) {
            throw new Error(`Invalid dsh-graphify configuration: freshness.updateTimeoutMs must be a positive number, got ${config.freshness.updateTimeoutMs}.`);
        }
    }
    if (config.scope) {
        if (typeof config.scope.enabled !== 'boolean') {
            throw new Error(`Invalid dsh-graphify configuration: scope.enabled must be a boolean, got ${typeof config.scope.enabled}.`);
        }
        if (typeof config.scope.ai !== 'boolean') {
            throw new Error(`Invalid dsh-graphify configuration: scope.ai must be a boolean, got ${typeof config.scope.ai}.`);
        }
        if (typeof config.scope.aiModel !== 'string' || config.scope.aiModel.trim() === '') {
            throw new Error('Invalid dsh-graphify configuration: scope.aiModel must be a non-empty string.');
        }
        if (config.scope.aiBaseUrl !== undefined && (typeof config.scope.aiBaseUrl !== 'string' || config.scope.aiBaseUrl.trim() === '')) {
            throw new Error('Invalid dsh-graphify configuration: scope.aiBaseUrl must be a non-empty string when provided.');
        }
        if (typeof config.scope.aiApiKeyEnv !== 'string' || config.scope.aiApiKeyEnv.trim() === '') {
            throw new Error('Invalid dsh-graphify configuration: scope.aiApiKeyEnv must be a non-empty string.');
        }
        if (typeof config.scope.aiTimeoutMs !== 'number' || !Number.isFinite(config.scope.aiTimeoutMs) || config.scope.aiTimeoutMs <= 0) {
            throw new Error('Invalid dsh-graphify configuration: scope.aiTimeoutMs must be a positive number.');
        }
    }
    if (config.reconnect) {
        if (typeof config.reconnect.initialDelayMs !== 'number' || config.reconnect.initialDelayMs < 0 || !Number.isFinite(config.reconnect.initialDelayMs)) {
            throw new Error(`Invalid dsh-graphify configuration: reconnect.initialDelayMs must be non-negative, got ${config.reconnect.initialDelayMs}.`);
        }
        if (typeof config.reconnect.maxDelayMs !== 'number' || config.reconnect.maxDelayMs < 0 || !Number.isFinite(config.reconnect.maxDelayMs)) {
            throw new Error(`Invalid dsh-graphify configuration: reconnect.maxDelayMs must be non-negative, got ${config.reconnect.maxDelayMs}.`);
        }
        if (config.reconnect.maxDelayMs < config.reconnect.initialDelayMs) {
            throw new Error(`Invalid dsh-graphify configuration: reconnect.maxDelayMs (${config.reconnect.maxDelayMs}) must be >= reconnect.initialDelayMs (${config.reconnect.initialDelayMs}).`);
        }
        if (typeof config.reconnect.maxAttempts !== 'number' || !Number.isInteger(config.reconnect.maxAttempts) || config.reconnect.maxAttempts < 0) {
            throw new Error(`Invalid dsh-graphify configuration: reconnect.maxAttempts must be a non-negative integer, got ${config.reconnect.maxAttempts}.`);
        }
    }
}
