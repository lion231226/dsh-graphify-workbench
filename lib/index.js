import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Config, validateConfig } from "./config.js";
import { resolveGraphifyRuntime, startAutoProvision, } from "./server-process.js";
import { GraphifyMcpClient } from "./client.js";
import { registerGraphifyTools } from "./tools.js";
import { registerGraphifyPrompt } from "./prompt.js";
import { registerGraphifyCommand } from "./commands.js";
import { ProjectResolver } from "./project-resolver.js";
import { registerCliTools } from "./cli-tools.js";
import { registerGraphifyGuard } from "./guard.js";
import { registerAutoIndex, resolveAutoIndexSettings } from "./auto-index.js";
import { registerGraphifySkill } from "./skill-provider.js";
import { registerGraphifyWebRoutes } from "./web-routes.js";
import { BuildJobManager, scopeAiFromConfig } from "./build-jobs.js";
import { createHostLlmText } from "./host-llm.js";
const moduleDir = path.dirname(fileURLToPath(import.meta.url));
/** Package root: `..` from `src/` (tests) or `lib/` (built). Holds `skills/`. */
const packageRoot = path.resolve(moduleDir, '..');
export const name = 'dsh-graphify-workbench';
export const inject = ['tools', 'systemPrompt'];
export { Config, validateConfig } from "./config.js";
export * from "./types.js";
export { detectGraph } from "./detector.js";
export { GraphifyMcpClient } from "./client.js";
export { createGraphifyToolDefinitions, registerGraphifyTools, getPrefixedToolName, isPathContained, validateProjectPathAccess, } from "./tools.js";
export { createGraphifyPromptSection, registerGraphifyPrompt, extractPromptCwd } from "./prompt.js";
export { registerGraphifyCommand, parseGraphifyAction, parseGraphifyCommand, ALLOWED_GRAPHIFY_FLAGS, } from "./commands.js";
export { resolveGraphifyCommand, resolveGraphifyCliCommand, resolveGraphifyRuntime, resolveGraphifyCliRuntime, getRuntimeInfo, DEFAULT_GRAPHIFY_VERSION, startAutoProvision, evaluateAutoProvision, getGraphifyProvisionSpec, getGraphifyHomeDir, getGraphifyBinDirectories, getUvToolBinDirectory, parseUvToolBinDirOutput, } from "./server-process.js";
export { ProjectResolver } from "./project-resolver.js";
export { checkGraphFreshness, ProjectUpdateCoalescer, writeGraphifyIndexMetadata, readGraphifyIndexMetadata, INDEX_METADATA_FILENAME, } from "./freshness.js";
export { collectGraphifyStatus, formatGraphifyStatus } from "./status.js";
export { toLosslessJson } from "./lossless-json.js";
export { getPackageVersion } from "./version.js";
export { registerCliTools } from "./cli-tools.js";
export { registerGraphifyGuard } from "./guard.js";
export { registerAutoIndex } from "./auto-index.js";
export { registerGraphifySkill } from "./skill-provider.js";
export { registerGraphifyWebRoutes } from "./web-routes.js";
export { BuildJobManager, scopeAiFromConfig, BUILD_JOB_FILENAME, BUILD_LOG_FILENAME, MAX_JOB_LOG_CHARS, } from "./build-jobs.js";
export { createHostLlmText } from "./host-llm.js";
export { planWorkspaceScope, applyScopePlan, formatScopeSummary, SCOPE_PLAN_FILENAME, SCOPE_BLOCK_START, SCOPE_BLOCK_END, } from "./scope.js";
/**
 * DeepSeek Harness Graphify Workbench Plugin (DSH 0.4.0-rc.1).
 *
 * Wires the native Graphify MCP tools, CLI-backed tools, `/graphify` command,
 * graph-gated prompt guidance, pre-tool guard, optional auto-index watcher,
 * on-demand skill, optional web workbench routes, project resolution, freshness
 * monitoring and runtime provisioning into the DeepSeek Harness runtime.
 */
export function apply(ctx, config) {
    const cfg = Config(config ?? {});
    validateConfig(cfg);
    const logger = typeof ctx.logger === 'function' ? ctx.logger('graphify') : undefined;
    const resolver = new ProjectResolver(cfg);
    const initialProject = resolver.resolve();
    const workingDir = initialProject.projectRoot;
    const autoIndexSettings = resolveAutoIndexSettings(cfg);
    const sharedJobs = cfg.web?.enabled !== false || autoIndexSettings.mode !== 'off'
        ? new BuildJobManager({
            config: cfg,
            logger,
            scopeEnabled: cfg.scope?.enabled !== false,
            scopeAi: scopeAiFromConfig(cfg, createHostLlmText(ctx)),
        })
        : undefined;
    const client = new GraphifyMcpClient({
        resolveRuntime: () => resolveGraphifyRuntime(cfg, initialProject.graphJsonPath || undefined),
        cwd: workingDir,
        timeoutMs: cfg.timeoutMs,
        reconnect: cfg.reconnect,
        logger,
    });
    // Background, fail-open runtime provisioning: never blocks mount, no-op unless
    // `autoProvision: true`. Failures are logged and never thrown.
    try {
        startAutoProvision(cfg, { logger });
    }
    catch (error) {
        try {
            logger?.debug?.('[dsh-graphify] auto-provision skipped after unexpected error', error);
        }
        catch {
            // Logging must never break plugin mount.
        }
    }
    ctx.effect(() => {
        try {
            logger?.debug?.(`[dsh-graphify] Mounting plugin with toolMode: ${cfg.toolMode}, freshness: ${cfg.freshness.mode}, guard: ${cfg.guard.mode}, prefix: "${cfg.toolPrefix}"`);
        }
        catch {
            // Logging must never break plugin mount.
        }
        const disposers = [];
        const track = (register) => {
            try {
                const dispose = register();
                if (typeof dispose === 'function')
                    disposers.push(dispose);
            }
            catch (error) {
                try {
                    logger?.warn?.('[dsh-graphify] A plugin surface failed to register; continuing with the rest', error);
                }
                catch {
                    // ignore
                }
            }
        };
        if (cfg.enablePromptSection) {
            track(() => registerGraphifyPrompt(ctx, initialProject.hasGraph ? initialProject : null, cfg, resolver));
        }
        track(() => registerGraphifyTools(ctx, client, cfg, initialProject.hasGraph ? initialProject : null, resolver));
        track(() => registerCliTools(ctx, { config: cfg, resolver, logger }));
        track(() => registerGraphifyGuard(ctx, { config: cfg, resolver, logger }));
        track(() => registerAutoIndex(ctx, { config: cfg, resolver, logger, jobs: sharedJobs }));
        return async () => {
            for (const dispose of disposers.splice(0).reverse()) {
                try {
                    dispose();
                }
                catch {
                    // Ignore unregister errors during disposal.
                }
            }
            try {
                resolver.invalidate();
            }
            catch {
                // Ignore.
            }
            try {
                await client.dispose();
            }
            catch {
                // Ignore disposal errors.
            }
            try {
                sharedJobs?.dispose();
            }
            catch {
                // Ignore disposal errors.
            }
        };
    });
    ctx.inject(['commands'], (cmdCtx) => {
        cmdCtx.effect(() => {
            let unregister;
            try {
                unregister = registerGraphifyCommand(cmdCtx, cfg, workingDir, { resolver, client, logger });
            }
            catch (error) {
                try {
                    logger?.warn?.('[dsh-graphify] Failed to register the /graphify command', error);
                }
                catch {
                    // ignore
                }
            }
            return () => {
                try {
                    unregister?.();
                }
                catch {
                    // Ignore.
                }
            };
        });
    });
    // Optional on-demand `graphify` skill (DSH skills service may be absent in tests / minimal hosts).
    ctx.inject(['skills'], (skillCtx) => {
        skillCtx.effect(() => {
            let dispose;
            try {
                dispose = registerGraphifySkill(skillCtx, { skillDir: path.join(packageRoot, 'skills') });
            }
            catch (error) {
                try {
                    logger?.warn?.('[dsh-graphify] Failed to register the graphify skill', error);
                }
                catch {
                    // ignore
                }
            }
            return () => {
                try {
                    dispose?.();
                }
                catch {
                    // Ignore.
                }
            };
        });
    });
    // Optional web workbench routes (only when enabled and a webServer is present).
    if (cfg.web?.enabled !== false) {
        ctx.inject(['webServer'], (webCtx) => {
            webCtx.effect(() => {
                let dispose;
                try {
                    dispose = registerGraphifyWebRoutes(webCtx, { config: cfg, resolver, logger, jobs: sharedJobs });
                }
                catch (error) {
                    try {
                        logger?.warn?.('[dsh-graphify] Failed to register workbench web routes', error);
                    }
                    catch {
                        // ignore
                    }
                }
                return () => {
                    try {
                        dispose?.();
                    }
                    catch {
                        // Ignore.
                    }
                };
            });
        });
    }
}
