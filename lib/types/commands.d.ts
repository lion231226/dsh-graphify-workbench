import type { Context } from '@deepseek-ai/cordis';
import type { Config } from './config.ts';
import { GraphifyMcpClient, type ClientLogger } from './client.ts';
import { ProjectResolver } from './project-resolver.ts';
export interface CommandInvocation {
    commandId?: unknown;
    agent: {
        readonly session: {
            readonly header: {
                readonly cwd?: string;
            };
        };
    };
    rawInput: string;
    attachments?: readonly unknown[];
    signal: AbortSignal;
}
export type CommandResult = {
    kind: 'success';
    text?: string;
    sourceEventSeq?: number;
} | {
    kind: 'error';
    text: string;
};
export interface CommandDefinition {
    name: string;
    description: string;
    /** DSH 0.4.0-rc.1 `CommandInputDescriptor`: free-form hint and optional attachment admission. */
    input?: {
        hint: string;
        attachments?: boolean;
    };
    recordInput?: boolean;
    handler: (invocation: CommandInvocation) => CommandResult | Promise<CommandResult>;
}
/** Parsed Graphify build/update request supported by the direct DSH command surface. */
export interface GraphifyCommandRequest {
    readonly operation: 'build' | 'update';
    readonly projectRoot: string;
    readonly flags: readonly string[];
}
/** One parsed `/graphify` invocation. Build/update/full/status run in the host; everything else goes to the CLI. */
export type GraphifyAction = {
    readonly kind: 'build';
    readonly projectRoot: string;
    readonly flags: string[];
} | {
    readonly kind: 'update';
    readonly projectRoot: string;
    readonly flags: string[];
} | {
    readonly kind: 'full';
    readonly projectRoot: string;
    readonly flags: string[];
} | {
    readonly kind: 'status';
    readonly projectRoot: string;
} | {
    readonly kind: 'delegate';
    readonly input: string;
    readonly projectRoot: string;
};
/** Optional collaborators injected by the plugin host (tests may omit them). */
export interface GraphifyCommandOptions {
    resolver?: ProjectResolver;
    client?: GraphifyMcpClient;
    logger?: ClientLogger;
}
declare module '@deepseek-ai/cordis' {
    interface Context {
        commands: {
            register: (def: CommandDefinition) => () => void;
            [key: string]: unknown;
        };
    }
}
/**
 * Every flag the host-side `/graphify` grammar understands. The valid set is
 * per-subcommand: `update` accepts only `--force` and `--no-cluster` (matching
 * upstream `graphify update`), while `build`/`full` additionally accept
 * `--code-only`. Export mirrors the previous public surface.
 */
export declare const ALLOWED_GRAPHIFY_FLAGS: readonly ["--force", "--no-cluster", "--code-only"];
/**
 * Parses any `/graphify` input into a host action. Host-owned actions are
 * `build [code|update|full]`, `update`, `full`, and `status`; all other
 * subcommands (`export`, `query`, `path`, `explain`, `affected`, `god`,
 * `lookup`, `adv`, `help`, ...) are delegated verbatim to the Graphify CLI by
 * `runGraphifyCliCommand`.
 *
 * `/graphify build` and `/graphify build code` are **AST-only** builds
 * (handled as `graphify update`). `/graphify full` / `/graphify build full`
 * run semantic extraction. `/graphify build --code-only` is the extract-based
 * full scan that skips semantic sources; it deliberately records no
 * full-corpus freshness baseline.
 */
export declare function parseGraphifyAction(rawInput: string, projectRoot: string): GraphifyAction;
/**
 * Parses `/graphify [build|update] [path] [flags]` against the receiving
 * Session's project root. Kept for build/update callers; other subcommands are
 * routed through {@link parseGraphifyAction} / `runGraphifyCliCommand`.
 */
export declare function parseGraphifyCommand(rawInput: string, projectRoot: string): GraphifyCommandRequest;
/**
 * Registers the `/graphify` host command: `status`, `build [code|update|full]`, `update`,
 * and `full` are handled in the host (freshness metadata included); every other
 * subcommand is delegated to the Graphify CLI via `runGraphifyCliCommand`.
 */
export declare function registerGraphifyCommand(ctx: Context, config: Config, defaultProjectRoot: string, options?: GraphifyCommandOptions): () => void;
