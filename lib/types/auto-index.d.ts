import type { Context } from '@deepseek-ai/cordis';
import type { Config } from './config.ts';
import type { ProjectResolver } from './project-resolver.ts';
import type { BuildRequest, CliOpResult } from './cli-ops.ts';
import type { BuildJobManager } from './build-jobs.ts';
/**
 * Auto-index activation mode.
 * - `auto`: watch all registered workspaces, auto-build missing graphs for new
 *   workspaces / newly opened sessions, and refresh existing graphs after edits.
 * - `watch`: legacy mode that only watches workspaces which already have a graph.
 */
export type AutoIndexMode = 'off' | 'watch' | 'auto';
/** Normalized `config.autoIndex` values used by the watcher scheduler. */
export interface AutoIndexSettings {
    mode: AutoIndexMode;
    debounceMs: number;
    minIntervalMs: number;
    autoBuild: boolean;
    autoBuildDelayMs: number;
    maxConcurrentRuns: number;
    maxAutoBuildFiles: number;
    discoverIntervalMs: number;
}
/** Optional logger shape shared with the rest of the plugin. */
export interface AutoIndexLogger {
    debug?(...args: unknown[]): void;
    info?(...args: unknown[]): void;
    warn?(...args: unknown[]): void;
}
/** Defaults frozen by `docs/CONTRACTS.md`. */
export declare const DEFAULT_AUTO_INDEX_SETTINGS: Readonly<AutoIndexSettings>;
/**
 * Reads and validates `config.autoIndex`. Unknown or malformed values fall back
 * to the contract defaults (`auto`).
 *
 * @param config - Full plugin config, or any object carrying an `autoIndex` field.
 * @returns Normalized settings with non-negative finite delays.
 */
export declare function resolveAutoIndexSettings(config: unknown): AutoIndexSettings;
/**
 * Classifies a relative watch-event filename. A missing/empty filename is not
 * classified as ignored; the scheduler treats it as an unknown-path change.
 *
 * @param filename - Path reported by `fs.watch`, relative to the watched root.
 * @returns `true` when any path segment names an ignored directory or artifact.
 */
export declare function isIgnoredWatchPath(filename: string | null | undefined): boolean;
/**
 * Extracts the session project directory from an `agent/created` event payload.
 * Verified DSH 0.4.0-rc.1 payload: `{ agent, source, signal? }` where
 * `agent.session.header.cwd` is the session working directory; `session/created`
 * style `{ session }` payloads are accepted as a fallback.
 *
 * @param payload - Event payload or any object that may carry a session header.
 * @returns Trimmed cwd, or `null` when absent or malformed.
 */
export declare function extractAgentCwd(payload: unknown): string | null;
/** Listener signature used by the injected watch implementation. */
export type AutoIndexWatchListener = (eventType: string, filename: string | null) => void;
/** Minimal `fs.watch` handle contract used by the scheduler. */
export interface AutoIndexWatcher {
    close(): void;
    on?(event: 'error', listener: (error: unknown) => void): unknown;
}
/** Injected watch implementation; production passes `fs.watch(root, { recursive: true }, ...)`. */
export type AutoIndexWatch = (root: string, options: {
    recursive: true;
}, listener: AutoIndexWatchListener) => AutoIndexWatcher;
/** Injectable runtime dependencies; production uses Node fs/timers and `runGraphifyBuild`. */
export interface AutoIndexRuntime {
    now?: () => number;
    run?: (config: Config, request: BuildRequest) => Promise<CliOpResult>;
    /** Injected CLI availability probe; production resolves the real Graphify CLI. */
    isCliAvailable?: () => boolean;
    /** Injected freshness probe; production calls `checkGraphFreshness`. */
    checkFreshness?: (root: string) => AutoIndexFreshness;
    /** Shared background job manager; when present auto runs reuse build-job state and logs. */
    jobs?: BuildJobManager;
    /** Auto mode: path of the known-workspace baseline file (tests inject a temp path). */
    stateFile?: string;
    /** `null` explicitly disables watching (used to exercise the no-capability path). */
    watch?: AutoIndexWatch | null;
    setTimeout?: (callback: () => void, milliseconds: number) => unknown;
    clearTimeout?: (handle: unknown) => void;
}
/** Minimal freshness shape consumed by the auto-index scheduler. */
export interface AutoIndexFreshness {
    state: 'fresh' | 'stale' | 'unknown';
    reason?: string;
    autoUpdateEligible?: boolean;
    autoUpdateBlockReason?: string;
}
/** Options for {@link AutoIndexScheduler}. `debounceMs`/`minIntervalMs` override config values. */
export interface AutoIndexSchedulerOptions extends AutoIndexRuntime {
    config: Config;
    resolver?: ProjectResolver;
    logger?: AutoIndexLogger;
    debounceMs?: number;
    minIntervalMs?: number;
}
/**
 * Workspace and session roots exposed by an injected workspace registry.
 * Returns `null` when the registry cannot be listed (callers treat that as
 * unknown, not empty).
 */
export declare function listWorkspaceRoots(registry: unknown, logger?: AutoIndexLogger): string[] | null;
/**
 * Only the registered workspace main directories (no session cwds). Used to
 * detect newly created workspaces without treating a new session in an old
 * workspace as a new workspace.
 */
export declare function listWorkspaceMainRoots(registry: unknown, logger?: AutoIndexLogger): string[] | null;
/**
 * Debounced, rate-limited auto-index scheduler.
 *
 * Each project root gets at most one watcher and one in-flight
 * `runGraphifyBuild(config, { mode: 'update', projectRoot })` call. A relevant
 * change starts a `debounceMs` quiet window; the run starts at
 * `max(lastChangeAt + debounceMs, lastRunStartedAt + minIntervalMs)`. Changes
 * arriving while a run is in flight are coalesced into one follow-up run for
 * the next interval. All failures are logged and swallowed.
 */
export declare class AutoIndexScheduler {
    private readonly config;
    private readonly resolver;
    private readonly logger;
    private readonly now;
    private readonly runImpl;
    private readonly watchImpl;
    private readonly setTimer;
    private readonly clearTimer;
    private readonly jobs;
    private readonly isCliAvailable;
    private readonly checkFreshness;
    /** `auto` enables bootstrap builds; `watch` keeps the legacy watch-only behavior. */
    readonly mode: AutoIndexMode;
    /** Whether a missing graph may be built automatically (auto mode only). */
    readonly autoBuild: boolean;
    /** Delay before a requested bootstrap build starts. */
    readonly autoBuildDelayMs: number;
    /** Maximum concurrent auto runs across all roots. */
    readonly maxConcurrentRuns: number;
    /** Auto mode: skip eager bootstrap when a workspace has more files than this. */
    readonly maxAutoBuildFiles: number;
    /** Debounce window in milliseconds; from `config.autoIndex.debounceMs` unless overridden. */
    readonly debounceMs: number;
    /** Minimum start-to-start spacing between auto runs for one root. */
    readonly minIntervalMs: number;
    private readonly states;
    private readonly runQueue;
    private activeRuns;
    private isDisposed;
    constructor(options: AutoIndexSchedulerOptions);
    /** Whether {@link dispose} has run. */
    get disposed(): boolean;
    /** Canonical roots currently tracked (one entry per root). */
    get activeRoots(): string[];
    /**
     * Starts watching one candidate project root. In `watch` mode a graph must
     * already exist. In `auto` mode graph-less roots are watched too: a new
     * workspace or a session opened in that workspace requests a bootstrap build,
     * and a file change schedules one after the debounce window.
     *
     * @param rawRoot - Session cwd or workspace directory.
     * @param options - `autoBuild: true` requests a bootstrap build when no graph exists.
     * @returns Canonical watched root, or `null` when skipped, disposed, or watch failed.
     */
    observeRoot(rawRoot: unknown, options?: {
        autoBuild?: boolean;
    }): string | null;
    /**
     * Handles one `agent/created` payload by observing `agent.session.header.cwd`.
     *
     * @param payload - Raw event payload; malformed values are ignored.
     * @returns Canonical watched root, or `null` when nothing was observed.
     */
    observeAgentPayload(payload: unknown): string | null;
    /**
     * Observes roots of workspaces listed by `ctx.get('workspaceRegistry')`
     * (`list()`, `environments.mainDirectory(defaultEnvironmentId)`, session
     * headers and a plain `mainDirectory` fallback).
     *
     * @param registry - Workspace registry service or compatible object.
     * @returns Canonical roots attached or already watched from this scan.
     */
    observeWorkspaceRegistry(registry: unknown, options?: {
        autoBuild?: (root: string) => boolean;
    }): string[];
    /**
     * Observes cwds of live agents from `ctx.get('agents').list()`.
     *
     * @param agents - Agent registry service or compatible object/array.
     * @returns Canonical roots attached or already watched from this scan.
     */
    observeAgents(agents: unknown, options?: {
        autoBuild?: boolean;
    }): string[];
    /**
     * Clears all timers, closes all watchers, and ignores every late callback or
     * in-flight run completion. Safe to call more than once.
     */
    dispose(): void;
    private resolveRoot;
    private graphExists;
    /** An empty workspace is not worth a graph yet; the first file event builds it. */
    private directoryEmpty;
    /** Counts files (bounded by `limit + 1`) outside dependency/VCS directories. */
    private countFilesUpTo;
    private startWatcher;
    private handleWatchEvent;
    private clearProjectTimer;
    private schedule;
    private fire;
    private requestBootstrap;
    private checkAttachFreshness;
    private canRunCli;
    private execute;
    private drainQueue;
    private startRun;
}
/** Dependencies for {@link registerAutoIndex}. */
export interface AutoIndexRegisterDeps {
    config: Config;
    resolver: ProjectResolver;
    logger?: AutoIndexLogger;
    /** Shared background job manager (production passes the plugin-level manager). */
    jobs?: BuildJobManager;
    /** Optional injection points for deterministic tests; production uses Node fs/timers and the real CLI. */
    runtime?: AutoIndexRuntime;
}
/** Default baseline file for auto-mode known workspaces. */
export declare function defaultAutoIndexStateFile(): string;
/**
 * Wires optional edit-triggered auto indexing into the DSH plugin lifecycle.
 *
 * Subscribes to `agent/created` (serial event; this listener is synchronous and
 * never throws), seeds projects from `ctx.get('workspaceRegistry')` and
 * `ctx.get('agents')` when those optional services exist, and returns a
 * disposer that releases listeners, watchers and timers. Missing `ctx.on`,
 * missing `ctx.get`, missing `fs.watch`, or `autoIndex.mode !== 'watch'` degrade
 * to a safe no-op.
 *
 * @param ctx - Cordis context of the plugin fiber.
 * @param deps - Plugin config, project resolver, logger and optional runtime overrides.
 * @returns Disposer releasing the subscription and the scheduler; safe to call twice.
 */
export declare function registerAutoIndex(ctx: Context, deps: AutoIndexRegisterDeps): () => void;
