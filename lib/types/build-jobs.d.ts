import type { Config } from './config.ts';
import { type BuildRequest, type CliOpResult } from './cli-ops.ts';
import { type ScopeAiOptions, type ScopeLogger, type ScopePlan, type ScopePlanOptions } from './scope.ts';
import type { HostLlmText } from './host-llm.ts';
/**
 * Background build jobs for the workbench page.
 *
 * A page build is a long-running server-side job, not a blocking HTTP request:
 * - starting a build returns immediately with a job snapshot;
 * - CLI output is streamed into an in-memory tail and appended to
 *   `<root>/graphify-out/.dsh-graphify-build.log`;
 * - the page can unmount/remount or switch projects and re-attach by asking for
 *   the current job of a project;
 * - only an explicit cancel (or plugin disposal) aborts the child process tree;
 * - the last job snapshot is persisted to `<root>/graphify-out/.dsh-graphify-job.json`
 *   so the log survives a DSH restart (a job caught mid-run is reported as interrupted).
 */
export type BuildJobMode = 'code' | 'update' | 'full';
export type BuildJobStatus = 'analyzing' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted';
export interface BuildJobView {
    id: string;
    root: string;
    mode: BuildJobMode;
    status: BuildJobStatus;
    startedAt: string;
    endedAt?: string;
    exitCode?: number | null;
    error?: string;
    scopeChanged?: boolean;
    /** Tail of the build log (newest output last); full log is on disk. */
    log: string;
    /** Path of the full persisted log file. */
    logFile: string;
    plan?: ScopePlan;
}
export declare const BUILD_JOB_FILENAME = ".dsh-graphify-job.json";
export declare const BUILD_LOG_FILENAME = ".dsh-graphify-build.log";
/** Maximum size of the log tail kept in memory and returned to the page. */
export declare const MAX_JOB_LOG_CHARS: number;
export interface BuildJobDeps {
    config: Config;
    logger?: ScopeLogger;
    /** Auto scope is skipped entirely when false (scope.enabled=false). */
    scopeEnabled?: boolean;
    /** AI planner configuration derived from plugin config; passed to planWorkspaceScope. */
    scopeAi?: ScopeAiOptions;
    /** Test seams. Production uses the real scope engine and CLI runner. */
    planScope?: (root: string, options?: ScopePlanOptions) => Promise<ScopePlan>;
    applyScope?: (root: string, plan: ScopePlan) => Promise<{
        changed: boolean;
    }>;
    runBuild?: (config: Config, request: BuildRequest) => Promise<CliOpResult>;
}
/**
 * Derive the AI planner options from the plugin configuration.
 * When the DSH host exposes its model service, planning uses that configured
 * model (no separate API key); otherwise it falls back to the API-key HTTP path.
 */
export declare function scopeAiFromConfig(config: Config, hostLlm?: HostLlmText): ScopeAiOptions;
/**
 * Owns build jobs for all projects served by this plugin instance.
 * One active job per canonical project root; a second start attaches to the running job.
 */
export declare class BuildJobManager {
    private readonly deps;
    private readonly active;
    private readonly jobWaiters;
    private disposed;
    constructor(deps: BuildJobDeps);
    /** Current active job or the persisted last job for a project (tail log included). */
    get(root: string): BuildJobView | null;
    /** Start (or attach to) a background build for a project. */
    start(root: string, mode: BuildJobMode, options?: {
        auto?: boolean;
    }): {
        job: BuildJobView;
        attached: boolean;
    };
    /**
     * Resolves with the terminal view of a job started (or attached) by this
     * manager. Resolves immediately when the job already settled. Used by the
     * auto-index scheduler so background builds share the same job state, log and
     * single-active-job lock as page-triggered builds.
     */
    waitForJob(root: string, jobId: string): Promise<BuildJobView | null>;
    /** Request cancellation of the active job (kills the CLI process tree when it is running). */
    cancel(root: string): BuildJobView | null;
    /** Abort all running jobs (plugin disposal / host shutdown). */
    dispose(): void;
    private writeInitialLog;
    private appendLog;
    private run;
}
