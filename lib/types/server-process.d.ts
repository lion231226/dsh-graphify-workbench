import { spawn, type ChildProcess } from 'node:child_process';
import type { Config } from './config.ts';
import type { GraphifyCommandRequest } from './commands.ts';
/** Tested default Graphify version pinned for reproducible marketplace deployments. */
export declare const DEFAULT_GRAPHIFY_VERSION = "0.9.133";
/** Minimal logger surface used by runtime discovery / provisioning helpers. */
export interface RuntimeLogger {
    debug?(...args: unknown[]): void;
    info?(...args: unknown[]): void;
    warn?(...args: unknown[]): void;
}
/** Command used to start a local Graphify process. */
export interface GraphifyCommand {
    readonly command: string;
    readonly args: string[];
}
export interface RuntimeResolutionAvailable {
    readonly available: true;
    readonly command: string;
    readonly args: string[];
    readonly source: 'installed' | 'python' | 'uv' | 'custom';
    readonly version?: string;
}
export interface RuntimeResolutionUnavailable {
    readonly available: false;
    readonly reason: string;
    readonly remediation: string;
}
/** Structured result from attempting to discover the Graphify MCP server runtime. */
export type RuntimeResolution = RuntimeResolutionAvailable | RuntimeResolutionUnavailable;
export interface CliRuntimeResolutionAvailable {
    readonly available: true;
    readonly command: string;
    readonly args: string[];
    readonly source: 'installed' | 'uv' | 'custom';
}
export interface CliRuntimeResolutionUnavailable {
    readonly available: false;
    readonly reason: string;
    readonly remediation: string;
}
/** Structured result from attempting to discover the Graphify CLI runtime. */
export type CliRuntimeResolution = CliRuntimeResolutionAvailable | CliRuntimeResolutionUnavailable;
/**
 * Resolves diagnostic and launch information for the Graphify MCP runtime without throwing.
 * Gracefully reports `available: false` when Graphify is not yet installed.
 */
export declare function resolveGraphifyRuntime(config: Config, graphPath?: string): RuntimeResolution;
/**
 * Resolves the command and arguments to launch the Graphify MCP server.
 * Throws an actionable error if the runtime is unavailable.
 */
export declare function resolveGraphifyCommand(config: Config, graphPath?: string): GraphifyCommand;
/**
 * Resolves diagnostic and launch information for the Graphify CLI runtime without throwing.
 */
export declare function resolveGraphifyCliRuntime(config: Config, request: GraphifyCommandRequest): CliRuntimeResolution;
/** Resolves the CLI used by the direct build and update command. */
export declare function resolveGraphifyCliCommand(config: Config, request: GraphifyCommandRequest): GraphifyCommand;
/** Probes for installed Graphify version via `graphify --version`. */
export declare function getDetectedGraphifyVersion(): string | undefined;
/**
 * Inspects and returns diagnostic information regarding the resolved Graphify runtime.
 */
export declare function getRuntimeInfo(config: Config): {
    command: string;
    source: 'installed' | 'python' | 'uv' | 'custom' | 'unknown';
    version?: string;
};
export declare function isCommandAvailable(cmd: string): boolean;
/**
 * Home directory used for `~/.local/bin` discovery. `DSH_GRAPHIFY_HOME`
 * overrides the OS home so tests can isolate themselves from a real install.
 */
export declare function getGraphifyHomeDir(): string;
/** Parses `uv tool dir --bin` stdout: last non-empty trimmed line, or undefined. */
export declare function parseUvToolBinDirOutput(stdout: unknown): string | undefined;
/**
 * Best-effort `uv tool dir --bin` lookup. Cached per resolved `uv` executable;
 * returns undefined when uv is absent, fails, or prints nothing usable.
 * `DSH_GRAPHIFY_UV_BIN` overrides the probed directory (used by tests and
 * unusual installs where uv's bin directory differs).
 */
export declare function getUvToolBinDirectory(uvCommand?: string): string | undefined;
/**
 * Directories searched for Graphify executables, in priority order:
 * 1. PATH entries
 * 2. `~/.local/bin` (Windows `.exe` launchers land here; often absent from the DSH host PATH)
 * 3. uv's tool bin directory (`uv tool dir --bin`), best-effort
 */
export declare function getGraphifyBinDirectories(): string[];
/**
 * Finds an executable on PATH, in `~/.local/bin`, or in uv's tool bin directory.
 * On Windows PATHEXT extensions are honored case-insensitively.
 */
export declare function findCommand(cmd: string): string | undefined;
/** Package spec installed by `autoProvision` / recommended in remediation text. */
export declare function getGraphifyProvisionSpec(config: Config): string;
export interface AutoProvisionDeps {
    logger?: RuntimeLogger;
    /** Injectable spawn for tests (defaults to `child_process.spawn`). */
    spawn?: typeof spawn;
    /** Injectable uv lookup (defaults to `findCommand('uv')`). */
    findUv?: () => string | undefined;
    /** Injectable runtime probe (defaults to `resolveGraphifyRuntime(config)`). */
    resolveRuntime?: () => RuntimeResolution;
    env?: NodeJS.ProcessEnv;
}
export interface AutoProvisionDecision {
    readonly needed: boolean;
    readonly reason: string;
    readonly uvCommand?: string;
}
export interface AutoProvisionResult {
    readonly started: boolean;
    readonly reason?: string;
    readonly command?: string;
    readonly args?: readonly string[];
    readonly spec?: string;
}
/**
 * Decides whether `autoProvision` should install the Graphify runtime: enabled,
 * no explicit MCP `command` override, no installed runtime (graphify-mcp or the
 * installed Python module), and `uv` is available. Fail-open and pure.
 */
export declare function evaluateAutoProvision(config: Config, deps?: AutoProvisionDeps): AutoProvisionDecision;
/**
 * Starts the one-shot background `uv tool install "graphifyy[mcp]==<version>"`
 * when {@link evaluateAutoProvision} says it is needed. Never throws, never
 * blocks plugin startup, and only logs the outcome. Returns immediately.
 */
export declare function startAutoProvision(config: Config, deps?: AutoProvisionDeps): AutoProvisionResult;
/**
 * Gracefully terminates a child process using SIGTERM, escalating to SIGKILL
 * after a grace period if the process has not yet exited.
 * Resolves when the child process has confirmed closed/exited, or immediately
 * if the process is already dead.
 */
export declare function terminateChildProcess(child: ChildProcess, graceMs?: number): Promise<void>;
