import type { Context } from '@deepseek-ai/cordis';
import type { PromptSection, DetectedGraph, ResolvedProject } from './types.ts';
import type { Config } from './config.ts';
import { ProjectResolver } from './project-resolver.ts';
/**
 * Extracts the session working directory from a DSH 0.4.0-rc.1 assembly context
 * (`{ session: { header: { cwd } } }`), tolerating direct `cwd` and legacy
 * `agent.session.header.cwd` shapes used by tests and older callers.
 */
export declare function extractPromptCwd(context: unknown): string | undefined;
/**
 * Creates the Graphify decision-policy prompt section for coding agents.
 *
 * The section is dynamic and graph-gated: its `text(context)` resolves the
 * session project from the assembly context (or config `cwd`) through the
 * {@link ProjectResolver} and returns `''` unless a graph exists there, so
 * projects without a graph receive zero prompt injection.
 *
 * Text reflects the configured tool prefix (default `graphify_`) and
 * compact/full tool mode, and names the real model-facing tools including the
 * CLI-backed `graphify_build` / `graphify_export` / `graphify_lookup` /
 * `graphify_advanced` surface.
 */
export declare function createGraphifyPromptSection(_detectedGraph?: DetectedGraph | ResolvedProject | null, config?: Config, customResolver?: ProjectResolver): PromptSection;
/**
 * Registers the Graphify prompt section on ctx.systemPrompt if available.
 */
export declare function registerGraphifyPrompt(ctx: Context, detectedGraph?: DetectedGraph | ResolvedProject | null, config?: Config, resolver?: ProjectResolver): () => void;
