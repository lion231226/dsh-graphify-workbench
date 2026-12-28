import type { ScopeAiOptions, ScopeDirStats, ScopeLogger } from './scope.ts';
/** One validated AI decision for a rule-included top-level directory. */
export interface ScopeAiDecision {
    path: string;
    action: 'include' | 'exclude';
    detail?: string;
}
export type ScopeAiSkippedReason = 'disabled' | 'no-api-key' | 'no-candidates';
/** Result of the optional AI scope review. Never thrown; always returned as data. */
export interface ScopeAiReview {
    status: 'ok' | 'skipped' | 'error';
    skippedReason?: ScopeAiSkippedReason;
    decisions?: ScopeAiDecision[];
    rationale?: string;
    model?: string;
    durationMs?: number;
    error?: string;
}
export interface ScopeAiReviewInput {
    /** Workspace base name only (never an absolute path). */
    workspaceName: string;
    /** Top-level directories that passed the deterministic rules. */
    candidates: ScopeDirStats[];
    /** Names of top-level directories the rules already excluded (metadata only). */
    skippedNames: string[];
    options?: ScopeAiOptions;
    env?: NodeJS.ProcessEnv;
    logger?: ScopeLogger;
}
/**
 * Runs the optional AI scope review.
 *
 * Sends exactly ONE OpenAI-compatible chat-completions request carrying directory
 * metadata only (never file contents and never absolute paths). All failures are
 * reported as `{ status: 'error' }`; this function never throws and never retries.
 */
export declare function runAiScopeReview(input: ScopeAiReviewInput): Promise<ScopeAiReview>;
