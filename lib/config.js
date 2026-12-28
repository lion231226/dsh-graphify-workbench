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
        mode: Schema.union(['off', 'watch']).default('off').description('Auto-index mode: off or watch'),
        debounceMs: Schema.number().default(20000).description('Debounce window after edits in milliseconds'),
        minIntervalMs: Schema.number().default(180000).description('Minimum interval between auto-index updates in milliseconds'),
    }).default({ mode: 'off', debounceMs: 20000, minIntervalMs: 180000 }).description('Optional edit-triggered auto-index options'),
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
        if (config.autoIndex.mode !== 'off' && config.autoIndex.mode !== 'watch') {
            throw new Error(`Invalid dsh-graphify configuration: autoIndex.mode must be 'off' or 'watch', got '${config.autoIndex.mode}'.`);
        }
        if (typeof config.autoIndex.debounceMs !== 'number' || !Number.isFinite(config.autoIndex.debounceMs) || config.autoIndex.debounceMs < 0) {
            throw new Error(`Invalid dsh-graphify configuration: autoIndex.debounceMs must be a non-negative number, got ${config.autoIndex.debounceMs}.`);
        }
        if (typeof config.autoIndex.minIntervalMs !== 'number' || !Number.isFinite(config.autoIndex.minIntervalMs) || config.autoIndex.minIntervalMs < 0) {
            throw new Error(`Invalid dsh-graphify configuration: autoIndex.minIntervalMs must be a non-negative number, got ${config.autoIndex.minIntervalMs}.`);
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
