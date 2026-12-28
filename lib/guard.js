/**
 * Always-on Graphify guard (`tools/pre-execute`): a bounded soft reminder in `soft` mode and a
 * one-shot first-read denial in `strict` mode. Everything here is fail-open.
 *
 * Verified against DSH 0.4.0-rc.1 (2026-12-28):
 * - `tools/pre-execute` is a waterfall `(exec: ToolExecution, next: () => Promise<PreToolDecision>) =>
 *   Promise<PreToolDecision>`; its terminal fallback is `{ kind: 'allow' }`
 *   (`@deepseek-ai/dsh-tools/lib/types/events.d.ts:17`, `lib/types/pipeline.js:242`). `exec.agent` is the
 *   calling Agent and `exec.arguments` holds the parsed arguments (`contracts.d.ts:249-251,302-321`).
 * - `Agent.inject(message: UserMessage): void` is the documented channel for model-facing context: it queues
 *   the message for the next pre-step without waking the driver
 *   (`@deepseek-ai/dsh-agent/src/runtime-types.ts:306-315`), implemented as
 *   `send(message, 'next-step', false)` (`@deepseek-ai/dsh-agent-loop/src/agent.ts:185-187`). It therefore
 *   never interrupts a parallel tool batch; the context rides the step boundary after the batch.
 * - A notice-shaped user message is `createUserMessage({ content, source: { kind, form: 'notice', summary } })`
 *   (`@deepseek-ai/dsh-llm/src/message.ts:111-140,271-278`); the built-in repeat-tool-reminder uses the same
 *   shape (`@deepseek-ai/dsh-repeat-tool-reminder/src/index.ts:205-224`).
 * - Built-in tool names and argument shapes: `read { file_path }`, `grep { pattern, path? }`,
 *   `glob { pattern, path? }` (session workspace default), `bash { command, workdir? }` and
 *   `pwsh { command, workdir? }` (`dsh-tool-fs/src/read.ts:96-110`,
 *   `dsh-tool-fs-search/src/grep.ts:281-293`, `glob.ts:324-341`, `dsh-tool-bash/src/index.ts:478-494`,
 *   `dsh-tool-pwsh/src/index.ts:415-...`).
 *
 * `@deepseek-ai/dsh-llm` is not a dependency of this plugin, so the guard builds the equivalent plain
 * `UserMessage` object itself (`id` from `randomUUID`, `role: 'user'`, text block, notice source). The
 * `graphify-guard` source kind is intentionally unregistered outside this module: message sources are
 * merge-extensible and unknown kinds are passed through (`dsh-llm/src/message.ts:128-140`).
 *
 * Policy summary:
 * - Target tools: `read`, `grep`, `glob`, `bash`, `pwsh` (extensible through `GuardToolset`).
 * - Trigger only when: the call carries `agent.session.header.cwd`, the resolver finds a project with a graph,
 *   the scoped target stays inside the project root and outside `graphify-out`, shell commands are a single
 *   conservative read/search invocation, and `checkGraphFreshness(project).state === 'fresh'`.
 * - `soft`: allow always; inject at most `guard.nudgeCap` reminders per session.
 * - `strict`: allow always; deny the first eligible intercepted call per session once, then allow.
 * - Other listeners are preserved: `next()` is awaited first and any non-`allow` decision is returned as-is.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { checkGraphFreshness } from "./freshness.js";
export const DEFAULT_GUARD_SETTINGS = Object.freeze({ mode: 'soft', nudgeCap: 3 });
export const DEFAULT_GUARD_TOOLSET = Object.freeze({
    fileTools: new Set(['read', 'grep', 'glob']),
    shellTools: new Set(['bash', 'pwsh']),
});
export const GUARD_SOURCE_KIND = 'graphify-guard';
export const GUARD_NUDGE_SUMMARY = 'Graphify graph is fresh: query it before reading source';
const PLUGIN_OWNED_TOOL_BASES = new Set([
    'graphify_status',
    'graphify_resource',
    'graphify_project_resource',
    'graphify_capabilities',
    'graphify_call',
]);
/** Mirror of `getPrefixedToolName` in `src/tools.ts`, kept local so the guard stays dependency-light. */
function prefixToolName(baseName, prefix) {
    if (!prefix)
        return baseName;
    if (prefix === 'graphify_' && PLUGIN_OWNED_TOOL_BASES.has(baseName))
        return baseName;
    return `${prefix}${baseName}`;
}
/**
 * Resolves the model-facing Graphify tool names used in nudges/denials for the configured prefix.
 * `config.toolPrefix` defaults to `graphify_` in 0.4.0-rc.1; an omitted property falls back to that.
 */
export function resolveGuardToolNames(config) {
    let rawPrefix;
    try {
        rawPrefix = config?.toolPrefix;
    }
    catch {
        rawPrefix = undefined;
    }
    const prefix = typeof rawPrefix === 'string' ? rawPrefix : 'graphify_';
    return {
        query: prefixToolName('query_graph', prefix),
        node: prefixToolName('get_node', prefix),
        path: prefixToolName('shortest_path', prefix),
        affected: prefixToolName('affected', prefix),
        status: prefixToolName('graphify_status', prefix),
    };
}
export function buildGuardNudgeText(names = resolveGuardToolNames(undefined)) {
    return ('Graphify graph is fresh for this project. Before reading source files, query it first with ' +
        `${names.query}, ${names.node}, ${names.path}, ${names.affected}, or ${names.status}; ` +
        'open source files only to confirm implementation details.');
}
export function buildStrictDenyReason(toolName, names = resolveGuardToolNames(undefined)) {
    const call = toolName ? ` (${toolName})` : '';
    return (`Graphify graph is fresh for this project. This is the first direct source read/search in this session${call}, ` +
        'so it is intercepted: use the Graphify tools first — ' +
        `${names.query}, ${names.node}, ${names.path}, ${names.affected}, or ${names.status} — and open source files afterwards. ` +
        'Later source reads and searches in this session are allowed.');
}
export const GUARD_NUDGE_TEXT = buildGuardNudgeText();
export const GUARD_STRICT_DENY_REASON = buildStrictDenyReason();
/** Builds the model-facing reminder as an immutable-by-convention user notice with a fresh id. */
export function createGuardNudgeMessage(text = GUARD_NUDGE_TEXT, id = randomUUID()) {
    return {
        id,
        role: 'user',
        content: [{ type: 'text', text: `<system-reminder>\n${text}\n</system-reminder>` }],
        source: { kind: GUARD_SOURCE_KIND, form: 'notice', summary: GUARD_NUDGE_SUMMARY },
    };
}
/**
 * Reads the effective guard settings from the frozen `config.guard` shape, applying the documented default
 * `{ mode: 'soft', nudgeCap: 3 }`. A missing `guard` object uses the default; an unrecognized mode becomes
 * `off` (never guard on invalid input). `nudgeCap` is clamped to a non-negative integer.
 */
export function resolveGuardSettings(config) {
    let raw;
    try {
        const guard = config?.guard;
        if (guard !== null && typeof guard === 'object')
            raw = guard;
    }
    catch {
        raw = undefined;
    }
    const rawMode = raw?.mode;
    const mode = rawMode === 'off' || rawMode === 'strict' || rawMode === 'soft'
        ? rawMode
        : rawMode === undefined
            ? DEFAULT_GUARD_SETTINGS.mode
            : 'off';
    let nudgeCap = DEFAULT_GUARD_SETTINGS.nudgeCap;
    if (typeof raw?.nudgeCap === 'number' && Number.isFinite(raw.nudgeCap)) {
        nudgeCap = Math.max(0, Math.floor(raw.nudgeCap));
    }
    return { mode, nudgeCap };
}
/** True when `target` is `root` itself or lexically inside it (no symlink resolution). */
export function isPathWithin(root, target) {
    const relative = path.relative(path.resolve(root), path.resolve(target));
    return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}
/** True when the target is the resolved graph directory or any path segment named `graphify-out`. */
export function isGraphifyGeneratedPath(target, projectRoot, graphDir) {
    const resolvedTarget = path.resolve(target);
    const resolvedRoot = path.resolve(projectRoot);
    const resolvedGraphDir = path.resolve(graphDir ?? path.join(resolvedRoot, 'graphify-out'));
    if (isPathWithin(resolvedGraphDir, resolvedTarget))
        return true;
    if (!isPathWithin(resolvedRoot, resolvedTarget))
        return false;
    const relative = path.relative(resolvedRoot, resolvedTarget);
    return relative
        .split(path.sep)
        .some((segment) => segment.toLowerCase() === 'graphify-out');
}
export function isTargetGuardTool(toolName, toolset = DEFAULT_GUARD_TOOLSET) {
    return typeof toolName === 'string' && (toolset.fileTools.has(toolName) || toolset.shellTools.has(toolName));
}
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/** Extracts the canonical session cwd from a tool execution (`agent.session.header.cwd`). */
export function extractSessionCwd(exec) {
    try {
        if (!isRecord(exec))
            return undefined;
        const agent = exec.agent;
        if (!isRecord(agent))
            return undefined;
        const session = agent.session;
        if (!isRecord(session))
            return undefined;
        const header = session.header;
        if (!isRecord(header))
            return undefined;
        const cwd = header.cwd;
        if (typeof cwd !== 'string')
            return undefined;
        const trimmed = cwd.trim();
        return trimmed.length > 0 ? trimmed : undefined;
    }
    catch {
        return undefined;
    }
}
/**
 * Resolves the file-tool target:
 * - `undefined` means "tool default" (grep/glob without `path` → session cwd),
 * - `null` means malformed/missing arguments (never trigger).
 */
function fileToolTarget(toolName, args) {
    if (!isRecord(args))
        return null;
    const candidates = [];
    if (toolName === 'grep' || toolName === 'glob') {
        candidates.push(args.path, args.file_path);
    }
    else {
        candidates.push(args.file_path, args.path);
    }
    for (const candidate of candidates) {
        if (candidate === undefined || candidate === null)
            continue;
        if (typeof candidate !== 'string')
            return null;
        const trimmed = candidate.trim();
        if (trimmed.length === 0)
            continue;
        return trimmed;
    }
    return toolName === 'grep' || toolName === 'glob' ? undefined : null;
}
// ---------------------------------------------------------------------------------------------
// Conservative shell read/search classification
// ---------------------------------------------------------------------------------------------
/** Lowercased command names treated as read/search-only in this conservative policy. */
const SHELL_READ_COMMANDS = new Set([
    'grep',
    'egrep',
    'fgrep',
    'rg',
    'findstr',
    'cat',
    'type',
    'get-content',
    'gc',
    'select-string',
    'sls',
    'head',
    'tail',
    'wc',
    'find',
]);
/** `find` predicates that write, delete, or execute. */
const FIND_WRITE_PREDICATES = new Set([
    '-delete',
    '-exec',
    '-execdir',
    '-ok',
    '-okdir',
    '-fprint',
    '-fprint0',
    '-fprintf',
    '-fls',
]);
/** Options of whitelisted readers that can spawn commands or write files. `rg --pre`, `--output`. */
const DANGEROUS_LONG_OPTIONS = new Set(['--pre', '--pre-glob', '--output']);
/**
 * Splits a single-line shell command into tokens with shell quoting awareness and rejects everything that
 * can chain, redirect, substitute, or background. Returns `null` when the command is not provably a single
 * read/search invocation. This intentionally rejects some harmless pipelines (`grep ... | head`): a missed
 * nudge is acceptable, a false positive on a write command is not.
 */
function parseConservativeShellTokens(command) {
    const tokens = [];
    let current = '';
    let hasToken = false;
    let quote = null;
    const flush = () => {
        if (current.length > 0 || hasToken) {
            tokens.push(current);
            current = '';
            hasToken = false;
        }
    };
    for (let index = 0; index < command.length; index += 1) {
        const ch = command[index];
        const next = command[index + 1];
        if (ch === '\n' || ch === '\r' || ch === '\0')
            return null;
        if (quote === "'") {
            if (ch === "'")
                quote = null;
            else
                current += ch;
            continue;
        }
        if (quote === '"') {
            if (ch === '"') {
                quote = null;
                continue;
            }
            if (ch === '`')
                return null;
            if (ch === '$' && (next === '(' || next === '{'))
                return null;
            current += ch;
            continue;
        }
        // Outside quotes: no separators, pipes, redirection, background, substitution, or call operators.
        if (ch === "'" || ch === '"') {
            quote = ch;
            hasToken = true;
            continue;
        }
        if (ch === ';' || ch === '|' || ch === '&' || ch === '>' || ch === '<' || ch === '`')
            return null;
        if (ch === '$' && (next === '(' || next === '{'))
            return null;
        if (ch === ' ' || ch === '\t') {
            flush();
            continue;
        }
        current += ch;
        hasToken = true;
    }
    if (quote !== null)
        return null;
    flush();
    return tokens;
}
function looksLikePathToken(token) {
    if (token === '.' || token === '..')
        return true;
    if (token.startsWith('.'))
        return true;
    if (token.includes('/') || token.includes('\\'))
        return true;
    if (/^[A-Za-z]:/.test(token))
        return true;
    if (token.startsWith('~'))
        return true;
    if (token.includes('$') || token.includes('%'))
        return true;
    return token.toLowerCase() === 'graphify-out';
}
/** Tokens whose target cannot be bounded lexically (home/env expansion) are never treated as safe reads. */
function hasUnboundedExpansion(token) {
    return token.startsWith('~') || token.includes('$') || token.includes('%');
}
function isOptionWithInlineValue(token) {
    const match = /^--?[A-Za-z][\w-]*(?:=|:)(.+)$/.exec(token);
    return match?.[1];
}
/**
 * Conservative classifier for `bash`/`pwsh` commands. True only when the command starts with a known
 * read/search command, contains no chaining/redirection/substitution/background operators, no
 * write/execute options, and every path-looking argument (including inline `--opt=value` / `-Path:value`)
 * resolves inside `projectRoot` and outside `graphify-out`.
 */
export function isConservativeReadOnlyShellCommand(command, context) {
    if (typeof command !== 'string')
        return false;
    const trimmed = command.trim();
    if (trimmed.length === 0 || trimmed.length > 8000)
        return false;
    const tokens = parseConservativeShellTokens(trimmed);
    if (tokens === null || tokens.length === 0)
        return false;
    const head = tokens[0];
    if (!SHELL_READ_COMMANDS.has(head.toLowerCase()))
        return false;
    const workdir = path.resolve(context.workdir);
    const projectRoot = path.resolve(context.projectRoot);
    const graphDir = path.resolve(context.graphDir);
    if (!isPathWithin(projectRoot, workdir) || isGraphifyGeneratedPath(workdir, projectRoot, graphDir))
        return false;
    for (const token of tokens.slice(1)) {
        if (token === '' || token === '-')
            continue;
        const lower = token.toLowerCase();
        if (FIND_WRITE_PREDICATES.has(lower))
            return false;
        if (DANGEROUS_LONG_OPTIONS.has(lower) || lower.startsWith('--pre=') || lower.startsWith('--pre-glob=')
            || lower.startsWith('--output='))
            return false;
        let candidate;
        if (token.startsWith('-')) {
            // Inline option values still name targets: `--include=src/*.ts`, `-Path:C:\Windows\win.ini`.
            candidate = isOptionWithInlineValue(token);
            if (candidate === undefined)
                continue;
        }
        else if (head.toLowerCase() === 'findstr' && /^\/[A-Za-z?](?::.*)?$/.test(token)) {
            // cmd-style findstr switches (`/s`, `/n`, `/c:foo`); only `/c:`/`/f:`/`/g:`/`/d:` carry values.
            const match = /^\/[A-Za-z?]:(.*)$/.exec(token);
            candidate = match?.[1];
            if (candidate === undefined)
                continue;
        }
        else {
            candidate = token;
        }
        if (candidate === undefined || candidate.length === 0)
            continue;
        if (!looksLikePathToken(candidate))
            continue;
        if (hasUnboundedExpansion(candidate))
            return false;
        // A Windows drive-qualified path cannot be bounded on a non-Windows host; never assume it is local.
        if (process.platform !== 'win32' && /^[A-Za-z]:[\\/]/.test(candidate))
            return false;
        const resolved = path.resolve(workdir, candidate);
        if (!isPathWithin(projectRoot, resolved))
            return false;
        if (isGraphifyGeneratedPath(resolved, projectRoot, graphDir))
            return false;
    }
    return true;
}
/**
 * Pure policy classifier for a tool call. Returns the matched trigger (or `null` when the call must not be
 * touched). It does not read the filesystem and does not check graph existence/freshness; `guard.ts`'s
 * listener performs those checks before acting on a trigger.
 */
export function classifyGuardTrigger(toolName, args, context, toolset = DEFAULT_GUARD_TOOLSET) {
    if (typeof toolName !== 'string')
        return null;
    if (!isRecord(context))
        return null;
    if (typeof context.projectRoot !== 'string' || context.projectRoot.trim().length === 0)
        return null;
    const projectRoot = path.resolve(context.projectRoot);
    const graphDir = path.resolve(typeof context.graphDir === 'string' && context.graphDir.trim().length > 0
        ? context.graphDir
        : path.join(projectRoot, 'graphify-out'));
    const sessionCwd = typeof context.sessionCwd === 'string' && context.sessionCwd.trim().length > 0
        ? path.resolve(context.sessionCwd)
        : projectRoot;
    if (toolset.fileTools.has(toolName)) {
        const target = fileToolTarget(toolName, args);
        if (target === null)
            return null;
        // glob/grep may omit `path`; the built-in tools then search the session workspace.
        const resolved = target === undefined ? sessionCwd : path.resolve(sessionCwd, target);
        if (!isPathWithin(projectRoot, resolved))
            return null;
        if (isGraphifyGeneratedPath(resolved, projectRoot, graphDir))
            return null;
        if (toolName === 'glob' && isRecord(args) && typeof args.pattern === 'string') {
            const segments = args.pattern.split(/[\\/]+/).map((segment) => segment.toLowerCase());
            if (segments.includes('graphify-out'))
                return null;
        }
        return { tool: toolName, kind: 'file', targetPath: resolved };
    }
    if (toolset.shellTools.has(toolName)) {
        if (!isRecord(args) || typeof args.command !== 'string' || args.command.trim().length === 0)
            return null;
        const rawWorkdir = typeof args.workdir === 'string' && args.workdir.trim().length > 0 ? args.workdir.trim() : undefined;
        const workdir = rawWorkdir === undefined ? sessionCwd : path.resolve(sessionCwd, rawWorkdir);
        if (!isPathWithin(projectRoot, workdir))
            return null;
        if (isGraphifyGeneratedPath(workdir, projectRoot, graphDir))
            return null;
        const shellContext = { workdir, projectRoot, graphDir };
        if (!isConservativeReadOnlyShellCommand(args.command, shellContext))
            return null;
        return { tool: toolName, kind: 'shell', targetPath: workdir, command: args.command };
    }
    return null;
}
function createGuardState() {
    return { strictDenied: false, nudgesSent: 0, injectionUnavailable: false };
}
function releaseDisposer(handle) {
    try {
        if (typeof handle === 'function') {
            handle();
        }
        else if (handle !== null && typeof handle === 'object') {
            const dispose = handle.dispose;
            if (typeof dispose === 'function')
                dispose.call(handle);
        }
    }
    catch {
        // A listener already removed or an inert scope: nothing else to release.
    }
}
/**
 * Registers the always-on guard. Returns a disposer that releases both listeners and all per-session state.
 * No-ops when `guard.mode` is `off` or the context has no `on()` function.
 */
export function registerGraphifyGuard(ctx, deps) {
    const noop = () => { };
    const settings = resolveGuardSettings(deps?.config);
    if (settings.mode === 'off')
        return noop;
    if (!ctx || typeof ctx !== 'object')
        return noop;
    const on = ctx.on;
    if (typeof on !== 'function')
        return noop;
    const resolver = deps.resolver;
    const logger = deps.logger;
    const toolset = deps.toolset ?? DEFAULT_GUARD_TOOLSET;
    const toolNames = resolveGuardToolNames(deps.config);
    const nudgeText = buildGuardNudgeText(toolNames);
    const denyReason = buildStrictDenyReason(undefined, toolNames);
    const states = new Map();
    let fallbackStates = new WeakMap();
    // `checkGraphFreshness` spawns git and scans the tree (~250-900 ms on a real repo). All calls of one
    // model step share the same `exec.toolStep`, so evaluate it at most once per step and project.
    // Calls without `toolStep` (programmatic / fake executions) always evaluate afresh.
    let stepFreshness = new WeakMap();
    let disposed = false;
    const debug = (...args) => {
        try {
            logger?.debug?.(...args);
        }
        catch {
            // Logging must never affect a tool decision.
        }
    };
    /** Stable per-session key: `agent.id`, else `agent.session.header.id`, else `agent.session.id`. */
    const sessionKeyOf = (agent) => {
        try {
            const candidates = [
                agent.id,
                agent.session?.header?.id,
                agent.session?.id,
            ];
            for (const candidate of candidates) {
                if (typeof candidate === 'string' && candidate.length > 0)
                    return candidate;
            }
        }
        catch {
            return undefined;
        }
        return undefined;
    };
    const stateFor = (exec) => {
        let agent;
        try {
            agent = exec.agent;
        }
        catch {
            return undefined;
        }
        if (!agent || typeof agent !== 'object')
            return undefined;
        const key = sessionKeyOf(agent);
        if (key !== undefined) {
            let state = states.get(key);
            if (state === undefined) {
                state = createGuardState();
                states.set(key, state);
            }
            return state;
        }
        let state = fallbackStates.get(agent);
        if (state === undefined) {
            state = createGuardState();
            fallbackStates.set(agent, state);
        }
        return state;
    };
    const isFreshForExecution = (exec, project) => {
        let step;
        try {
            step = exec.toolStep;
        }
        catch {
            step = undefined;
        }
        if (!step || (typeof step !== 'object' && typeof step !== 'function')) {
            return checkGraphFreshness(project)?.state === 'fresh';
        }
        const key = `${path.resolve(project.projectRoot)}\u0000${project.graphJsonPath}`;
        let perStep = stepFreshness.get(step);
        if (perStep === undefined) {
            perStep = new Map();
            stepFreshness.set(step, perStep);
        }
        const cached = perStep.get(key);
        if (cached !== undefined)
            return cached;
        const fresh = checkGraphFreshness(project)?.state === 'fresh';
        perStep.set(key, fresh);
        return fresh;
    };
    /** Full eligibility check beyond the pure classifier: session cwd, resolved graph, fresh graph. */
    const planGuardTrigger = (exec, toolName, args) => {
        if (!isTargetGuardTool(toolName, toolset))
            return undefined;
        const sessionCwd = extractSessionCwd(exec);
        if (sessionCwd === undefined)
            return undefined;
        if (!resolver || typeof resolver.resolve !== 'function')
            return undefined;
        const project = resolver.resolve({
            agentCwd: sessionCwd,
            toolContext: exec,
        });
        if (!project || project.hasGraph !== true || typeof project.graphJsonPath !== 'string' || project.graphJsonPath.length === 0) {
            return undefined;
        }
        const trigger = classifyGuardTrigger(toolName, args, {
            sessionCwd,
            projectRoot: project.projectRoot,
            graphDir: project.graphDir,
        }, toolset);
        if (trigger === null)
            return undefined;
        if (!isFreshForExecution(exec, project)) {
            debug('graphify guard: graph not fresh; skip');
            return undefined;
        }
        return trigger;
    };
    /** Queue the reminder through the documented `Agent.inject(UserMessage)` channel. Never throws. */
    const tryInjectNudge = (agent, state) => {
        let inject;
        try {
            inject = agent.inject;
        }
        catch {
            state.injectionUnavailable = true;
            return false;
        }
        if (typeof inject !== 'function') {
            state.injectionUnavailable = true;
            debug('graphify guard: agent.inject unavailable; relying on the prompt section');
            return false;
        }
        let result;
        try {
            result = inject.call(agent, createGuardNudgeMessage(nudgeText));
        }
        catch (error) {
            state.injectionUnavailable = true;
            debug('graphify guard: inject failed; continuing without reminder', error);
            return false;
        }
        // A well-behaved inject returns void; tolerate a promise and keep an async failure silent.
        try {
            if (result !== null && (typeof result === 'object' || typeof result === 'function')
                && typeof result.then === 'function') {
                void Promise.resolve(result).then(undefined, (error) => {
                    state.injectionUnavailable = true;
                    debug('graphify guard: async inject failed; continuing without reminder', error);
                });
            }
        }
        catch {
            // Inspecting a hostile thenable must not affect the call.
        }
        return true;
    };
    const listener = async (exec, next) => {
        // Always delegate first so every other policy still evaluates; then fold our advisory result onto it.
        let downstream;
        try {
            downstream = await next();
        }
        catch (error) {
            debug('graphify guard: downstream policy threw; failing open', error);
            return { kind: 'allow' };
        }
        const passed = isRecord(downstream) && typeof downstream.kind === 'string'
            ? downstream
            : { kind: 'allow' };
        // Preserve deny / cancel / ask from any other listener untouched; do not consume our one-shot either.
        if (passed.kind !== 'allow')
            return passed;
        if (disposed)
            return passed;
        try {
            const target = exec ?? {};
            let toolName;
            let args;
            try {
                toolName = target.name;
                args = target.arguments;
            }
            catch {
                return passed;
            }
            // Cheap pre-checks first: unrelated tools (write/edit/...) and already-satisfied sessions never
            // pay for resolver or freshness work.
            if (!isTargetGuardTool(toolName, toolset))
                return passed;
            const state = stateFor(target);
            if (state === undefined)
                return passed;
            if (settings.mode === 'strict') {
                if (state.strictDenied)
                    return passed;
            }
            else if (state.nudgesSent >= settings.nudgeCap || state.injectionUnavailable) {
                return passed;
            }
            const trigger = planGuardTrigger(target, toolName, args);
            if (trigger === undefined)
                return passed;
            if (settings.mode === 'strict') {
                state.strictDenied = true;
                debug('graphify guard: strict first-read denial', trigger.tool);
                return { kind: 'deny', reason: denyReason };
            }
            // Soft mode: bounded, silent, non-blocking reminder.
            let agent;
            try {
                agent = exec.agent;
            }
            catch {
                return passed;
            }
            if (!agent || typeof agent !== 'object')
                return passed;
            if (tryInjectNudge(agent, state)) {
                state.nudgesSent += 1;
                debug('graphify guard: soft reminder queued', trigger.tool, state.nudgesSent);
            }
            return passed;
        }
        catch (error) {
            debug('graphify guard: internal failure; failing open', error);
            return passed;
        }
    };
    const handleAgentDisposed = (payload) => {
        try {
            if (!isRecord(payload))
                return;
            const agent = payload.agent;
            if (!agent || typeof agent !== 'object')
                return;
            const key = sessionKeyOf(agent);
            if (key !== undefined)
                states.delete(key);
            fallbackStates.delete(agent);
        }
        catch {
            // Cleanup is best-effort; disposal of the plugin clears everything regardless.
        }
    };
    let offPreExecute;
    try {
        offPreExecute = on.call(ctx, 'tools/pre-execute', listener);
    }
    catch (error) {
        debug('graphify guard: could not register tools/pre-execute listener; guard inactive', error);
        return noop;
    }
    let offDisposed;
    try {
        offDisposed = on.call(ctx, 'agent/disposed', handleAgentDisposed);
    }
    catch {
        // Optional cleanup hook: WeakMap fallback and plugin disposal still cover state.
    }
    let released = false;
    return () => {
        if (released)
            return;
        released = true;
        disposed = true;
        releaseDisposer(offPreExecute);
        releaseDisposer(offDisposed);
        states.clear();
        fallbackStates = new WeakMap();
        stepFreshness = new WeakMap();
    };
}
