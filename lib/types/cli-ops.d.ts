import type { Config } from './config.ts';
export interface CliOpRequest {
    operation: string;
    args: string[];
    cwd: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    env?: Record<string, string>;
    /** Optional streaming callback invoked as stdout/stderr chunks arrive. */
    onOutput?: (chunk: string) => void;
}
export interface CliOpResult {
    ok: boolean;
    text: string;
    exitCode: number | null;
}
export interface BuildRequest {
    mode: 'code' | 'update' | 'full';
    projectRoot: string;
    flags?: string[];
    signal?: AbortSignal;
    /** Optional override for the child-process timeout; defaults by mode. */
    timeoutMs?: number;
    /** Optional streaming callback invoked as CLI output arrives. */
    onOutput?: (chunk: string) => void;
}
/** Pinned Graphify CLI version used for uv fallback and remediation text (frozen contract: 0.9.133). */
export declare const PINNED_GRAPHIFY_VERSION = "0.9.133";
export declare const BUILD_MODES: readonly ["code", "update", "full"];
export type BuildMode = (typeof BUILD_MODES)[number];
export declare const EXPORT_FORMATS: readonly ["html", "svg", "graphml", "obsidian", "wiki", "callflow-html", "neo4j", "falkordb"];
/**
 * Upstream SVG export runs a networkx spring layout over every node without a
 * node-limit flag. The 39k-node whole-workspace graph did not finish in 4+
 * minutes, so skip it up front and point at the bounded export formats.
 */
export declare const SVG_EXPORT_MAX_NODES = 5000;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export declare const LOOKUP_ACTIONS: readonly ["def", "callers", "callees", "chain", "importers", "tests", "outline"];
export type LookupAction = (typeof LOOKUP_ACTIONS)[number];
export declare const ADVANCED_ACTIONS: readonly ["cluster", "label", "tree", "reflect", "save-result", "merge-graphs", "global-add", "global-list", "global-remove", "global-path", "hook-status", "hook-install", "hook-uninstall", "add-url", "clone-repo", "prs", "benchmark", "check-update", "diagnose", "provider-list", "provider-show", "provider-add", "provider-remove", "section", "cycles"];
export type AdvancedAction = (typeof ADVANCED_ACTIONS)[number];
export declare const DEFAULT_CLI_TIMEOUT_MS = 60000;
export declare const UPDATE_TIMEOUT_MS = 180000;
export declare const FULL_TIMEOUT_MS = 900000;
export declare const EXPORT_TIMEOUT_MS = 180000;
export declare const ADVANCED_TIMEOUT_MS = 600000;
interface Fail {
    ok: false;
    error: string;
}
export interface CliRuntimeOptions {
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
    homeDir?: string;
}
export interface CliRuntime {
    available: boolean;
    command: string;
    /** Arguments that precede the Graphify operation arguments (cliArgs or uv wrapper). */
    args: string[];
    source: 'custom' | 'installed' | 'uv' | 'unavailable';
    reason?: string;
    remediation?: string;
}
/** Actionable remediation text, always containing the pinned install command. */
export declare function cliRemediation(config: Config | undefined, custom?: boolean): string;
/**
 * Resolves the Graphify CLI executable.
 * Priority: `config.cliCommand` (+ `cliArgs`), installed `graphify` on PATH / `~/.local/bin`,
 * then `uv run --with graphifyy==<version> graphify`.
 */
export declare function resolveCliRuntime(config: Config, options?: CliRuntimeOptions): CliRuntime;
/** Returns true when `childPath` is `parentDir` itself or lies inside it (symlinks resolved). */
export declare function isPathInside(parentDir: string, childPath: string): boolean;
/** Resolves a path value relative to the project root and enforces containment inside it. */
export declare function resolvePathInsideProject(projectRoot: string, value: unknown, label: string): {
    ok: true;
    path: string;
} | Fail;
/** Quote-aware tokenizer for `/graphify <subcommand...>` input. Never executes anything. */
export declare function tokenizeCliInput(input: string): {
    ok: true;
    tokens: string[];
} | Fail;
export interface ParsedFlag {
    name: string;
    value?: string;
    values?: string[];
}
/** Validates and normalizes Graphify build flags against the per-mode allowlist. */
export declare function normalizeBuildFlags(mode: BuildMode, flags: unknown): {
    ok: true;
    tokens: string[];
} | Fail;
type ExportValueKind = 'path' | 'int' | 'number' | 'lang';
interface ExportFormatSpec {
    bools: readonly string[];
    values: Record<string, {
        kind: ExportValueKind;
        min?: number;
        max?: number;
    }>;
}
export declare const EXPORT_FORMAT_FLAGS: Record<ExportFormat, ExportFormatSpec>;
/** Validates export format + flags and builds the `graphify export ...` argv (paths resolved inside the project). */
export declare function planExportArgs(projectRoot: string, format: unknown, flags: unknown): {
    ok: true;
    args: string[];
} | Fail;
export declare function planLookup(actionRaw: unknown, name: unknown, target?: unknown, depth?: unknown): {
    ok: true;
    args: string[];
} | Fail;
export interface AdvancedOptions {
    action: string;
    question?: string;
    answer?: string;
    type?: string;
    outcome?: string;
    correction?: string;
    nodes?: string[];
    memoryDir?: string;
    url?: string;
    branch?: string;
    out?: string;
    graph?: string;
    graphs?: string[];
    tag?: string;
    label?: string;
    root?: string;
    provider?: string;
    baseUrl?: string;
    defaultModel?: string;
    envKey?: string;
    pricingInput?: number;
    pricingOutput?: number;
    section?: string;
    maxChars?: number;
    maxChildren?: number;
    topKEdges?: number;
    maxExamples?: number;
    maxLength?: number;
    top?: number;
    halfLifeDays?: number;
    minCorroboration?: number;
    maxConcurrency?: number;
    batchSize?: number;
    model?: string;
    backend?: string;
    json?: boolean;
    directed?: boolean;
    undirected?: boolean;
    missingOnly?: boolean;
    noViz?: boolean;
    noLabel?: boolean;
    ifStale?: boolean;
    triage?: boolean;
    worktrees?: boolean;
    conflicts?: boolean;
    wrongBase?: boolean;
    pr?: number;
    author?: string;
    contributor?: string;
    dir?: string;
    previous?: string;
    extractPath?: string;
    base?: string;
    repo?: string;
}
export type AdvancedPlan = {
    ok: true;
    args: string[];
} | Fail;
/** Validates and plans one advanced action into Graphify CLI argv. All paths are contained. */
export declare function planAdvanced(projectRoot: string, options: AdvancedOptions): AdvancedPlan;
/** Parses `/graphify adv <action> ...` tokens into a CLI plan (pure). */
export declare function planAdvancedTokens(tokens: readonly string[], projectRoot: string): {
    ok: true;
    operation: string;
    args: string[];
    cwd: string;
} | Fail;
export declare const ADVANCED_TOOL_FIELDS: Record<string, readonly string[]>;
/**
 * Validates `graphify_advanced` tool arguments (structured, snake_case fields) against the
 * per-action allowlist and plans the Graphify argv. `path` (project dir) is handled by the caller.
 */
export declare function planAdvancedToolCall(projectRoot: string, rawArgs: Record<string, unknown>): AdvancedPlan;
export type CliCommandPlan = {
    ok: true;
    operation: string;
    args: string[];
    cwd: string;
} | Fail;
/** Parses `/graphify <subcommand...>` (without running it) into a validated argv or a clear error. */
export declare function planGraphifyCliCommand(input: string, projectRoot: string): CliCommandPlan;
/**
 * Runs one Graphify CLI command. Work is serialized per canonical project root; aborting the
 * signal kills the child process. Never throws and never resolves until the child is gone.
 */
export declare function runGraphifyCli(config: Config, request: CliOpRequest): Promise<CliOpResult>;
/**
 * Builds or updates the graph.
 * - `code` / `update`: `graphify update <projectRoot>` (AST-only, no LLM/API key needed).
 * - `full`: `graphify extract <projectRoot>` (headless AST + semantic LLM pipeline; needs a backend API key).
 */
export declare function runGraphifyBuild(config: Config, request: BuildRequest): Promise<CliOpResult>;
/**
 * Exports the graph in one of the allowlisted formats. `cwd` is the project root and every
 * path-valued flag must resolve inside it. Remote DB pushes are intentionally not exposed.
 */
export declare function runGraphifyExport(config: Config, request: {
    format: string;
    projectRoot: string;
    flags?: string[];
    signal?: AbortSignal;
}): Promise<CliOpResult>;
/**
 * Handles non-build `/graphify` subcommands (`export`, `query`, `path`, `explain`, `affected`,
 * `god`, `lookup`/terse actions, `prs`, `tree`, `reflect`, `cluster`, `label`, `section`, `cycles`,
 * `hook`, `adv`, ...). Build/update return an explicit hint that the host command owns them.
 */
export declare function runGraphifyCliCommand(config: Config, input: string, projectRoot: string, signal?: AbortSignal): Promise<CliOpResult>;
export declare const BUILD_UPDATE_ALLOWED_FLAGS: readonly ["--force", "--no-cluster"];
export declare const BUILD_FULL_ALLOWED_FLAGS: readonly ["--force", "--no-cluster", "--code-only", "--no-gitignore", "--no-dedup", ...string[]];
export {};
