import type { Context } from '@deepseek-ai/cordis';
import type { Config } from './config.ts';
import type { ProjectResolver } from './project-resolver.ts';
import type { ToolDefinition } from './types.ts';
export interface CliToolsDeps {
    config: Config;
    resolver: ProjectResolver;
    logger?: {
        debug?(...args: unknown[]): void;
        info?(...args: unknown[]): void;
        warn?(...args: unknown[]): void;
    };
}
/** Canonical output value for all CLI-backed tools (mirrors the baseline GraphifyToolOutput). */
export interface CliToolOutput {
    text: string;
    isError?: boolean;
}
/**
 * Creates the CLI-backed Graphify tool definitions (full surface: build, export, lookup, advanced).
 * `registerCliTools` filters this list down to `graphify_build` in compact tool mode.
 */
export declare function createCliToolDefinitions(deps: CliToolsDeps): ToolDefinition[];
/**
 * Registers the CLI-backed tools on `ctx.tools`. Compact tool mode registers only
 * `graphify_build`; full mode registers all four. Returns a disposer that unregisters them.
 * Fails softly (no throw) when `ctx.tools` is unavailable.
 */
export declare function registerCliTools(ctx: Context, deps: CliToolsDeps): () => void;
