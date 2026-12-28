import type { Context } from '@deepseek-ai/cordis';
import { Config } from './config.ts';
export declare const name = "dsh-graphify-workbench";
export declare const inject: string[];
export { Config, validateConfig } from './config.ts';
export * from './types.ts';
export { detectGraph } from './detector.ts';
export { GraphifyMcpClient } from './client.ts';
export { createGraphifyToolDefinitions, registerGraphifyTools, getPrefixedToolName, isPathContained, validateProjectPathAccess, } from './tools.ts';
export { createGraphifyPromptSection, registerGraphifyPrompt, extractPromptCwd } from './prompt.ts';
export { registerGraphifyCommand, parseGraphifyAction, parseGraphifyCommand, ALLOWED_GRAPHIFY_FLAGS, } from './commands.ts';
export { resolveGraphifyCommand, resolveGraphifyCliCommand, resolveGraphifyRuntime, resolveGraphifyCliRuntime, getRuntimeInfo, DEFAULT_GRAPHIFY_VERSION, startAutoProvision, evaluateAutoProvision, getGraphifyProvisionSpec, getGraphifyHomeDir, getGraphifyBinDirectories, getUvToolBinDirectory, parseUvToolBinDirOutput, } from './server-process.ts';
export { ProjectResolver } from './project-resolver.ts';
export { checkGraphFreshness, ProjectUpdateCoalescer, writeGraphifyIndexMetadata, readGraphifyIndexMetadata, INDEX_METADATA_FILENAME, } from './freshness.ts';
export { collectGraphifyStatus, formatGraphifyStatus } from './status.ts';
export { toLosslessJson } from './lossless-json.ts';
export { getPackageVersion } from './version.ts';
export { registerCliTools } from './cli-tools.ts';
export { registerGraphifyGuard } from './guard.ts';
export { registerAutoIndex } from './auto-index.ts';
export { registerGraphifySkill } from './skill-provider.ts';
export { registerGraphifyWebRoutes } from './web-routes.ts';
export { BuildJobManager, scopeAiFromConfig, BUILD_JOB_FILENAME, BUILD_LOG_FILENAME, MAX_JOB_LOG_CHARS, } from './build-jobs.ts';
export type { BuildJobDeps, BuildJobMode, BuildJobStatus, BuildJobView } from './build-jobs.ts';
export { createHostLlmText } from './host-llm.ts';
export type { HostLlmText, HostLlmTextRequest } from './host-llm.ts';
export { planWorkspaceScope, applyScopePlan, formatScopeSummary, SCOPE_PLAN_FILENAME, SCOPE_BLOCK_START, SCOPE_BLOCK_END, } from './scope.ts';
export type { ScopeAiOptions, ScopeDecision, ScopeDirStats, ScopePlan, ScopePlanOptions, ScopeReason, ScopeLogger, } from './scope.ts';
/**
 * DeepSeek Harness Graphify Workbench Plugin (DSH 0.4.0-rc.1).
 *
 * Wires the native Graphify MCP tools, CLI-backed tools, `/graphify` command,
 * graph-gated prompt guidance, pre-tool guard, optional auto-index watcher,
 * on-demand skill, optional web workbench routes, project resolution, freshness
 * monitoring and runtime provisioning into the DeepSeek Harness runtime.
 */
export declare function apply(ctx: Context, config?: Config): void;
