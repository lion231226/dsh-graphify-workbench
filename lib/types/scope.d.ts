/**
 * Automatic workspace scan scoping.
 *
 * A workspace may be a super-folder of many projects, tool dirs, models, backups
 * and git worktrees. Graphify's cache/manifest is rooted at the directory it is
 * given, so the workbench must hand it ONE workspace root and skip the
 * directories that do not belong in the graph. This module:
 *
 * 1. inventories the whole workspace cheaply (metadata only — no file contents),
 *    pruning directories Graphify always ignores;
 * 2. applies deterministic engineering rules (bulk assets/models, backups,
 *    duplicate worktrees, hidden config dirs, dependency/cache dirs);
 * 3. optionally asks an LLM to review the remaining ambiguous directories using
 *    that metadata-only inventory;
 * 4. writes the resulting excludes into a managed block of `<root>/.graphifyignore`
 *    (Graphify 0.9.133 honours it for `update` and `extract`, even without git).
 *
 * The plan and `.graphifyignore` are the single source of truth for both the
 * workbench and other Graphify callers; the user never has to pick subfolders.
 */
export declare const SCOPE_PLAN_FILENAME = ".dsh-graphify-scope.json";
export declare const GRAPHIFY_IGNORE_FILENAME = ".graphifyignore";
export declare const SCOPE_BLOCK_START = "# >>> dsh-graphify-workbench auto scope (managed) >>>";
export declare const SCOPE_BLOCK_END = "# <<< dsh-graphify-workbench auto scope <<<";
export interface ScopeLogger {
    info?(...args: unknown[]): void;
    warn?(...args: unknown[]): void;
    debug?(...args: unknown[]): void;
}
export interface ScopeAiOptions {
    /** Default true; false skips the AI call. */
    enabled?: boolean;
    /** Default process.env.DEEPSEEK_BASE_URL || https://api.deepseek.com */
    baseUrl?: string;
    /** Default deepseek-chat */
    model?: string;
    /** Default DEEPSEEK_API_KEY */
    apiKeyEnv?: string;
    /** Default 20000 */
    timeoutMs?: number;
    /**
     * Optional text-generation callback (for example the DSH host model adapter).
     * When present it replaces the API-key HTTP call; `baseUrl`/`apiKeyEnv` are ignored.
     */
    generate?: (input: {
        system: string;
        user: string;
    }) => Promise<string>;
    /** Injectable fetch for tests. */
    fetchImpl?: typeof fetch;
}
export interface ScopeThresholds {
    /** A directory at least this large whose code share is low is bulk assets. */
    bulkBytes: number;
    /** Code bytes / total bytes below this ratio marks bulk assets. */
    bulkCodeRatio: number;
    /** Binary bytes / total bytes at or above this ratio marks bulk assets. */
    bulkBinaryRatio: number;
    /** A directory at least this large with a high binary share is bulk assets. */
    bigBinaryBytes: number;
    bigBinaryRatio: number;
}
export interface ScopePlanOptions {
    ai?: ScopeAiOptions;
    logger?: ScopeLogger;
    /** Bypass a cached plan and re-run rules + AI (if enabled). */
    force?: boolean;
    /** Reuse any valid cached plan even when the inventory signature changed.
     *  Automatic background runs use this so an edit cannot trigger an LLM call. */
    reuseCachedPlan?: boolean;
    /** Defaults to process.env. */
    env?: NodeJS.ProcessEnv;
    /** Safety cap for directories+files visited during inventory (default 500000). */
    maxEntries?: number;
    /** Test seam for rule thresholds. */
    thresholds?: Partial<ScopeThresholds>;
}
export interface ScopeDirStats {
    path: string;
    files: number;
    bytes: number;
    codeFiles: number;
    codeBytes: number;
    docFiles: number;
    docBytes: number;
    imageFiles: number;
    imageBytes: number;
    binaryBytes: number;
    markers: string[];
    samples: string[];
}
export type ScopeReason = 'bulk-assets' | 'backup-dir' | 'worktree-duplicate' | 'hidden-dir' | 'deps-or-cache' | 'default-include' | 'ai-exclude' | 'ai-include';
export interface ScopeDecision {
    path: string;
    action: 'include' | 'exclude';
    reason: ScopeReason;
    source: 'rule' | 'ai' | 'default';
    detail?: string;
}
export interface ScopePlanAi {
    enabled: boolean;
    used: boolean;
    model?: string;
    error?: string;
    skippedReason?: string;
    rationale?: string;
    durationMs?: number;
}
export interface ScopePlan {
    version: 1;
    root: string;
    createdAt: string;
    signature: string;
    excludes: string[];
    decisions: ScopeDecision[];
    excluded: Array<ScopeDirStats & {
        reason: ScopeReason;
        detail?: string;
    }>;
    included: ScopeDirStats[];
    totals: {
        files: number;
        bytes: number;
        codeFiles: number;
        codeBytes: number;
        docFiles: number;
        docBytes: number;
        imageFiles: number;
        imageBytes: number;
        binaryBytes: number;
    };
    estimated: {
        excludedFiles: number;
        excludedBytes: number;
        includedFiles: number;
        includedBytes: number;
        includedCodeFiles: number;
        includedDocFiles: number;
        includedImageFiles: number;
    };
    ai: ScopePlanAi;
    warnings: string[];
}
/**
 * Analyze one workspace root and return its scan plan.
 *
 * The inventory walks the whole workspace (metadata only), prunes directories
 * Graphify always ignores, and applies deterministic rules. Ambiguous top-level
 * directories are sent — by name, counts, markers and sample filenames only — to
 * the optional AI reviewer. A cached plan with the same inventory signature is
 * reused unless `force` is set (or the previous AI review failed / a key appeared).
 */
export declare function planWorkspaceScope(root: string, options?: ScopePlanOptions): Promise<ScopePlan>;
/**
 * Apply a plan to `<root>/.graphifyignore`: replace or append the managed block
 * and preserve every byte of user-authored content outside it. Idempotent.
 */
export declare function applyScopePlan(root: string, plan: ScopePlan): Promise<{
    changed: boolean;
}>;
/** Human-readable multi-line summary appended to build logs and the job log file. */
export declare function formatScopeSummary(plan: ScopePlan): string;
