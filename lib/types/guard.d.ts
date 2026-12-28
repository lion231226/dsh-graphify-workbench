import type { Context } from '@deepseek-ai/cordis';
import type { Config } from './config.ts';
import type { ProjectResolver } from './project-resolver.ts';
export interface GuardLogger {
    debug?(...args: unknown[]): void;
    info?(...args: unknown[]): void;
    warn?(...args: unknown[]): void;
}
export interface GraphifyGuardDeps {
    config: Config;
    resolver: ProjectResolver;
    logger?: GuardLogger;
    /**
     * Optional tool-name extension. The default covers DSH's built-in `read`, `grep`, `glob`, `bash`, `pwsh`;
     * the frozen plugin config only exposes `guard.mode` and `guard.nudgeCap`, so extra names live here.
     */
    toolset?: GuardToolset;
}
export type GuardMode = 'off' | 'soft' | 'strict';
export interface GuardSettings {
    readonly mode: GuardMode;
    readonly nudgeCap: number;
}
export declare const DEFAULT_GUARD_SETTINGS: GuardSettings;
export interface GuardToolset {
    /** Tools whose arguments carry a `file_path` / `path` target (default: read, grep, glob). */
    readonly fileTools: ReadonlySet<string>;
    /** Tools whose arguments carry a shell `command` (default: bash, pwsh). */
    readonly shellTools: ReadonlySet<string>;
}
export declare const DEFAULT_GUARD_TOOLSET: GuardToolset;
export interface GuardToolNames {
    readonly query: string;
    readonly node: string;
    readonly path: string;
    readonly affected: string;
    readonly status: string;
}
export declare const GUARD_SOURCE_KIND: "graphify-guard";
export declare const GUARD_NUDGE_SUMMARY = "Graphify graph is fresh: query it before reading source";
/**
 * Resolves the model-facing Graphify tool names used in nudges/denials for the configured prefix.
 * `config.toolPrefix` defaults to `graphify_` in 0.4.0-rc.1; an omitted property falls back to that.
 */
export declare function resolveGuardToolNames(config: unknown): GuardToolNames;
export declare function buildGuardNudgeText(names?: GuardToolNames): string;
export declare function buildStrictDenyReason(toolName?: string, names?: GuardToolNames): string;
export declare const GUARD_NUDGE_TEXT: string;
export declare const GUARD_STRICT_DENY_REASON: string;
/** A `UserMessage`-shaped notice accepted by `Agent.inject()`; the plugin does not depend on dsh-llm. */
export interface GuardUserMessage {
    readonly id: string;
    readonly role: 'user';
    readonly content: readonly {
        readonly type: 'text';
        readonly text: string;
    }[];
    readonly source: {
        readonly kind: typeof GUARD_SOURCE_KIND;
        readonly form: 'notice';
        readonly summary: string;
    };
}
/** Builds the model-facing reminder as an immutable-by-convention user notice with a fresh id. */
export declare function createGuardNudgeMessage(text?: string, id?: string): GuardUserMessage;
/**
 * Reads the effective guard settings from the frozen `config.guard` shape, applying the documented default
 * `{ mode: 'soft', nudgeCap: 3 }`. A missing `guard` object uses the default; an unrecognized mode becomes
 * `off` (never guard on invalid input). `nudgeCap` is clamped to a non-negative integer.
 */
export declare function resolveGuardSettings(config: unknown): GuardSettings;
/** True when `target` is `root` itself or lexically inside it (no symlink resolution). */
export declare function isPathWithin(root: string, target: string): boolean;
/** True when the target is the resolved graph directory or any path segment named `graphify-out`. */
export declare function isGraphifyGeneratedPath(target: string, projectRoot: string, graphDir?: string): boolean;
export interface GuardProjectContext {
    /** Canonical session workspace (`agent.session.header.cwd`); relative targets resolve against it. */
    readonly sessionCwd: string;
    /** Resolved project root that owns the graph. */
    readonly projectRoot: string;
    /** Resolved `graphify-out` directory (or custom graph directory). */
    readonly graphDir: string;
}
export interface GuardTrigger {
    readonly tool: string;
    readonly kind: 'file' | 'shell';
    /** Absolute resolved target for file tools; effective workdir for shell tools. */
    readonly targetPath: string;
    /** Original read/search command for shell tools. */
    readonly command?: string;
}
export declare function isTargetGuardTool(toolName: unknown, toolset?: GuardToolset): boolean;
/** Extracts the canonical session cwd from a tool execution (`agent.session.header.cwd`). */
export declare function extractSessionCwd(exec: unknown): string | undefined;
export interface ShellGuardContext {
    /** Effective working directory of the command (already resolved). */
    readonly workdir: string;
    readonly projectRoot: string;
    readonly graphDir: string;
}
/**
 * Conservative classifier for `bash`/`pwsh` commands. True only when the command starts with a known
 * read/search command, contains no chaining/redirection/substitution/background operators, no
 * write/execute options, and every path-looking argument (including inline `--opt=value` / `-Path:value`)
 * resolves inside `projectRoot` and outside `graphify-out`.
 */
export declare function isConservativeReadOnlyShellCommand(command: unknown, context: ShellGuardContext): boolean;
/**
 * Pure policy classifier for a tool call. Returns the matched trigger (or `null` when the call must not be
 * touched). It does not read the filesystem and does not check graph existence/freshness; `guard.ts`'s
 * listener performs those checks before acting on a trigger.
 */
export declare function classifyGuardTrigger(toolName: unknown, args: unknown, context: GuardProjectContext, toolset?: GuardToolset): GuardTrigger | null;
/**
 * Registers the always-on guard. Returns a disposer that releases both listeners and all per-session state.
 * No-ops when `guard.mode` is `off` or the context has no `on()` function.
 */
export declare function registerGraphifyGuard(ctx: Context, deps: GraphifyGuardDeps): () => void;
