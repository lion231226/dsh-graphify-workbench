import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Context } from '@deepseek-ai/cordis';
import type { Config } from './config.ts';
import type { ProjectResolver } from './project-resolver.ts';
import { BuildJobManager } from './build-jobs.ts';
import { type ScopePlan, type ScopePlanOptions } from './scope.ts';
import { type HostLlmText } from './host-llm.ts';
/** Build/export operations; defaults to the real CLI operations from `cli-ops.ts`. */
export interface WebRoutesOps {
    build?: (config: Config, request: {
        mode: BuildMode;
        projectRoot: string;
        signal?: AbortSignal;
    }) => Promise<{
        ok: boolean;
        text: string;
        exitCode: number | null;
    }>;
    export?: (config: Config, request: {
        format: string;
        projectRoot: string;
        signal?: AbortSignal;
    }) => Promise<{
        ok: boolean;
        text: string;
        exitCode: number | null;
    }>;
}
export interface WebRoutesDeps {
    config: Config;
    resolver: ProjectResolver;
    logger?: {
        debug?(...args: unknown[]): void;
        info?(...args: unknown[]): void;
        warn?(...args: unknown[]): void;
    };
    /** Optional test seam for the CLI operations; production omits it and uses cli-ops.ts directly. */
    ops?: WebRoutesOps;
    /** Optional background job manager (production creates one at registration; tests may inject). */
    jobs?: BuildJobManager;
    /** Optional test seams for automatic workspace scope analysis. */
    scopeOps?: {
        plan?: (root: string, options?: ScopePlanOptions) => Promise<ScopePlan>;
        apply?: (root: string, plan: ScopePlan) => Promise<{
            changed: boolean;
        }>;
    };
    /** Optional DSH host model adapter for AI scope review (production sets it lazily from ctx). */
    hostLlm?: HostLlmText;
}
/** Prefix under which every route of this plugin is mounted. */
export declare const WEB_ROUTE_PREFIX = "/graphify-workbench";
/** Read caps enforced by the routes (bytes). */
export declare const WEB_LIMITS: {
    readonly reportBytes: number;
    readonly htmlBytes: number;
    readonly graphBytes: number;
    readonly analysisBytes: number;
    readonly bodyBytes: number;
};
/** Export formats accepted by POST /api/export. */
export declare const EXPORT_FORMATS: readonly ["wiki", "html", "svg", "graphml", "obsidian", "callflow-html", "neo4j", "falkordb"];
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
/** Build modes accepted by POST /api/build. */
export declare const BUILD_MODES: readonly ["code", "update", "full"];
export type BuildMode = (typeof BUILD_MODES)[number];
/** One workspace/project option the page may target. */
export interface WorkspaceOption {
    id: string | null;
    title: string;
    path: string;
}
/**
 * Dispatch one `/graphify-workbench/**` request.
 * Exported for tests; the registered handler calls it with the plugin context.
 */
export declare function handleGraphifyWebRequest(ctx: Context, deps: WebRoutesDeps, req: IncomingMessage, res: ServerResponse): Promise<void>;
/**
 * Register the workbench's HTTP surface on `ctx.webServer`.
 *
 * Returns a disposer. When the context exposes `ctx.effect`, the route is also
 * owned by an effect so plugin disposal (or the returned disposer) removes it;
 * disposing twice is harmless. Missing or failing webServer never throws.
 */
export declare function registerGraphifyWebRoutes(ctx: Context, deps: WebRoutesDeps): () => void;
