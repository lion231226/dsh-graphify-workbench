/**
 * Direct Graphify CLI operations for DeepSeek Harness.
 *
 * Design rules:
 * - Never shell-interpolate: every child is spawned as `spawn(command, argv)` with `shell: false`.
 * - Resolve the runtime in a fixed order: custom `cliCommand`/`cliArgs`, then an installed
 *   `graphify` executable on PATH or in `~/.local/bin`, then `uv run --with graphifyy==<version> graphify`.
 * - Serialize runs per canonical project root so two builds never race on `graphify-out/`.
 * - Allowlist every flag and action; path-valued arguments must stay inside the project root
 *   (only `clone-repo` may use graphify's own `~/.graphify/repos` cache when `out` is omitted).
 * - Failures are returned as structured `{ ok: false, text, exitCode }` values; they are never thrown.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { INDEX_METADATA_FILENAME, getChangedSourceInventory, isSafeChange, performPostUpdateValidation, readGraphifyIndexMetadata, writeGraphifyIndexMetadata, } from "./freshness.js";
/**
 * Advances the plugin's freshness baseline after a successful build.
 *
 * `full` (extract) covers semantic sources, so its baseline always advances,
 * except `--code-only` full scans: those skip semantic sources, so any prior
 * baseline is removed and no new full-corpus baseline is written.
 * Code-only builds advance it only when the source changes relative to a prior
 * trustworthy baseline are all proven code files; otherwise a doc/config change
 * stays visible as stale instead of being masked by a code update. Missing or
 * incomplete metadata is replaced by a fresh baseline. Best-effort only.
 */
function recordBuildFreshness(projectRoot, mode, flags = []) {
    try {
        const graphJson = path.join(projectRoot, 'graphify-out', 'graph.json');
        if (!fs.existsSync(graphJson))
            return;
        if (flags.includes('--code-only')) {
            try {
                fs.rmSync(path.join(path.dirname(graphJson), INDEX_METADATA_FILENAME), { force: true });
            }
            catch {
                // Removing a stale baseline is best-effort.
            }
            return;
        }
        if (mode !== 'full') {
            const prior = readGraphifyIndexMetadata(projectRoot, graphJson);
            const trustworthy = prior !== null &&
                prior.version === 3 &&
                prior.git !== undefined &&
                prior.git.baselineComplete === true &&
                prior.git.indexedPaths !== undefined;
            if (trustworthy) {
                const inventory = getChangedSourceInventory(projectRoot, prior, graphJson);
                if (!inventory.complete)
                    return;
                if (inventory.files.some((change) => !isSafeChange(change)))
                    return;
            }
        }
        if (!performPostUpdateValidation(projectRoot, graphJson))
            return;
        writeGraphifyIndexMetadata(projectRoot, graphJson);
    }
    catch {
        // Freshness metadata is best-effort and must never fail a completed build.
    }
}
/** Pinned Graphify CLI version used for uv fallback and remediation text (frozen contract: 0.9.133). */
export const PINNED_GRAPHIFY_VERSION = '0.9.133';
export const BUILD_MODES = ['code', 'update', 'full'];
export const EXPORT_FORMATS = ['html', 'svg', 'graphml', 'obsidian', 'wiki', 'callflow-html', 'neo4j', 'falkordb'];
/**
 * Upstream SVG export runs a networkx spring layout over every node without a
 * node-limit flag. The 39k-node whole-workspace graph did not finish in 4+
 * minutes, so skip it up front and point at the bounded export formats.
 */
export const SVG_EXPORT_MAX_NODES = 5000;
export const LOOKUP_ACTIONS = ['def', 'callers', 'callees', 'chain', 'importers', 'tests', 'outline'];
export const ADVANCED_ACTIONS = [
    'cluster',
    'label',
    'tree',
    'reflect',
    'save-result',
    'merge-graphs',
    'global-add',
    'global-list',
    'global-remove',
    'global-path',
    'hook-status',
    'hook-install',
    'hook-uninstall',
    'add-url',
    'clone-repo',
    'prs',
    'benchmark',
    'check-update',
    'diagnose',
    'provider-list',
    'provider-show',
    'provider-add',
    'provider-remove',
    'section',
    'cycles',
];
export const DEFAULT_CLI_TIMEOUT_MS = 60_000;
export const UPDATE_TIMEOUT_MS = 180_000;
export const FULL_TIMEOUT_MS = 900_000;
export const EXPORT_TIMEOUT_MS = 180_000;
export const ADVANCED_TIMEOUT_MS = 600_000;
const MAX_STREAM_CHARS = 120_000;
const MAX_QUESTION_CHARS = 4_000;
const MAX_ANSWER_CHARS = 50_000;
const MAX_OPERAND_CHARS = 500;
const MAX_NODE_LABELS = 50;
const BACKEND_PATTERN = /^[a-z][a-z0-9-]{0,40}$/;
const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,119}$/;
const TAG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const PROVIDER_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,40}$/;
const ENV_KEY_PATTERN = /^[A-Z][A-Z0-9_]{1,63}$/;
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const BRANCH_PATTERN = /^[A-Za-z0-9._/-]{1,120}$/;
const GITHUB_SSH_PATTERN = /^(?:git@github\.com:|ssh:\/\/git@github\.com\/)[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+(?:\.git)?\/?$/;
const CONTEXT_PATTERN = /^[A-Za-z0-9_:.-]{1,80}$/;
const RELATION_PATTERN = /^[A-Za-z0-9_:-]{1,60}$/;
const USAGE_TEXT = 'Graphify subcommands: export <format> | query "<q>" | path <a> <b> | explain <node> | affected <node> | god | cycles | section <heading> | prs | tree | reflect | cluster | label | lookup <def|callers|callees|chain|importers|tests|outline> (or the terse action directly) | hook <status|install|uninstall> | adv <action> | benchmark | diagnose multigraph. Build/update are handled by the host `/graphify` command (`/graphify build [full]`, `/graphify update`); status by `/graphify status`.';
function fail(error) {
    return { ok: false, error };
}
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
function positiveNumber(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}
function parseStrictInt(value) {
    if (typeof value === 'number')
        return Number.isInteger(value) && Number.isFinite(value) ? value : null;
    if (typeof value !== 'string')
        return null;
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed))
        return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) ? parsed : null;
}
function parseStrictNumber(value) {
    if (typeof value === 'number')
        return Number.isFinite(value) ? value : null;
    if (typeof value !== 'string')
        return null;
    const trimmed = value.trim();
    if (!trimmed)
        return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
}
function checkString(value, field, rules = {}) {
    if (typeof value !== 'string')
        return fail(`"${field}" must be a string.`);
    if (value.includes('\0'))
        return fail(`"${field}" must not contain NUL bytes.`);
    if (rules.singleLine) {
        if (/[\r\n]/.test(value))
            return fail(`"${field}" must be a single line of text.`);
        if (/[\u0000-\u001f\u007f]/.test(value))
            return fail(`"${field}" must not contain control characters.`);
    }
    else if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
        return fail(`"${field}" must not contain control characters.`);
    }
    const min = rules.min ?? 1;
    const max = rules.max ?? MAX_ANSWER_CHARS;
    if (value.trim().length < min)
        return fail(`"${field}" is required.`);
    if (value.length > max)
        return fail(`"${field}" must be at most ${max} characters.`);
    if (rules.noLeadingDash && value.trim().startsWith('-'))
        return fail(`"${field}" must not start with "-".`);
    if (rules.pattern && !rules.pattern.test(value)) {
        return fail(rules.patternHint ?? `"${field}" has an invalid value: "${value}".`);
    }
    return { ok: true, value };
}
function checkOptionalString(value, field, rules = {}) {
    if (value === undefined || value === null)
        return { ok: true };
    return checkString(value, field, rules);
}
function checkBoolean(value, field) {
    if (value === undefined || value === null)
        return { ok: true };
    if (typeof value !== 'boolean')
        return fail(`"${field}" must be a boolean.`);
    return { ok: true, value };
}
function checkInt(value, field, min, max) {
    if (value === undefined || value === null)
        return { ok: true };
    const parsed = parseStrictInt(value);
    if (parsed === null || parsed < min || parsed > max) {
        return fail(`"${field}" must be an integer from ${min} to ${max}; got "${String(value)}".`);
    }
    return { ok: true, value: parsed };
}
function checkNumber(value, field, min, max) {
    if (value === undefined || value === null)
        return { ok: true };
    const parsed = parseStrictNumber(value);
    if (parsed === null || parsed < min || parsed > max) {
        return fail(`"${field}" must be a number from ${min} to ${max}; got "${String(value)}".`);
    }
    return { ok: true, value: parsed };
}
function checkBranch(value, field) {
    const checked = checkString(value, field, { min: 1, max: 120, singleLine: true, noLeadingDash: true, pattern: BRANCH_PATTERN, patternHint: `"${field}" must be a branch name (letters, digits, ".", "_", "-", "/"); got "${String(value)}".` });
    if (!checked.ok)
        return checked;
    if (checked.value.includes('..'))
        return fail(`"${field}" must not contain "..".`);
    return checked;
}
/** Actionable remediation text, always containing the pinned install command. */
export function cliRemediation(config, custom = false) {
    const configured = typeof config?.graphifyVersion === 'string' ? config.graphifyVersion.trim() : '';
    const version = configured || PINNED_GRAPHIFY_VERSION;
    const lines = [];
    if (custom) {
        lines.push('Check `cliCommand` / `cliArgs` in cordis.yml (the configured Graphify CLI executable is missing or failed to start).');
    }
    lines.push('Install or repair the Graphify CLI with:');
    lines.push(`  uv tool install 'graphifyy[mcp]==${version}'`);
    lines.push('or point `cliCommand` in cordis.yml at an existing graphify executable.');
    return lines.join('\n');
}
function isPathLikeCommand(command) {
    return command.includes('/') || command.includes('\\') || command.startsWith('.') || /^[A-Za-z]:/.test(command);
}
function findExecutable(name, options) {
    const { env, platform, homeDir } = options;
    const delimiter = platform === 'win32' ? ';' : ':';
    const pathValue = env.PATH ?? env.Path ?? '';
    const dirs = [];
    for (const entry of pathValue.split(delimiter)) {
        const trimmed = entry.trim().replace(/^"(.*)"$/, '$1');
        if (trimmed)
            dirs.push(trimmed);
    }
    if (homeDir)
        dirs.push(path.join(homeDir, '.local', 'bin'));
    const seen = new Set();
    const candidates = platform === 'win32' ? [`${name}.exe`, name] : [name];
    for (const dir of dirs) {
        const key = platform === 'win32' ? dir.toLowerCase() : dir;
        if (seen.has(key))
            continue;
        seen.add(key);
        for (const candidate of candidates) {
            const full = path.join(dir, candidate);
            try {
                if (fs.statSync(full).isFile())
                    return full;
            }
            catch {
                // Not here; keep searching.
            }
        }
    }
    return undefined;
}
/**
 * Resolves the Graphify CLI executable.
 * Priority: `config.cliCommand` (+ `cliArgs`), installed `graphify` on PATH / `~/.local/bin`,
 * then `uv run --with graphifyy==<version> graphify`.
 */
export function resolveCliRuntime(config, options = {}) {
    const env = options.env ?? process.env;
    const platform = options.platform ?? process.platform;
    // Honour DSH_GRAPHIFY_HOME like server-process.ts does, so tests and custom
    // installs can point CLI discovery at an isolated home directory.
    const envHome = typeof env.DSH_GRAPHIFY_HOME === 'string' ? env.DSH_GRAPHIFY_HOME.trim() : '';
    const homeDir = options.homeDir ?? (envHome || os.homedir());
    const searchOptions = { env, platform, homeDir };
    const custom = typeof config?.cliCommand === 'string' ? config.cliCommand.trim() : '';
    if (custom) {
        if (isPathLikeCommand(custom) && !fs.existsSync(custom)) {
            return {
                available: false,
                command: custom,
                args: [],
                source: 'unavailable',
                reason: `Configured Graphify CLI command does not exist: "${custom}".`,
                remediation: cliRemediation(config, true),
            };
        }
        const prefix = Array.isArray(config.cliArgs) ? config.cliArgs.filter((arg) => typeof arg === 'string') : [];
        return { available: true, command: custom, args: [...prefix], source: 'custom' };
    }
    const installed = findExecutable('graphify', searchOptions);
    if (installed) {
        return { available: true, command: installed, args: [], source: 'installed' };
    }
    const uv = findExecutable('uv', searchOptions);
    if (uv) {
        const configured = typeof config?.graphifyVersion === 'string' ? config.graphifyVersion.trim() : '';
        const version = configured || PINNED_GRAPHIFY_VERSION;
        return {
            available: true,
            command: uv,
            args: ['run', '--with', `graphifyy==${version}`, 'graphify'],
            source: 'uv',
        };
    }
    return {
        available: false,
        command: '',
        args: [],
        source: 'unavailable',
        reason: 'Graphify is not installed: no `graphify` CLI on PATH or in ~/.local/bin, and `uv` is not available either.',
        remediation: cliRemediation(config, false),
    };
}
// ---------------------------------------------------------------------------
// Path containment
// ---------------------------------------------------------------------------
function canonicalizePathForContainment(target) {
    const resolved = path.resolve(target);
    const missing = [];
    let existing = resolved;
    for (let depth = 0; depth < 100; depth++) {
        try {
            const real = fs.realpathSync.native(existing);
            return missing.length > 0 ? path.join(real, ...missing.reverse()) : real;
        }
        catch {
            const parent = path.dirname(existing);
            if (parent === existing)
                return resolved;
            missing.push(path.basename(existing));
            existing = parent;
        }
    }
    return resolved;
}
/** Returns true when `childPath` is `parentDir` itself or lies inside it (symlinks resolved). */
export function isPathInside(parentDir, childPath) {
    try {
        const parent = canonicalizePathForContainment(parentDir);
        const child = canonicalizePathForContainment(childPath);
        const relative = path.relative(parent, child);
        return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
    }
    catch {
        return false;
    }
}
/** Resolves a path value relative to the project root and enforces containment inside it. */
export function resolvePathInsideProject(projectRoot, value, label) {
    if (typeof value !== 'string' || value.trim() === '')
        return fail(`${label} requires a non-empty path.`);
    if (value.includes('\0'))
        return fail(`${label} must not contain NUL bytes.`);
    const root = path.resolve(projectRoot);
    const resolved = path.resolve(root, value);
    if (!isPathInside(root, resolved)) {
        return fail(`${label} must stay inside the project root (${root}); got "${value}".`);
    }
    return { ok: true, path: resolved };
}
// ---------------------------------------------------------------------------
// Tokenizing and CLI flag parsing
// ---------------------------------------------------------------------------
/** Quote-aware tokenizer for `/graphify <subcommand...>` input. Never executes anything. */
export function tokenizeCliInput(input) {
    const tokens = [];
    let token = '';
    let quote;
    const source = typeof input === 'string' ? input.trim() : '';
    for (let index = 0; index < source.length; index++) {
        const character = source[index];
        if (character === '\\' && quote !== "'") {
            const next = source[index + 1];
            // Only treat backslash as an escape for characters that need it; keep Windows paths like C:\dir literal.
            if (next === undefined || !/[\s"'\\]/.test(next)) {
                token += '\\';
                continue;
            }
            token += next;
            index++;
            continue;
        }
        if (quote) {
            if (character === quote)
                quote = undefined;
            else
                token += character;
            continue;
        }
        if (character === '"' || character === "'") {
            quote = character;
            continue;
        }
        if (/\s/.test(character)) {
            if (token)
                tokens.push(token);
            token = '';
            continue;
        }
        token += character;
    }
    if (quote)
        return fail('Unfinished quote in the /graphify command.');
    if (token)
        tokens.push(token);
    return { ok: true, tokens };
}
function allowedList(spec) {
    const all = [...spec.bools, ...spec.values, ...(spec.multi ?? [])];
    return all.length > 0 ? all.join(', ') : '(none)';
}
/** Parses `--flag`, `--flag value` / `--flag=value`, and multi-value flags against an allowlist. */
function parseCommandArgs(tokens, spec, label) {
    const flags = [];
    const positionals = [];
    const boolSet = new Set(spec.bools);
    const valueSet = new Set(spec.values);
    const multiSet = new Set(spec.multi ?? []);
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index];
        if (token.startsWith('--')) {
            const equals = token.indexOf('=');
            const name = equals === -1 ? token : token.slice(0, equals);
            const inline = equals === -1 ? undefined : token.slice(equals + 1);
            if (boolSet.has(name)) {
                if (inline !== undefined)
                    return fail(`Option "${name}" does not take a value.`);
                flags.push({ name });
                continue;
            }
            if (valueSet.has(name)) {
                let value = inline;
                if (value === undefined) {
                    const next = tokens[index + 1];
                    if (next === undefined || next.startsWith('-'))
                        return fail(`Option "${name}" requires a value (for ${label}).`);
                    value = next;
                    index++;
                }
                if (value === '')
                    return fail(`Option "${name}" requires a non-empty value.`);
                flags.push({ name, value });
                continue;
            }
            if (multiSet.has(name)) {
                const values = [];
                if (inline !== undefined) {
                    if (inline === '')
                        return fail(`Option "${name}" requires at least one value.`);
                    values.push(inline);
                }
                else {
                    while (index + 1 < tokens.length && !tokens[index + 1].startsWith('-')) {
                        index++;
                        values.push(tokens[index]);
                    }
                }
                if (values.length === 0)
                    return fail(`Option "${name}" requires at least one value.`);
                flags.push({ name, values });
                continue;
            }
            return fail(`Unknown option "${name}" for ${label}. Allowed options: ${allowedList(spec)}.`);
        }
        if (token.startsWith('-') && token.length > 1) {
            return fail(`Unknown option "${token}" for ${label}. Allowed options: ${allowedList(spec)}.`);
        }
        positionals.push(token);
    }
    return { ok: true, flags, positionals };
}
/** Splits one flag string (`--flag` or `--flag=value`) from a tool's `flags` array. */
function splitFlagToken(raw) {
    if (typeof raw !== 'string')
        return fail('Every flag must be a string.');
    if (/[\0\r\n]/.test(raw))
        return fail('Flags must not contain NUL, CR, or LF characters.');
    const trimmed = raw.trim();
    if (!trimmed.startsWith('--'))
        return fail(`Invalid flag "${raw}": flags must start with "--" (use "--flag" or "--flag=value").`);
    const equals = trimmed.indexOf('=');
    const name = equals === -1 ? trimmed : trimmed.slice(0, equals);
    const value = equals === -1 ? undefined : trimmed.slice(equals + 1);
    if (!/^--[a-z][a-z0-9-]*$/.test(name))
        return fail(`Invalid flag name "${name}".`);
    if (value !== undefined && value === '')
        return fail(`Flag "${name}" requires a non-empty value.`);
    return { ok: true, name, value };
}
// ---------------------------------------------------------------------------
// Build flag allowlist
// ---------------------------------------------------------------------------
const UPDATE_BOOL_FLAGS = ['--force', '--no-cluster'];
const EXTRACT_BOOL_FLAGS = ['--force', '--no-cluster', '--code-only', '--no-gitignore', '--no-dedup'];
const EXTRACT_VALUE_FLAGS = {
    '--mode': { kind: 'mode' },
    '--backend': { kind: 'backend' },
    '--model': { kind: 'model' },
    '--max-workers': { kind: 'int', min: 1, max: 512 },
    '--token-budget': { kind: 'int', min: 1, max: 10_000_000 },
    '--max-concurrency': { kind: 'int', min: 1, max: 256 },
    '--api-timeout': { kind: 'number', min: 0.1, max: 3600 },
};
/** Validates and normalizes Graphify build flags against the per-mode allowlist. */
export function normalizeBuildFlags(mode, flags) {
    if (!BUILD_MODES.includes(mode)) {
        return fail(`Unknown build mode "${String(mode)}". Allowed: ${BUILD_MODES.join(', ')}.`);
    }
    const list = flags === undefined || flags === null ? [] : flags;
    if (!Array.isArray(list))
        return fail('"flags" must be an array of strings.');
    const tokens = [];
    if (mode !== 'full') {
        for (const raw of list) {
            const parsed = splitFlagToken(raw);
            if (!parsed.ok)
                return parsed;
            if (!UPDATE_BOOL_FLAGS.includes(parsed.name)) {
                return fail(`Flag "${parsed.name}" is not allowed for graphify update (build modes "code"/"update"). Allowed flags: ${UPDATE_BOOL_FLAGS.join(', ')}.`);
            }
            if (parsed.value !== undefined)
                return fail(`Flag "${parsed.name}" does not take a value.`);
            tokens.push(parsed.name);
        }
        return { ok: true, tokens };
    }
    for (const raw of list) {
        const parsed = splitFlagToken(raw);
        if (!parsed.ok)
            return parsed;
        if (EXTRACT_BOOL_FLAGS.includes(parsed.name)) {
            if (parsed.value !== undefined)
                return fail(`Flag "${parsed.name}" does not take a value.`);
            tokens.push(parsed.name);
            continue;
        }
        const def = EXTRACT_VALUE_FLAGS[parsed.name];
        if (!def) {
            return fail(`Flag "${parsed.name}" is not allowed for graphify extract (build mode "full"). Allowed flags: ${[...EXTRACT_BOOL_FLAGS, ...Object.keys(EXTRACT_VALUE_FLAGS)].join(', ')}.`);
        }
        if (parsed.value === undefined)
            return fail(`Flag "${parsed.name}" requires a value (use "${parsed.name}=<value>").`);
        const value = parsed.value;
        if (def.kind === 'mode') {
            if (value !== 'deep')
                return fail(`Flag "--mode" only supports "deep"; got "${value}".`);
            tokens.push('--mode', value);
        }
        else if (def.kind === 'backend') {
            if (!BACKEND_PATTERN.test(value))
                return fail(`Flag "--backend" must be a backend name (lowercase letters, digits, dashes); got "${value}".`);
            tokens.push('--backend', value);
        }
        else if (def.kind === 'model') {
            if (!MODEL_PATTERN.test(value))
                return fail(`Flag "--model" has an invalid model name: "${value}".`);
            tokens.push('--model', value);
        }
        else if (def.kind === 'int') {
            const n = parseStrictInt(value);
            if (n === null || n < (def.min ?? -Infinity) || n > (def.max ?? Infinity)) {
                return fail(`Flag "${parsed.name}" must be an integer from ${def.min} to ${def.max}; got "${value}".`);
            }
            tokens.push(parsed.name, String(n));
        }
        else {
            const n = parseStrictNumber(value);
            if (n === null || n < (def.min ?? -Infinity) || n > (def.max ?? Infinity)) {
                return fail(`Flag "${parsed.name}" must be a number from ${def.min} to ${def.max}; got "${value}".`);
            }
            tokens.push(parsed.name, String(n));
        }
    }
    return { ok: true, tokens };
}
export const EXPORT_FORMAT_FLAGS = {
    html: {
        bools: ['--no-viz', '--no-hulls'],
        values: {
            '--graph': { kind: 'path' },
            '--labels': { kind: 'path' },
            '--node-limit': { kind: 'int', min: 1, max: 1_000_000 },
        },
    },
    'callflow-html': {
        bools: [],
        values: {
            '--graph': { kind: 'path' },
            '--labels': { kind: 'path' },
            '--report': { kind: 'path' },
            '--sections': { kind: 'path' },
            '--output': { kind: 'path' },
            '--lang': { kind: 'lang' },
            '--max-sections': { kind: 'int', min: 1, max: 500 },
            '--diagram-scale': { kind: 'number', min: 0.1, max: 10 },
            '--max-diagram-nodes': { kind: 'int', min: 1, max: 500 },
            '--max-diagram-edges': { kind: 'int', min: 1, max: 1000 },
        },
    },
    obsidian: {
        bools: [],
        values: {
            '--graph': { kind: 'path' },
            '--labels': { kind: 'path' },
            '--dir': { kind: 'path' },
        },
    },
    wiki: {
        bools: [],
        values: {
            '--graph': { kind: 'path' },
            '--labels': { kind: 'path' },
        },
    },
    svg: {
        bools: [],
        values: {
            '--graph': { kind: 'path' },
            '--labels': { kind: 'path' },
        },
    },
    graphml: {
        bools: [],
        values: {
            '--graph': { kind: 'path' },
        },
    },
    neo4j: {
        bools: [],
        values: {
            '--graph': { kind: 'path' },
        },
    },
    falkordb: {
        bools: [],
        values: {
            '--graph': { kind: 'path' },
        },
    },
};
const BLOCKED_EXPORT_FLAGS = new Set(['--push', '--user', '--password']);
function buildExportArgs(root, formatRaw, parsedFlags) {
    const format = typeof formatRaw === 'string' ? formatRaw.trim().toLowerCase() : '';
    if (!EXPORT_FORMATS.includes(format)) {
        return fail(`Unsupported export format "${String(formatRaw ?? '')}". Allowed: ${EXPORT_FORMATS.join(', ')}.`);
    }
    const spec = EXPORT_FORMAT_FLAGS[format];
    const args = ['export', format];
    const seen = new Set();
    for (const flag of parsedFlags) {
        if (BLOCKED_EXPORT_FLAGS.has(flag.name)) {
            return fail(`Flag "${flag.name}" is blocked: remote database pushes and credentials are not exposed through this tool. Export writes local files inside the project (Cypher output for neo4j/falkordb); run graphify directly for --push.`);
        }
        if (seen.has(flag.name))
            return fail(`Flag "${flag.name}" was provided more than once.`);
        seen.add(flag.name);
        if (spec.bools.includes(flag.name)) {
            if (flag.value !== undefined)
                return fail(`Flag "${flag.name}" does not take a value.`);
            args.push(flag.name);
            continue;
        }
        const def = spec.values[flag.name];
        if (!def) {
            return fail(`Flag "${flag.name}" is not allowed for graphify export ${format}. Allowed flags: ${[...spec.bools, ...Object.keys(spec.values)].join(', ')}.`);
        }
        if (flag.value === undefined)
            return fail(`Flag "${flag.name}" requires a value.`);
        if (def.kind === 'path') {
            const resolved = resolvePathInsideProject(root, flag.value, `Flag "${flag.name}"`);
            if (!resolved.ok)
                return resolved;
            args.push(flag.name, resolved.path);
        }
        else if (def.kind === 'int') {
            const n = parseStrictInt(flag.value);
            if (n === null || n < (def.min ?? -Infinity) || n > (def.max ?? Infinity)) {
                return fail(`Flag "${flag.name}" must be an integer from ${def.min ?? '-inf'} to ${def.max ?? 'inf'}; got "${flag.value}".`);
            }
            args.push(flag.name, String(n));
        }
        else if (def.kind === 'number') {
            const n = parseStrictNumber(flag.value);
            if (n === null || n < (def.min ?? -Infinity) || n > (def.max ?? Infinity)) {
                return fail(`Flag "${flag.name}" must be a number from ${def.min ?? '-inf'} to ${def.max ?? 'inf'}; got "${flag.value}".`);
            }
            args.push(flag.name, String(n));
        }
        else {
            if (!/^(auto|[A-Za-z]{2,3}(?:-[A-Za-z]{2})?)$/.test(flag.value)) {
                return fail(`Flag "--lang" must be "auto" or a locale like "en" or "zh-CN"; got "${flag.value}".`);
            }
            args.push(flag.name, flag.value);
        }
    }
    return { ok: true, args };
}
/** Validates export format + flags and builds the `graphify export ...` argv (paths resolved inside the project). */
export function planExportArgs(projectRoot, format, flags) {
    const root = path.resolve(projectRoot || process.cwd());
    const list = flags === undefined || flags === null ? [] : flags;
    if (!Array.isArray(list))
        return fail('"flags" must be an array of strings.');
    const parsedFlags = [];
    for (const raw of list) {
        const parsed = splitFlagToken(raw);
        if (!parsed.ok)
            return parsed;
        parsedFlags.push({ name: parsed.name, value: parsed.value });
    }
    return buildExportArgs(root, format, parsedFlags);
}
// ---------------------------------------------------------------------------
// Terse lookup planning
// ---------------------------------------------------------------------------
export function planLookup(actionRaw, name, target, depth) {
    const action = typeof actionRaw === 'string' ? actionRaw.trim().toLowerCase() : '';
    if (!LOOKUP_ACTIONS.includes(action)) {
        return fail(`Unknown lookup action "${String(actionRaw ?? '')}". Allowed: ${LOOKUP_ACTIONS.join(', ')}.`);
    }
    const checkedName = checkString(name, 'name', { min: 1, max: MAX_OPERAND_CHARS, singleLine: true, noLeadingDash: true });
    if (!checkedName.ok)
        return checkedName;
    const args = [action, checkedName.value];
    if (action === 'chain') {
        if (target === undefined || target === null)
            return fail('Lookup action "chain" requires "target" (the destination name).');
        const checkedTarget = checkString(target, 'target', { min: 1, max: MAX_OPERAND_CHARS, singleLine: true, noLeadingDash: true });
        if (!checkedTarget.ok)
            return checkedTarget;
        if (depth !== undefined && depth !== null)
            return fail('"depth" is only valid for lookup action "callers".');
        args.push(checkedTarget.value);
        return { ok: true, args };
    }
    if (target !== undefined && target !== null)
        return fail('"target" is only valid for lookup action "chain".');
    if (depth !== undefined && depth !== null) {
        if (action !== 'callers')
            return fail('"depth" is only valid for lookup action "callers".');
        if (typeof depth !== 'number' || !Number.isInteger(depth) || depth < 1 || depth > 10) {
            return fail('"depth" for callers must be an integer from 1 to 10.');
        }
        args.push('--depth', String(depth));
    }
    return { ok: true, args };
}
function planLookupTokens(tokens, root) {
    const action = (tokens[0] ?? '').toLowerCase();
    if (!LOOKUP_ACTIONS.includes(action)) {
        return fail(`Usage: /graphify lookup <${LOOKUP_ACTIONS.join('|')}> <name> [target] [--depth N]. Unknown lookup action "${tokens[0] ?? ''}".`);
    }
    const parsed = parseCommandArgs(tokens.slice(1), { bools: [], values: ['--depth'] }, `lookup ${action}`);
    if (!parsed.ok)
        return parsed;
    const need = action === 'chain' ? 2 : 1;
    if (parsed.positionals.length !== need) {
        return fail(action === 'chain' ? 'Usage: /graphify lookup chain <from> <to>.' : `Usage: /graphify lookup ${action} <name>.`);
    }
    let depth;
    for (const flag of parsed.flags) {
        if (flag.name === '--depth') {
            const parsedDepth = parseStrictInt(flag.value);
            if (parsedDepth === null)
                return fail('Option "--depth" must be an integer.');
            depth = parsedDepth;
        }
    }
    const plan = planLookup(action, parsed.positionals[0], parsed.positionals[1], depth);
    if (!plan.ok)
        return plan;
    return { ok: true, operation: `lookup ${action}`, args: plan.args, cwd: root };
}
const ADV_CLI_SPECS = {
    cluster: {
        flags: {
            'no-viz': { field: 'noViz', kind: 'bool' },
            'no-label': { field: 'noLabel', kind: 'bool' },
            backend: { field: 'backend', kind: 'value' },
            'max-concurrency': { field: 'maxConcurrency', kind: 'int' },
            'batch-size': { field: 'batchSize', kind: 'int' },
        },
    },
    label: {
        flags: {
            'missing-only': { field: 'missingOnly', kind: 'bool' },
            'no-viz': { field: 'noViz', kind: 'bool' },
            backend: { field: 'backend', kind: 'value' },
            model: { field: 'model', kind: 'value' },
            'max-concurrency': { field: 'maxConcurrency', kind: 'int' },
            'batch-size': { field: 'batchSize', kind: 'int' },
        },
    },
    tree: {
        flags: {
            graph: { field: 'graph', kind: 'value' },
            output: { field: 'out', kind: 'value' },
            root: { field: 'root', kind: 'value' },
            'max-children': { field: 'maxChildren', kind: 'int' },
            'top-k-edges': { field: 'topKEdges', kind: 'int' },
            label: { field: 'label', kind: 'value' },
        },
    },
    reflect: {
        flags: {
            out: { field: 'out', kind: 'value' },
            'memory-dir': { field: 'memoryDir', kind: 'value' },
            graph: { field: 'graph', kind: 'value' },
            'half-life-days': { field: 'halfLifeDays', kind: 'number' },
            'min-corroboration': { field: 'minCorroboration', kind: 'int' },
            'if-stale': { field: 'ifStale', kind: 'bool' },
        },
    },
    'save-result': {
        flags: {
            question: { field: 'question', kind: 'value' },
            answer: { field: 'answer', kind: 'value' },
            type: { field: 'type', kind: 'value' },
            nodes: { field: 'nodes', kind: 'multi' },
            outcome: { field: 'outcome', kind: 'value' },
            correction: { field: 'correction', kind: 'value' },
            'memory-dir': { field: 'memoryDir', kind: 'value' },
        },
    },
    'merge-graphs': {
        flags: {
            out: { field: 'out', kind: 'value' },
            previous: { field: 'previous', kind: 'value' },
        },
        positionals: [{ field: 'graphs', kind: 'value', min: 2, max: Number.POSITIVE_INFINITY, list: true }],
    },
    'global-add': {
        flags: {
            as: { field: 'tag', kind: 'value' },
            tag: { field: 'tag', kind: 'value' },
        },
        positionals: [{ field: 'graph', kind: 'value', min: 1, max: 1 }],
    },
    'global-list': { flags: {} },
    'global-remove': {
        flags: {
            tag: { field: 'tag', kind: 'value' },
        },
        positionals: [{ field: 'tag', kind: 'value', min: 1, max: 1 }],
    },
    'global-path': { flags: {} },
    'hook-status': { flags: {} },
    'hook-install': { flags: {} },
    'hook-uninstall': { flags: {} },
    'add-url': {
        flags: {
            author: { field: 'author', kind: 'value' },
            contributor: { field: 'contributor', kind: 'value' },
            dir: { field: 'dir', kind: 'value' },
        },
        positionals: [{ field: 'url', kind: 'value', min: 1, max: 1 }],
    },
    'clone-repo': {
        flags: {
            branch: { field: 'branch', kind: 'value' },
            out: { field: 'out', kind: 'value' },
        },
        positionals: [{ field: 'url', kind: 'value', min: 1, max: 1 }],
    },
    prs: {
        flags: {
            base: { field: 'base', kind: 'value' },
            repo: { field: 'repo', kind: 'value' },
            graph: { field: 'graph', kind: 'value' },
            triage: { field: 'triage', kind: 'bool' },
            worktrees: { field: 'worktrees', kind: 'bool' },
            conflicts: { field: 'conflicts', kind: 'bool' },
            'wrong-base': { field: 'wrongBase', kind: 'bool' },
        },
        positionals: [{ field: 'pr', kind: 'int', min: 0, max: 1 }],
    },
    benchmark: {
        flags: {},
        positionals: [{ field: 'graph', kind: 'value', min: 0, max: 1 }],
    },
    'check-update': { flags: {} },
    diagnose: {
        flags: {
            graph: { field: 'graph', kind: 'value' },
            json: { field: 'json', kind: 'bool' },
            'max-examples': { field: 'maxExamples', kind: 'int' },
            directed: { field: 'directed', kind: 'bool' },
            undirected: { field: 'undirected', kind: 'bool' },
            'extract-path': { field: 'extractPath', kind: 'value' },
        },
    },
    'provider-list': { flags: {} },
    'provider-show': {
        flags: {},
        positionals: [{ field: 'provider', kind: 'value', min: 1, max: 1 }],
    },
    'provider-add': {
        flags: {
            'base-url': { field: 'baseUrl', kind: 'value' },
            'default-model': { field: 'defaultModel', kind: 'value' },
            'env-key': { field: 'envKey', kind: 'value' },
            'pricing-input': { field: 'pricingInput', kind: 'number' },
            'pricing-output': { field: 'pricingOutput', kind: 'number' },
        },
        positionals: [{ field: 'provider', kind: 'value', min: 1, max: 1 }],
    },
    'provider-remove': {
        flags: {},
        positionals: [{ field: 'provider', kind: 'value', min: 1, max: 1 }],
    },
    section: {
        flags: {
            'max-chars': { field: 'maxChars', kind: 'int' },
            graph: { field: 'graph', kind: 'value' },
        },
        positionals: [{ field: 'section', kind: 'value', min: 1, max: 1 }],
    },
    cycles: {
        flags: {
            'max-length': { field: 'maxLength', kind: 'int' },
            top: { field: 'top', kind: 'int' },
            json: { field: 'json', kind: 'bool' },
            graph: { field: 'graph', kind: 'value' },
        },
    },
};
function flagSpecFor(spec) {
    const bools = [];
    const values = [];
    const multi = [];
    for (const [name, def] of Object.entries(spec.flags)) {
        if (def.kind === 'bool')
            bools.push(`--${name}`);
        else if (def.kind === 'multi')
            multi.push(`--${name}`);
        else
            values.push(`--${name}`);
    }
    return { bools, values, multi };
}
function checkHttpUrl(value, field, options = {}) {
    const checked = checkString(value, field, { min: 1, max: 2048, singleLine: true, noLeadingDash: true });
    if (!checked.ok)
        return checked;
    const raw = checked.value;
    if (/\s/.test(raw))
        return fail(`"${field}" must not contain whitespace.`);
    if (options.githubOnly && GITHUB_SSH_PATTERN.test(raw)) {
        const repo = raw.replace(/^(?:git@github\.com:|ssh:\/\/git@github\.com\/)/, '').split('/')[1] ?? '';
        if (repo === '.' || repo === '..' || repo === '.git')
            return fail(`"${field}" must point at a GitHub repository.`);
        return { ok: true, value: raw };
    }
    let parsed;
    try {
        parsed = new URL(raw);
    }
    catch {
        return fail(`"${field}" must be a valid URL.`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
        return fail(`"${field}" must use http or https.`);
    if (parsed.username || parsed.password)
        return fail(`"${field}" must not embed credentials.`);
    if (options.githubOnly) {
        const host = parsed.hostname.toLowerCase();
        if (host !== 'github.com' && host !== 'www.github.com') {
            return fail(`"${field}" must be a github.com repository URL.`);
        }
        const segments = parsed.pathname.split('/').filter(Boolean);
        const owner = segments[0] ?? '';
        const repo = (segments[1] ?? '').replace(/\.git$/, '');
        if (segments.length !== 2 ||
            !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(owner) ||
            !/^[A-Za-z0-9._-]+$/.test(repo) ||
            repo === '.' ||
            repo === '..') {
            return fail(`"${field}" must be a GitHub URL like https://github.com/<owner>/<repo>.`);
        }
    }
    return { ok: true, value: raw };
}
/** Validates and plans one advanced action into Graphify CLI argv. All paths are contained. */
export function planAdvanced(projectRoot, options) {
    try {
        if (!options || typeof options !== 'object')
            return fail('Advanced action options must be an object.');
        const root = path.resolve(projectRoot || process.cwd());
        const o = options;
        const action = typeof o.action === 'string' ? o.action.trim().toLowerCase() : '';
        if (!ADVANCED_ACTIONS.includes(action)) {
            return fail(`Unknown advanced action "${String(o.action ?? '')}". Allowed: ${ADVANCED_ACTIONS.join(', ')}.`);
        }
        const inside = (field, label) => resolvePathInsideProject(root, o[field], label);
        switch (action) {
            case 'cluster': {
                const args = ['cluster-only', root];
                const noViz = checkBoolean(o.noViz, 'noViz');
                if (!noViz.ok)
                    return noViz;
                if (noViz.value)
                    args.push('--no-viz');
                const noLabel = checkBoolean(o.noLabel, 'noLabel');
                if (!noLabel.ok)
                    return noLabel;
                if (noLabel.value)
                    args.push('--no-label');
                const backend = checkOptionalString(o.backend, 'backend', { singleLine: true, pattern: BACKEND_PATTERN, patternHint: '"backend" must be a backend name (lowercase letters, digits, dashes).' });
                if (!backend.ok)
                    return backend;
                if (backend.value)
                    args.push('--backend', backend.value);
                const maxConcurrency = checkInt(o.maxConcurrency, 'maxConcurrency', 1, 64);
                if (!maxConcurrency.ok)
                    return maxConcurrency;
                if (maxConcurrency.value !== undefined)
                    args.push('--max-concurrency', String(maxConcurrency.value));
                const batchSize = checkInt(o.batchSize, 'batchSize', 1, 1000);
                if (!batchSize.ok)
                    return batchSize;
                if (batchSize.value !== undefined)
                    args.push('--batch-size', String(batchSize.value));
                return { ok: true, args };
            }
            case 'label': {
                const args = ['label', root];
                const missingOnly = checkBoolean(o.missingOnly, 'missingOnly');
                if (!missingOnly.ok)
                    return missingOnly;
                if (missingOnly.value)
                    args.push('--missing-only');
                const noViz = checkBoolean(o.noViz, 'noViz');
                if (!noViz.ok)
                    return noViz;
                if (noViz.value)
                    args.push('--no-viz');
                const backend = checkOptionalString(o.backend, 'backend', { singleLine: true, pattern: BACKEND_PATTERN, patternHint: '"backend" must be a backend name (lowercase letters, digits, dashes).' });
                if (!backend.ok)
                    return backend;
                if (backend.value)
                    args.push('--backend', backend.value);
                const model = checkOptionalString(o.model, 'model', { singleLine: true, pattern: MODEL_PATTERN, patternHint: '"model" has an invalid model name.' });
                if (!model.ok)
                    return model;
                if (model.value)
                    args.push('--model', model.value);
                const maxConcurrency = checkInt(o.maxConcurrency, 'maxConcurrency', 1, 64);
                if (!maxConcurrency.ok)
                    return maxConcurrency;
                if (maxConcurrency.value !== undefined)
                    args.push('--max-concurrency', String(maxConcurrency.value));
                const batchSize = checkInt(o.batchSize, 'batchSize', 1, 1000);
                if (!batchSize.ok)
                    return batchSize;
                if (batchSize.value !== undefined)
                    args.push('--batch-size', String(batchSize.value));
                return { ok: true, args };
            }
            case 'tree': {
                const args = ['tree'];
                if (o.graph !== undefined) {
                    const graph = inside('graph', 'graph');
                    if (!graph.ok)
                        return graph;
                    args.push('--graph', graph.path);
                }
                if (o.out !== undefined) {
                    const out = inside('out', 'out');
                    if (!out.ok)
                        return out;
                    args.push('--output', out.path);
                }
                if (o.root !== undefined) {
                    const treeRoot = inside('root', 'root');
                    if (!treeRoot.ok)
                        return treeRoot;
                    args.push('--root', treeRoot.path);
                }
                const maxChildren = checkInt(o.maxChildren, 'maxChildren', 1, 10_000);
                if (!maxChildren.ok)
                    return maxChildren;
                if (maxChildren.value !== undefined)
                    args.push('--max-children', String(maxChildren.value));
                const topK = checkInt(o.topKEdges, 'topKEdges', 0, 1000);
                if (!topK.ok)
                    return topK;
                if (topK.value !== undefined)
                    args.push('--top-k-edges', String(topK.value));
                const label = checkOptionalString(o.label, 'label', { max: 120, singleLine: true, noLeadingDash: true });
                if (!label.ok)
                    return label;
                if (label.value !== undefined)
                    args.push('--label', label.value);
                return { ok: true, args };
            }
            case 'reflect': {
                const args = ['reflect'];
                if (o.out !== undefined) {
                    const out = inside('out', 'out');
                    if (!out.ok)
                        return out;
                    args.push('--out', out.path);
                }
                if (o.memoryDir !== undefined) {
                    const memoryDir = inside('memoryDir', 'memoryDir');
                    if (!memoryDir.ok)
                        return memoryDir;
                    args.push('--memory-dir', memoryDir.path);
                }
                if (o.graph !== undefined) {
                    const graph = inside('graph', 'graph');
                    if (!graph.ok)
                        return graph;
                    args.push('--graph', graph.path);
                }
                const halfLife = checkNumber(o.halfLifeDays, 'halfLifeDays', 0.01, 3650);
                if (!halfLife.ok)
                    return halfLife;
                if (halfLife.value !== undefined)
                    args.push('--half-life-days', String(halfLife.value));
                const minCorroboration = checkInt(o.minCorroboration, 'minCorroboration', 1, 1000);
                if (!minCorroboration.ok)
                    return minCorroboration;
                if (minCorroboration.value !== undefined)
                    args.push('--min-corroboration', String(minCorroboration.value));
                const ifStale = checkBoolean(o.ifStale, 'ifStale');
                if (!ifStale.ok)
                    return ifStale;
                if (ifStale.value)
                    args.push('--if-stale');
                return { ok: true, args };
            }
            case 'save-result': {
                const question = checkString(o.question, 'question', { min: 1, max: MAX_QUESTION_CHARS, noLeadingDash: true });
                if (!question.ok)
                    return question;
                const answer = checkString(o.answer, 'answer', { min: 1, max: MAX_ANSWER_CHARS, noLeadingDash: true });
                if (!answer.ok)
                    return answer;
                const type = checkOptionalString(o.type, 'type', { singleLine: true, pattern: /^(query|path_query|explain)$/, patternHint: '"type" must be "query", "path_query", or "explain".' });
                if (!type.ok)
                    return type;
                const outcome = checkOptionalString(o.outcome, 'outcome', { singleLine: true, pattern: /^(useful|dead_end|corrected)$/, patternHint: '"outcome" must be "useful", "dead_end", or "corrected".' });
                if (!outcome.ok)
                    return outcome;
                const correction = checkOptionalString(o.correction, 'correction', { max: 8000, noLeadingDash: true });
                if (!correction.ok)
                    return correction;
                if (correction.value !== undefined && outcome.value !== 'corrected') {
                    return fail('"correction" requires outcome "corrected".');
                }
                let nodes;
                if (o.nodes !== undefined) {
                    if (!Array.isArray(o.nodes))
                        return fail('"nodes" must be an array of strings.');
                    if (o.nodes.length > MAX_NODE_LABELS)
                        return fail(`"nodes" accepts at most ${MAX_NODE_LABELS} node labels.`);
                    nodes = [];
                    for (const rawNode of o.nodes) {
                        const node = checkString(rawNode, 'nodes[]', { min: 1, max: 300, singleLine: true, noLeadingDash: true });
                        if (!node.ok)
                            return node;
                        nodes.push(node.value);
                    }
                }
                const args = ['save-result', '--question', question.value, '--answer', answer.value, '--type', type.value ?? 'query'];
                if (outcome.value)
                    args.push('--outcome', outcome.value);
                if (correction.value !== undefined)
                    args.push('--correction', correction.value);
                if (nodes && nodes.length > 0)
                    args.push('--nodes', ...nodes);
                if (o.memoryDir !== undefined) {
                    const memoryDir = inside('memoryDir', 'memoryDir');
                    if (!memoryDir.ok)
                        return memoryDir;
                    args.push('--memory-dir', memoryDir.path);
                }
                return { ok: true, args };
            }
            case 'merge-graphs': {
                if (!Array.isArray(o.graphs) || o.graphs.length < 2) {
                    return fail('merge-graphs requires "graphs": at least two graph.json paths inside the project.');
                }
                const absGraphs = [];
                for (const rawGraph of o.graphs) {
                    const graph = resolvePathInsideProject(root, rawGraph, 'graphs[]');
                    if (!graph.ok)
                        return graph;
                    absGraphs.push(graph.path);
                }
                const args = ['merge-graphs', ...absGraphs];
                if (o.out !== undefined) {
                    const out = inside('out', 'out');
                    if (!out.ok)
                        return out;
                    args.push('--out', out.path);
                }
                if (o.previous !== undefined) {
                    const previous = inside('previous', 'previous');
                    if (!previous.ok)
                        return previous;
                    args.push('--previous', previous.path);
                }
                return { ok: true, args };
            }
            case 'global-add': {
                const graph = inside('graph', 'graph');
                if (!graph.ok)
                    return graph;
                const args = ['global', 'add', graph.path];
                const tag = checkOptionalString(o.tag, 'tag', { singleLine: true, pattern: TAG_PATTERN, patternHint: '"tag" must be letters, digits, ".", "_", or "-" (max 80 chars).' });
                if (!tag.ok)
                    return tag;
                if (tag.value)
                    args.push('--as', tag.value);
                return { ok: true, args };
            }
            case 'global-list':
                return { ok: true, args: ['global', 'list'] };
            case 'global-path':
                return { ok: true, args: ['global', 'path'] };
            case 'global-remove': {
                const tag = checkString(o.tag, 'tag', { min: 1, max: 80, singleLine: true, noLeadingDash: true, pattern: TAG_PATTERN, patternHint: '"tag" must be letters, digits, ".", "_", or "-" (max 80 chars).' });
                if (!tag.ok)
                    return tag;
                return { ok: true, args: ['global', 'remove', tag.value] };
            }
            case 'hook-status':
                return { ok: true, args: ['hook', 'status'] };
            case 'hook-install':
                return { ok: true, args: ['hook', 'install'] };
            case 'hook-uninstall':
                return { ok: true, args: ['hook', 'uninstall'] };
            case 'add-url': {
                const url = checkHttpUrl(o.url, 'url');
                if (!url.ok)
                    return url;
                const author = checkOptionalString(o.author, 'author', { max: 120, singleLine: true, noLeadingDash: true });
                if (!author.ok)
                    return author;
                const contributor = checkOptionalString(o.contributor, 'contributor', { max: 120, singleLine: true, noLeadingDash: true });
                if (!contributor.ok)
                    return contributor;
                if (o.dir !== undefined) {
                    const dir = inside('dir', 'dir');
                    if (!dir.ok)
                        return dir;
                }
                const args = ['add', url.value];
                if (author.value !== undefined)
                    args.push('--author', author.value);
                if (contributor.value !== undefined)
                    args.push('--contributor', contributor.value);
                if (o.dir !== undefined)
                    args.push('--dir', inside('dir', 'dir').path);
                return { ok: true, args };
            }
            case 'clone-repo': {
                const url = checkHttpUrl(o.url, 'url', { githubOnly: true });
                if (!url.ok)
                    return url;
                const args = ['clone', url.value];
                const branch = checkOptionalString(o.branch, 'branch');
                if (!branch.ok)
                    return branch;
                if (branch.value !== undefined) {
                    const checkedBranch = checkBranch(branch.value, 'branch');
                    if (!checkedBranch.ok)
                        return checkedBranch;
                    args.push('--branch', checkedBranch.value);
                }
                if (o.out !== undefined) {
                    // Explicit clone destinations must stay inside the project; omitting `out`
                    // keeps graphify's default cache (~/.graphify/repos/<owner>/<repo>).
                    const out = inside('out', 'out');
                    if (!out.ok)
                        return out;
                    args.push('--out', out.path);
                }
                return { ok: true, args };
            }
            case 'prs': {
                const args = ['prs'];
                const base = checkOptionalString(o.base, 'base');
                if (!base.ok)
                    return base;
                if (base.value !== undefined) {
                    const checkedBase = checkBranch(base.value, 'base');
                    if (!checkedBase.ok)
                        return checkedBase;
                    args.push('--base', checkedBase.value);
                }
                const repo = checkOptionalString(o.repo, 'repo', { singleLine: true, pattern: REPO_PATTERN, patternHint: '"repo" must look like "owner/repo".' });
                if (!repo.ok)
                    return repo;
                if (repo.value !== undefined)
                    args.push('--repo', repo.value);
                if (o.graph !== undefined) {
                    const graph = inside('graph', 'graph');
                    if (!graph.ok)
                        return graph;
                    args.push('--graph', graph.path);
                }
                const triage = checkBoolean(o.triage, 'triage');
                if (!triage.ok)
                    return triage;
                if (triage.value)
                    args.push('--triage');
                const worktrees = checkBoolean(o.worktrees, 'worktrees');
                if (!worktrees.ok)
                    return worktrees;
                if (worktrees.value)
                    args.push('--worktrees');
                const conflicts = checkBoolean(o.conflicts, 'conflicts');
                if (!conflicts.ok)
                    return conflicts;
                if (conflicts.value)
                    args.push('--conflicts');
                const wrongBase = checkBoolean(o.wrongBase, 'wrongBase');
                if (!wrongBase.ok)
                    return wrongBase;
                if (wrongBase.value)
                    args.push('--wrong-base');
                const pr = checkInt(o.pr, 'pr', 1, 1_000_000_000);
                if (!pr.ok)
                    return pr;
                if (pr.value !== undefined)
                    args.push(String(pr.value));
                return { ok: true, args };
            }
            case 'benchmark': {
                const args = ['benchmark'];
                if (o.graph !== undefined) {
                    const graph = inside('graph', 'graph');
                    if (!graph.ok)
                        return graph;
                    args.push(graph.path);
                }
                return { ok: true, args };
            }
            case 'check-update':
                return { ok: true, args: ['check-update', root] };
            case 'diagnose': {
                const args = ['diagnose', 'multigraph'];
                if (o.graph !== undefined) {
                    const graph = inside('graph', 'graph');
                    if (!graph.ok)
                        return graph;
                    args.push('--graph', graph.path);
                }
                const json = checkBoolean(o.json, 'json');
                if (!json.ok)
                    return json;
                if (json.value)
                    args.push('--json');
                const maxExamples = checkInt(o.maxExamples, 'maxExamples', 0, 10_000);
                if (!maxExamples.ok)
                    return maxExamples;
                if (maxExamples.value !== undefined)
                    args.push('--max-examples', String(maxExamples.value));
                const directed = checkBoolean(o.directed, 'directed');
                if (!directed.ok)
                    return directed;
                const undirected = checkBoolean(o.undirected, 'undirected');
                if (!undirected.ok)
                    return undirected;
                if (directed.value && undirected.value)
                    return fail('"directed" and "undirected" are mutually exclusive.');
                if (directed.value)
                    args.push('--directed');
                if (undirected.value)
                    args.push('--undirected');
                if (o.extractPath !== undefined) {
                    const extractPath = inside('extractPath', 'extractPath');
                    if (!extractPath.ok)
                        return extractPath;
                    args.push('--extract-path', extractPath.path);
                }
                return { ok: true, args };
            }
            case 'provider-list':
                return { ok: true, args: ['provider', 'list'] };
            case 'provider-show': {
                const provider = checkString(o.provider, 'provider', { min: 1, max: 41, singleLine: true, noLeadingDash: true, pattern: PROVIDER_PATTERN, patternHint: '"provider" must be a provider name (letters, digits, "_", "-"); max 41 chars.' });
                if (!provider.ok)
                    return provider;
                return { ok: true, args: ['provider', 'show', provider.value] };
            }
            case 'provider-remove': {
                const provider = checkString(o.provider, 'provider', { min: 1, max: 41, singleLine: true, noLeadingDash: true, pattern: PROVIDER_PATTERN, patternHint: '"provider" must be a provider name (letters, digits, "_", "-"); max 41 chars.' });
                if (!provider.ok)
                    return provider;
                return { ok: true, args: ['provider', 'remove', provider.value] };
            }
            case 'provider-add': {
                const provider = checkString(o.provider, 'provider', { min: 1, max: 41, singleLine: true, noLeadingDash: true, pattern: PROVIDER_PATTERN, patternHint: '"provider" must be a provider name (letters, digits, "_", "-"); max 41 chars.' });
                if (!provider.ok)
                    return provider;
                const baseUrl = checkHttpUrl(o.baseUrl, 'baseUrl');
                if (!baseUrl.ok)
                    return baseUrl;
                const defaultModel = checkString(o.defaultModel, 'defaultModel', { min: 1, max: 120, singleLine: true, noLeadingDash: true, pattern: MODEL_PATTERN, patternHint: '"defaultModel" has an invalid model name.' });
                if (!defaultModel.ok)
                    return defaultModel;
                const envKey = checkString(o.envKey, 'envKey', { min: 2, max: 64, singleLine: true, noLeadingDash: true, pattern: ENV_KEY_PATTERN, patternHint: '"envKey" must be an environment variable name like DEEPSEEK_API_KEY.' });
                if (!envKey.ok)
                    return envKey;
                const pricingInput = checkNumber(o.pricingInput, 'pricingInput', 0, 1_000_000);
                if (!pricingInput.ok)
                    return pricingInput;
                const pricingOutput = checkNumber(o.pricingOutput, 'pricingOutput', 0, 1_000_000);
                if (!pricingOutput.ok)
                    return pricingOutput;
                const args = ['provider', 'add', provider.value, '--base-url', baseUrl.value, '--default-model', defaultModel.value, '--env-key', envKey.value];
                if (pricingInput.value !== undefined)
                    args.push('--pricing-input', String(pricingInput.value));
                if (pricingOutput.value !== undefined)
                    args.push('--pricing-output', String(pricingOutput.value));
                return { ok: true, args };
            }
            case 'section': {
                const section = checkString(o.section, 'section', { min: 1, max: 300, singleLine: true, noLeadingDash: true });
                if (!section.ok)
                    return section;
                const args = ['section', section.value];
                const maxChars = checkInt(o.maxChars, 'maxChars', 1, 1_000_000);
                if (!maxChars.ok)
                    return maxChars;
                if (maxChars.value !== undefined)
                    args.push('--max-chars', String(maxChars.value));
                if (o.graph !== undefined) {
                    const graph = inside('graph', 'graph');
                    if (!graph.ok)
                        return graph;
                    args.push('--graph', graph.path);
                }
                return { ok: true, args };
            }
            case 'cycles': {
                const args = ['cycles'];
                const maxLength = checkInt(o.maxLength, 'maxLength', 1, 100);
                if (!maxLength.ok)
                    return maxLength;
                if (maxLength.value !== undefined)
                    args.push('--max-length', String(maxLength.value));
                const top = checkInt(o.top, 'top', 0, 1000);
                if (!top.ok)
                    return top;
                if (top.value !== undefined)
                    args.push('--top', String(top.value));
                const json = checkBoolean(o.json, 'json');
                if (!json.ok)
                    return json;
                if (json.value)
                    args.push('--json');
                if (o.graph !== undefined) {
                    const graph = inside('graph', 'graph');
                    if (!graph.ok)
                        return graph;
                    args.push('--graph', graph.path);
                }
                return { ok: true, args };
            }
            default:
                return fail(`Unknown advanced action "${action}". Allowed: ${ADVANCED_ACTIONS.join(', ')}.`);
        }
    }
    catch (error) {
        return fail(`Invalid advanced action: ${errorMessage(error)}`);
    }
}
function normalizeAdvancedActionTokens(tokens) {
    const raw = (tokens[0] ?? '').toLowerCase();
    if (!raw)
        return fail(`Missing advanced action. Allowed: ${ADVANCED_ACTIONS.join(', ')}.`);
    let action = raw;
    let consumed = 1;
    if (raw === 'global' || raw === 'provider') {
        action = `${raw}-${(tokens[1] ?? '').toLowerCase()}`;
        consumed = 2;
    }
    else if (raw === 'hook') {
        action = `hook-${(tokens[1] ?? '').toLowerCase()}`;
        consumed = 2;
    }
    else if (raw === 'clone') {
        action = 'clone-repo';
    }
    else if (raw === 'add') {
        action = 'add-url';
    }
    else if (raw === 'cluster-only') {
        action = 'cluster';
    }
    if (!ADVANCED_ACTIONS.includes(action)) {
        return fail(`Unknown advanced action "${tokens.slice(0, consumed).join(' ') || raw}". Allowed: ${ADVANCED_ACTIONS.join(', ')}.`);
    }
    return { ok: true, action: action, rest: tokens.slice(consumed) };
}
function mapAdvancedArgs(action, flags, positionals) {
    const spec = ADV_CLI_SPECS[action];
    const options = { action };
    const target = options;
    const seenFlags = new Set();
    const seenFields = new Set();
    for (const flag of flags) {
        const name = flag.name.slice(2);
        const def = spec.flags[name];
        if (!def)
            return fail(`Unknown option "${flag.name}" for action "${action}".`);
        if (seenFlags.has(name))
            return fail(`Option "${flag.name}" was provided more than once.`);
        if (seenFields.has(def.field) && def.kind !== 'bool') {
            return fail(`Action "${action}" received the same value through multiple options ("${flag.name}").`);
        }
        seenFlags.add(name);
        seenFields.add(def.field);
        if (def.kind === 'bool') {
            target[def.field] = true;
        }
        else if (def.kind === 'multi') {
            target[def.field] = [...(flag.values ?? [])];
        }
        else if (def.kind === 'int') {
            const parsed = parseStrictInt(flag.value);
            if (parsed === null)
                return fail(`Option "${flag.name}" requires an integer; got "${flag.value}".`);
            target[def.field] = parsed;
        }
        else if (def.kind === 'number') {
            const parsed = parseStrictNumber(flag.value);
            if (parsed === null)
                return fail(`Option "${flag.name}" requires a number; got "${flag.value}".`);
            target[def.field] = parsed;
        }
        else {
            target[def.field] = flag.value;
        }
    }
    const posSpecs = spec.positionals ?? [];
    if (posSpecs.length === 0) {
        if (positionals.length > 0)
            return fail(`Unexpected argument "${positionals[0]}" for action "${action}".`);
        return { ok: true, options };
    }
    const posSpec = posSpecs[0];
    if (positionals.length < posSpec.min) {
        return fail(`Action "${action}" requires at least ${posSpec.min} positional argument(s).`);
    }
    if (positionals.length > posSpec.max) {
        return fail(`Unexpected argument "${positionals[posSpec.max]}" for action "${action}".`);
    }
    if (posSpec.list) {
        target[posSpec.field] = [...positionals];
    }
    else if (positionals.length === 1) {
        if (posSpec.kind === 'int') {
            const parsed = parseStrictInt(positionals[0]);
            if (parsed === null)
                return fail(`Positional argument "${positionals[0]}" must be an integer.`);
            target[posSpec.field] = parsed;
        }
        else {
            target[posSpec.field] = positionals[0];
        }
    }
    return { ok: true, options };
}
function planAdvancedDirect(action, rest, root) {
    const spec = ADV_CLI_SPECS[action];
    // `graphify diagnose multigraph ...` takes the literal subcommand `multigraph`; accept it
    // both with and without the token under `/graphify adv diagnose` and add it back in planAdvanced.
    const tokens = action === 'diagnose' && (rest[0] ?? '').toLowerCase() === 'multigraph' ? rest.slice(1) : rest;
    const parsed = parseCommandArgs(tokens, flagSpecFor(spec), `adv ${action}`);
    if (!parsed.ok)
        return parsed;
    const mapped = mapAdvancedArgs(action, parsed.flags, parsed.positionals);
    if (!mapped.ok)
        return mapped;
    const planned = planAdvanced(root, mapped.options);
    if (!planned.ok)
        return planned;
    return { ok: true, operation: `adv ${action}`, args: planned.args, cwd: root };
}
/** Parses `/graphify adv <action> ...` tokens into a CLI plan (pure). */
export function planAdvancedTokens(tokens, projectRoot) {
    const root = path.resolve(projectRoot || process.cwd());
    const resolved = normalizeAdvancedActionTokens(tokens);
    if (!resolved.ok)
        return resolved;
    return planAdvancedDirect(resolved.action, resolved.rest, root);
}
// ---- graphify_advanced tool-argument mapping --------------------------------
export const ADVANCED_TOOL_FIELDS = {
    cluster: ['no_viz', 'no_label', 'backend', 'max_concurrency', 'batch_size'],
    label: ['missing_only', 'no_viz', 'backend', 'model', 'max_concurrency', 'batch_size'],
    tree: ['graph', 'out', 'root', 'max_children', 'top_k_edges', 'label'],
    reflect: ['out', 'memory_dir', 'graph', 'half_life_days', 'min_corroboration', 'if_stale'],
    'save-result': ['question', 'answer', 'type', 'outcome', 'correction', 'nodes', 'memory_dir'],
    'merge-graphs': ['graphs', 'out', 'previous'],
    'global-add': ['graph', 'tag'],
    'global-list': [],
    'global-remove': ['tag'],
    'global-path': [],
    'hook-status': [],
    'hook-install': [],
    'hook-uninstall': [],
    'add-url': ['url', 'author', 'contributor', 'dir'],
    'clone-repo': ['url', 'branch', 'out'],
    prs: ['base', 'repo', 'pr', 'graph', 'triage', 'worktrees', 'conflicts', 'wrong_base'],
    benchmark: ['graph'],
    'check-update': [],
    diagnose: ['graph', 'json', 'max_examples', 'directed', 'undirected', 'extract_path'],
    'provider-list': [],
    'provider-show': ['provider'],
    'provider-add': ['provider', 'base_url', 'default_model', 'env_key', 'pricing_input', 'pricing_output'],
    'provider-remove': ['provider'],
    section: ['section', 'max_chars', 'graph'],
    cycles: ['max_length', 'top', 'json', 'graph'],
};
const ADVANCED_TOOL_FIELD_SPECS = {
    question: { kind: 'string', option: 'question' },
    answer: { kind: 'string', option: 'answer' },
    type: { kind: 'string', option: 'type' },
    outcome: { kind: 'string', option: 'outcome' },
    correction: { kind: 'string', option: 'correction' },
    nodes: { kind: 'string[]', option: 'nodes' },
    memory_dir: { kind: 'string', option: 'memoryDir' },
    url: { kind: 'string', option: 'url' },
    branch: { kind: 'string', option: 'branch' },
    out: { kind: 'string', option: 'out' },
    graph: { kind: 'string', option: 'graph' },
    graphs: { kind: 'string[]', option: 'graphs' },
    tag: { kind: 'string', option: 'tag' },
    label: { kind: 'string', option: 'label' },
    root: { kind: 'string', option: 'root' },
    provider: { kind: 'string', option: 'provider' },
    base_url: { kind: 'string', option: 'baseUrl' },
    default_model: { kind: 'string', option: 'defaultModel' },
    env_key: { kind: 'string', option: 'envKey' },
    pricing_input: { kind: 'number', option: 'pricingInput' },
    pricing_output: { kind: 'number', option: 'pricingOutput' },
    section: { kind: 'string', option: 'section' },
    max_chars: { kind: 'int', option: 'maxChars' },
    max_children: { kind: 'int', option: 'maxChildren' },
    top_k_edges: { kind: 'int', option: 'topKEdges' },
    max_examples: { kind: 'int', option: 'maxExamples' },
    max_length: { kind: 'int', option: 'maxLength' },
    top: { kind: 'int', option: 'top' },
    half_life_days: { kind: 'number', option: 'halfLifeDays' },
    min_corroboration: { kind: 'int', option: 'minCorroboration' },
    max_concurrency: { kind: 'int', option: 'maxConcurrency' },
    batch_size: { kind: 'int', option: 'batchSize' },
    model: { kind: 'string', option: 'model' },
    backend: { kind: 'string', option: 'backend' },
    json: { kind: 'bool', option: 'json' },
    directed: { kind: 'bool', option: 'directed' },
    undirected: { kind: 'bool', option: 'undirected' },
    missing_only: { kind: 'bool', option: 'missingOnly' },
    no_viz: { kind: 'bool', option: 'noViz' },
    no_label: { kind: 'bool', option: 'noLabel' },
    if_stale: { kind: 'bool', option: 'ifStale' },
    triage: { kind: 'bool', option: 'triage' },
    worktrees: { kind: 'bool', option: 'worktrees' },
    conflicts: { kind: 'bool', option: 'conflicts' },
    wrong_base: { kind: 'bool', option: 'wrongBase' },
    pr: { kind: 'int', option: 'pr' },
    author: { kind: 'string', option: 'author' },
    contributor: { kind: 'string', option: 'contributor' },
    dir: { kind: 'string', option: 'dir' },
    previous: { kind: 'string', option: 'previous' },
    extract_path: { kind: 'string', option: 'extractPath' },
    base: { kind: 'string', option: 'base' },
    repo: { kind: 'string', option: 'repo' },
};
function canonicalToolAction(raw) {
    const name = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (name === 'cluster-only')
        return 'cluster';
    if (name === 'clone')
        return 'clone-repo';
    if (name === 'add')
        return 'add-url';
    return name;
}
/**
 * Validates `graphify_advanced` tool arguments (structured, snake_case fields) against the
 * per-action allowlist and plans the Graphify argv. `path` (project dir) is handled by the caller.
 */
export function planAdvancedToolCall(projectRoot, rawArgs) {
    if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs))
        return fail('graphify_advanced requires an object of arguments.');
    const action = canonicalToolAction(rawArgs.action);
    if (!action)
        return fail(`Parameter "action" is required. Allowed actions: ${ADVANCED_ACTIONS.join(', ')}.`);
    const allowedFields = ADVANCED_TOOL_FIELDS[action];
    if (!allowedFields)
        return fail(`Unknown advanced action "${String(rawArgs.action)}". Allowed: ${ADVANCED_ACTIONS.join(', ')}.`);
    const options = { action };
    const target = options;
    for (const key of Object.keys(rawArgs)) {
        if (key === 'action' || key === 'path')
            continue;
        if (!allowedFields.includes(key)) {
            return fail(`Parameter "${key}" is not valid for action "${action}". Allowed parameters: ${allowedFields.length > 0 ? allowedFields.join(', ') : '(none)'}.`);
        }
        const value = rawArgs[key];
        if (value === undefined || value === null)
            continue;
        const spec = ADVANCED_TOOL_FIELD_SPECS[key];
        if (!spec)
            return fail(`Parameter "${key}" is not supported.`);
        let converted;
        switch (spec.kind) {
            case 'string':
                if (typeof value !== 'string')
                    return fail(`Parameter "${key}" must be a string.`);
                converted = value;
                break;
            case 'int':
                if (typeof value !== 'number' || !Number.isInteger(value) || !Number.isFinite(value)) {
                    return fail(`Parameter "${key}" must be an integer.`);
                }
                converted = value;
                break;
            case 'number':
                if (typeof value !== 'number' || !Number.isFinite(value))
                    return fail(`Parameter "${key}" must be a finite number.`);
                converted = value;
                break;
            case 'bool':
                if (typeof value !== 'boolean')
                    return fail(`Parameter "${key}" must be a boolean.`);
                converted = value;
                break;
            case 'string[]':
                if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
                    return fail(`Parameter "${key}" must be an array of strings.`);
                }
                converted = [...value];
                break;
        }
        target[spec.option] = converted;
    }
    return planAdvanced(projectRoot, options);
}
// ---------------------------------------------------------------------------
// `/graphify <subcommand>` planning
// ---------------------------------------------------------------------------
function planExportCommand(rest, root) {
    const formatRaw = rest[0];
    if (!formatRaw)
        return fail(`Usage: /graphify export <${EXPORT_FORMATS.join('|')}> [flags].`);
    const format = formatRaw.toLowerCase();
    if (!EXPORT_FORMATS.includes(format)) {
        return fail(`Unsupported export format "${formatRaw}". Allowed: ${EXPORT_FORMATS.join(', ')}.`);
    }
    const spec = EXPORT_FORMAT_FLAGS[format];
    const parsed = parseCommandArgs(rest.slice(1), { bools: spec.bools, values: Object.keys(spec.values) }, `export ${format}`);
    if (!parsed.ok)
        return parsed;
    if (parsed.positionals.length > 0)
        return fail(`Unexpected argument "${parsed.positionals[0]}" for /graphify export ${format}.`);
    const built = buildExportArgs(root, format, parsed.flags);
    if (!built.ok)
        return built;
    return { ok: true, operation: `export ${format}`, args: built.args, cwd: root };
}
function planQueryCommand(rest, root) {
    const parsed = parseCommandArgs(rest, { bools: ['--dfs', '--no-doc-demotion', '--no-tests'], values: ['--depth', '--budget', '--context', '--seed'] }, 'query');
    if (!parsed.ok)
        return parsed;
    if (parsed.positionals.length !== 1) {
        return fail(parsed.positionals.length === 0
            ? 'Usage: /graphify query "<question>" [--dfs] [--depth 1-6] [--budget N] [--context C] [--seed X] [--no-tests] [--no-doc-demotion].'
            : `query accepts one question; wrap multi-word questions in quotes and put flags after it. Unexpected argument: "${parsed.positionals[1]}".`);
    }
    const question = parsed.positionals[0];
    if (!question.trim())
        return fail('query requires a non-empty question.');
    if (question.length > 8000 || question.includes('\0'))
        return fail('query question is too long or contains invalid characters.');
    const args = ['query', question];
    const seen = new Set();
    for (const flag of parsed.flags) {
        if (flag.name === '--depth') {
            if (seen.has(flag.name))
                return fail('Option "--depth" was provided more than once.');
            seen.add(flag.name);
            const n = parseStrictInt(flag.value);
            if (n === null || n < 1 || n > 6)
                return fail(`Option "--depth" must be an integer from 1 to 6; got "${flag.value}".`);
            args.push('--depth', String(n));
        }
        else if (flag.name === '--budget') {
            if (seen.has(flag.name))
                return fail('Option "--budget" was provided more than once.');
            seen.add(flag.name);
            const n = parseStrictInt(flag.value);
            if (n === null || n < 50 || n > 1_000_000)
                return fail(`Option "--budget" must be an integer from 50 to 1000000; got "${flag.value}".`);
            args.push('--budget', String(n));
        }
        else if (flag.name === '--context') {
            const context = checkString(flag.value, '--context', { singleLine: true, pattern: CONTEXT_PATTERN, patternHint: '--context must be an edge-context token like "call" or "field".' });
            if (!context.ok)
                return context;
            args.push('--context', context.value);
        }
        else if (flag.name === '--seed') {
            const seed = checkString(flag.value, '--seed', { max: 300, singleLine: true, noLeadingDash: true });
            if (!seed.ok)
                return seed;
            args.push('--seed', seed.value);
        }
        else {
            args.push(flag.name);
        }
    }
    return { ok: true, operation: 'query', args, cwd: root };
}
function planPathCommand(rest, root) {
    const parsed = parseCommandArgs(rest, { bools: ['--directed', '--undirected'], values: [] }, 'path');
    if (!parsed.ok)
        return parsed;
    if (parsed.positionals.length !== 2)
        return fail('Usage: /graphify path <source> <target> [--directed|--undirected].');
    const names = [];
    for (const [index, raw] of parsed.positionals.entries()) {
        const checked = checkString(raw, index === 0 ? 'source' : 'target', { min: 1, max: MAX_OPERAND_CHARS, singleLine: true, noLeadingDash: true });
        if (!checked.ok)
            return checked;
        names.push(checked.value);
    }
    const hasDirected = parsed.flags.some((flag) => flag.name === '--directed');
    const hasUndirected = parsed.flags.some((flag) => flag.name === '--undirected');
    if (hasDirected && hasUndirected)
        return fail('Options "--directed" and "--undirected" are mutually exclusive.');
    const args = ['path', names[0], names[1]];
    if (hasUndirected)
        args.push('--undirected');
    if (hasDirected)
        args.push('--directed');
    return { ok: true, operation: 'path', args, cwd: root };
}
function planExplainCommand(rest, root) {
    const parsed = parseCommandArgs(rest, { bools: ['--all'], values: [] }, 'explain');
    if (!parsed.ok)
        return parsed;
    if (parsed.positionals.length !== 1)
        return fail('Usage: /graphify explain <node> [--all].');
    const name = checkString(parsed.positionals[0], 'node', { min: 1, max: MAX_OPERAND_CHARS, singleLine: true, noLeadingDash: true });
    if (!name.ok)
        return name;
    const args = ['explain', name.value];
    if (parsed.flags.some((flag) => flag.name === '--all'))
        args.push('--all');
    return { ok: true, operation: 'explain', args, cwd: root };
}
function planAffectedCommand(rest, root) {
    const parsed = parseCommandArgs(rest, { bools: [], values: ['--depth', '--relation'] }, 'affected');
    if (!parsed.ok)
        return parsed;
    if (parsed.positionals.length !== 1)
        return fail('Usage: /graphify affected <node> [--depth N] [--relation R]...');
    const name = checkString(parsed.positionals[0], 'node', { min: 1, max: MAX_OPERAND_CHARS, singleLine: true, noLeadingDash: true });
    if (!name.ok)
        return name;
    const args = ['affected', name.value];
    let depthSeen = false;
    for (const flag of parsed.flags) {
        if (flag.name === '--depth') {
            if (depthSeen)
                return fail('Option "--depth" was provided more than once.');
            depthSeen = true;
            const n = parseStrictInt(flag.value);
            if (n === null || n < 1 || n > 10)
                return fail(`Option "--depth" must be an integer from 1 to 10; got "${flag.value}".`);
            args.push('--depth', String(n));
        }
        else {
            const relation = checkString(flag.value, '--relation', { singleLine: true, pattern: RELATION_PATTERN, patternHint: '--relation must be an edge relation such as "calls" or "references".' });
            if (!relation.ok)
                return relation;
            args.push('--relation', relation.value);
        }
    }
    return { ok: true, operation: 'affected', args, cwd: root };
}
function planGodCommand(rest, root) {
    const parsed = parseCommandArgs(rest, { bools: ['--json'], values: ['--top', '--exclude-hubs'] }, 'god');
    if (!parsed.ok)
        return parsed;
    if (parsed.positionals.length > 0)
        return fail(`Unexpected argument "${parsed.positionals[0]}" for /graphify god.`);
    const args = ['god-nodes'];
    let topSeen = false;
    let hubsSeen = false;
    for (const flag of parsed.flags) {
        if (flag.name === '--json') {
            args.push('--json');
        }
        else if (flag.name === '--top') {
            if (topSeen)
                return fail('Option "--top" was provided more than once.');
            topSeen = true;
            const n = parseStrictInt(flag.value);
            if (n === null || n < 0 || n > 1000)
                return fail(`Option "--top" must be an integer from 0 to 1000; got "${flag.value}".`);
            args.push('--top', String(n));
        }
        else {
            if (hubsSeen)
                return fail('Option "--exclude-hubs" was provided more than once.');
            hubsSeen = true;
            const n = parseStrictNumber(flag.value);
            if (n === null || n < 0 || n > 100)
                return fail(`Option "--exclude-hubs" must be a number from 0 to 100; got "${flag.value}".`);
            args.push('--exclude-hubs', String(n));
        }
    }
    return { ok: true, operation: 'god-nodes', args, cwd: root };
}
/** Parses `/graphify <subcommand...>` (without running it) into a validated argv or a clear error. */
export function planGraphifyCliCommand(input, projectRoot) {
    try {
        const root = path.resolve(projectRoot || process.cwd());
        const tokenized = tokenizeCliInput(input);
        if (!tokenized.ok)
            return tokenized;
        let tokens = tokenized.tokens;
        if (tokens.length > 0 && (tokens[0] === '/graphify' || tokens[0] === 'graphify'))
            tokens = tokens.slice(1);
        if (tokens.length === 0)
            return fail(USAGE_TEXT);
        const cmd = tokens[0].toLowerCase();
        const rest = tokens.slice(1);
        switch (cmd) {
            case 'build':
            case 'update':
            case 'extract':
                return fail('`/graphify build` and `/graphify update` are handled by the host command (with freshness metadata). Use `/graphify build`, `/graphify update`, `/graphify build full`, or the graphify_build tool instead.');
            case 'status':
                return fail('`/graphify status` is reported by the host command; run `/graphify status` directly.');
            case 'help':
            case '--help':
            case '-h':
                return fail(USAGE_TEXT);
            case 'export':
                return planExportCommand(rest, root);
            case 'query':
                return planQueryCommand(rest, root);
            case 'path':
                return planPathCommand(rest, root);
            case 'explain':
                return planExplainCommand(rest, root);
            case 'affected':
                return planAffectedCommand(rest, root);
            case 'god':
            case 'god-nodes':
            case 'god_nodes':
                return planGodCommand(rest, root);
            case 'lookup':
                return planLookupTokens(rest, root);
            case 'def':
            case 'callers':
            case 'callees':
            case 'chain':
            case 'importers':
            case 'tests':
            case 'outline':
                return planLookupTokens(tokens, root);
            case 'adv':
                return planAdvancedTokens(rest, root);
            case 'tree':
                return planAdvancedDirect('tree', rest, root);
            case 'reflect':
                return planAdvancedDirect('reflect', rest, root);
            case 'cluster':
            case 'cluster-only':
                return planAdvancedDirect('cluster', rest, root);
            case 'label':
                return planAdvancedDirect('label', rest, root);
            case 'prs':
                return planAdvancedDirect('prs', rest, root);
            case 'section':
                return planAdvancedDirect('section', rest, root);
            case 'cycles':
                return planAdvancedDirect('cycles', rest, root);
            case 'benchmark':
                return planAdvancedDirect('benchmark', rest, root);
            case 'diagnose': {
                const sub = (rest[0] ?? '').toLowerCase();
                if (sub !== 'multigraph')
                    return fail('Usage: /graphify diagnose multigraph [--json] [--max-examples N] [--directed|--undirected] [--graph PATH].');
                return planAdvancedDirect('diagnose', rest.slice(1), root);
            }
            case 'hook': {
                const sub = (rest[0] ?? '').toLowerCase();
                if (sub !== 'status' && sub !== 'install' && sub !== 'uninstall') {
                    return fail('Usage: /graphify hook <status|install|uninstall>.');
                }
                if (rest.length > 1)
                    return fail(`Unexpected argument "${rest[1]}" for /graphify hook ${sub}.`);
                const planned = planAdvanced(root, { action: `hook-${sub}` });
                if (!planned.ok)
                    return planned;
                return { ok: true, operation: `hook ${sub}`, args: planned.args, cwd: root };
            }
            default:
                return fail(`Unknown /graphify subcommand "${tokens[0]}". ${USAGE_TEXT}`);
        }
    }
    catch (error) {
        return fail(`Invalid /graphify command: ${errorMessage(error)}`);
    }
}
// ---------------------------------------------------------------------------
// Process execution
// ---------------------------------------------------------------------------
function appendBounded(current, chunk) {
    const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    if (!text)
        return current;
    const next = current + text;
    return next.length > MAX_STREAM_CHARS ? next.slice(next.length - MAX_STREAM_CHARS) : next;
}
function composeStreams(stdout, stderr) {
    const out = stdout.trimEnd();
    const err = stderr.trimEnd();
    if (out && err)
        return `${out}\n${err}`;
    return out || err;
}
function terminateProcessTree(child) {
    if (child.exitCode !== null || child.signalCode !== null)
        return;
    if (process.platform === 'win32' && typeof child.pid === 'number') {
        // Kill the whole tree (uv -> python) via Windows' taskkill; no shell interpolation.
        try {
            const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
            killer.on('error', () => {
                try {
                    child.kill();
                }
                catch {
                    /* ignore */
                }
            });
        }
        catch {
            try {
                child.kill();
            }
            catch {
                /* ignore */
            }
        }
        const timer = setTimeout(() => {
            if (child.exitCode === null && child.signalCode === null) {
                try {
                    child.kill('SIGKILL');
                }
                catch {
                    /* ignore */
                }
            }
        }, 500);
        timer.unref?.();
        return;
    }
    try {
        child.kill('SIGTERM');
    }
    catch {
        /* ignore */
    }
    const timer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
            try {
                child.kill('SIGKILL');
            }
            catch {
                /* ignore */
            }
        }
    }, 1500);
    timer.unref?.();
}
function runProcess(command, args, options) {
    return new Promise((resolve) => {
        const { cwd, env, timeoutMs, signal, onOutput } = options;
        if (signal?.aborted) {
            resolve({ exitCode: null, signal: null, stdout: '', stderr: '', timedOut: false, aborted: true });
            return;
        }
        let child;
        try {
            child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false });
        }
        catch (error) {
            resolve({
                exitCode: null,
                signal: null,
                stdout: '',
                stderr: '',
                timedOut: false,
                aborted: false,
                spawnError: error instanceof Error ? error : new Error(String(error)),
            });
            return;
        }
        let stdout = '';
        let stderr = '';
        let settled = false;
        let timedOut = false;
        let aborted = false;
        let timeoutTimer;
        let fallbackTimer;
        const cleanup = () => {
            if (timeoutTimer)
                clearTimeout(timeoutTimer);
            if (fallbackTimer)
                clearTimeout(fallbackTimer);
            signal?.removeEventListener('abort', onAbort);
        };
        const finish = (outcome) => {
            if (settled)
                return;
            settled = true;
            cleanup();
            resolve(outcome);
        };
        const forceStop = (reason) => {
            if (settled || timedOut || aborted)
                return;
            if (reason === 'timeout')
                timedOut = true;
            else
                aborted = true;
            terminateProcessTree(child);
            fallbackTimer = setTimeout(() => {
                finish({ exitCode: null, signal: null, stdout, stderr, timedOut, aborted });
            }, 3500);
            fallbackTimer.unref?.();
        };
        const onAbort = () => forceStop('abort');
        const forward = (chunk) => {
            if (typeof onOutput !== 'function')
                return;
            try {
                onOutput(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
            }
            catch {
                // A streaming consumer must never break child-process handling.
            }
        };
        child.stdout?.on('data', (chunk) => {
            stdout = appendBounded(stdout, chunk);
            forward(chunk);
        });
        child.stderr?.on('data', (chunk) => {
            stderr = appendBounded(stderr, chunk);
            forward(chunk);
        });
        child.once('error', (error) => {
            finish({ exitCode: null, signal: null, stdout, stderr, timedOut, aborted, spawnError: error });
        });
        child.once('close', (code, childSignal) => {
            if (timedOut || aborted) {
                finish({ exitCode: null, signal: childSignal, stdout, stderr, timedOut, aborted });
                return;
            }
            finish({ exitCode: code, signal: childSignal, stdout, stderr, timedOut: false, aborted: false });
        });
        if (signal)
            signal.addEventListener('abort', onAbort, { once: true });
        if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
            timeoutTimer = setTimeout(() => forceStop('timeout'), timeoutMs);
            timeoutTimer.unref?.();
        }
    });
}
// Serialize Graphify runs per canonical project root (module-level promise queue).
const projectQueues = new Map();
function canonicalQueueKey(dir) {
    const resolved = path.resolve(dir);
    let key = resolved;
    try {
        key = fs.realpathSync.native(resolved);
    }
    catch {
        // Directory may not exist yet; the resolved path is still a stable key.
    }
    return process.platform === 'win32' ? key.toLowerCase() : key;
}
async function withProjectQueue(key, task) {
    const previous = projectQueues.get(key) ?? Promise.resolve();
    let release;
    const gate = new Promise((resolve) => {
        release = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => gate);
    projectQueues.set(key, tail);
    await previous.catch(() => undefined);
    try {
        return await task();
    }
    finally {
        release();
        if (projectQueues.get(key) === tail)
            projectQueues.delete(key);
    }
}
const MISSING_LLM_KEY_PATTERN = /no LLM API key|requires [A-Z][A-Z0-9_]*_API_KEY|API key .*required|no API key provided|backend .* requires .*API_KEY/i;
const MISSING_EXECUTABLE_PATTERN = /not recognized as an internal or external command|command not found|No module named ['"]?graphify|graphify: not found|is not recognized as an operable program/i;
const FULL_EXTRACT_HINT = [
    'Hint: full extraction (`graphify extract`) needs an LLM backend API key. Set DEEPSEEK_API_KEY (or GEMINI_API_KEY / OPENAI_API_KEY / ANTHROPIC_API_KEY / MOONSHOT_API_KEY) in the DSH host environment, or pass `--backend=deepseek` (plus `--model=<name>` if needed).',
    'Without an API key: use build mode "code"/"update" for AST-only indexing, or load the `graphify` skill and run semantic extraction through DSH subagents.',
].join('\n');
const SVG_SCIPY_HINT = [
    'Hint: SVG export lays out the graph through networkx, which needs `scipy`; the graphifyy `svg` extra only declares matplotlib.',
    'Add scipy to the Graphify CLI environment, then retry the SVG export:',
    '  uv tool install "graphifyy[mcp,svg,pdf,office]==0.9.133" --with scipy --force',
].join('\n');
function looksLikeMissingLlmKey(text) {
    return MISSING_LLM_KEY_PATTERN.test(text);
}
function looksLikeMissingScipy(text) {
    return /No module named ['"]?scipy['"]?/i.test(text);
}
function graphPathFromExportArgs(args) {
    for (let index = 0; index < args.length; index += 1) {
        const arg = args[index];
        if (arg === '--graph')
            return typeof args[index + 1] === 'string' ? args[index + 1] : null;
        if (typeof arg === 'string' && arg.startsWith('--graph='))
            return arg.slice('--graph='.length) || null;
    }
    return null;
}
function countGraphNodes(graphPath) {
    try {
        const parsed = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
        if (parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.nodes)) {
            return parsed.nodes.length;
        }
        return null;
    }
    catch {
        return null;
    }
}
function inspectSvgExportGuard(projectRoot, args) {
    const graphPath = graphPathFromExportArgs(args) ?? path.join(projectRoot, 'graphify-out', 'graph.json');
    const nodeCount = countGraphNodes(graphPath);
    if (nodeCount === null || nodeCount <= SVG_EXPORT_MAX_NODES)
        return null;
    return {
        ok: false,
        exitCode: null,
        text: `Graphify export svg skipped: ${nodeCount.toLocaleString()} nodes exceed the ${SVG_EXPORT_MAX_NODES.toLocaleString()}-node SVG layout limit; ` +
            `use HTML, Wiki, GraphML, or Obsidian instead. ` +
            `提示：节点数 ${nodeCount.toLocaleString()} 超过 ${SVG_EXPORT_MAX_NODES.toLocaleString()}，SVG 布局会极慢甚至超时，请改用 HTML、Wiki、GraphML 或 Obsidian。`,
    };
}
function withSvgExportHint(format, result) {
    if (result.ok || format !== 'svg' || !looksLikeMissingScipy(result.text))
        return result;
    return {
        ...result,
        text: `Graphify export svg failed: missing Python dependency scipy (required by networkx layout). ` +
            `提示：SVG 导出缺少 scipy。\n${SVG_SCIPY_HINT}\n\n${result.text}`,
    };
}
// ---------------------------------------------------------------------------
// Public operations
// ---------------------------------------------------------------------------
/**
 * Runs one Graphify CLI command. Work is serialized per canonical project root; aborting the
 * signal kills the child process. Never throws and never resolves until the child is gone.
 */
export async function runGraphifyCli(config, request) {
    try {
        const requestedCwd = typeof request?.cwd === 'string' && request.cwd.trim() ? request.cwd.trim() : typeof config?.cwd === 'string' && config.cwd.trim() ? config.cwd.trim() : process.cwd();
        const cwd = path.resolve(requestedCwd);
        const operation = typeof request?.operation === 'string' && request.operation.trim() ? request.operation.trim() : 'graphify';
        const rawArgs = request?.args;
        if (!Array.isArray(rawArgs)) {
            return { ok: false, text: `Graphify ${operation} failed: "args" must be an array of strings.`, exitCode: null };
        }
        const args = [];
        for (const rawArg of rawArgs) {
            if (typeof rawArg !== 'string') {
                return { ok: false, text: `Graphify ${operation} failed: every CLI argument must be a string.`, exitCode: null };
            }
            if (rawArg.includes('\0')) {
                return { ok: false, text: `Graphify ${operation} failed: CLI arguments must not contain NUL bytes.`, exitCode: null };
            }
            args.push(rawArg);
        }
        const signal = request?.signal;
        // `0` is the explicit "no timeout" sentinel used by background build jobs;
        // `positiveNumber` would treat it as missing and fall back to the short
        // per-tool-call timeout, killing long workspace builds early.
        const timeoutMs = request?.timeoutMs === 0
            ? 0
            : positiveNumber(request?.timeoutMs, positiveNumber(config?.timeoutMs, DEFAULT_CLI_TIMEOUT_MS));
        const extraEnv = {};
        if (request?.env && typeof request.env === 'object') {
            for (const [key, value] of Object.entries(request.env)) {
                if (typeof value === 'string' && !key.includes('=') && !key.includes('\0') && !value.includes('\0'))
                    extraEnv[key] = value;
            }
        }
        const key = canonicalQueueKey(cwd);
        return await withProjectQueue(key, async () => {
            if (signal?.aborted)
                return { ok: false, text: `Graphify ${operation} cancelled before starting.`, exitCode: null };
            let stat;
            try {
                stat = fs.statSync(cwd);
            }
            catch {
                return { ok: false, text: `Graphify ${operation} failed: project directory does not exist: ${cwd}`, exitCode: null };
            }
            if (!stat.isDirectory()) {
                return { ok: false, text: `Graphify ${operation} failed: ${cwd} is not a directory.`, exitCode: null };
            }
            const runtime = resolveCliRuntime(config);
            if (!runtime.available) {
                return {
                    ok: false,
                    text: `Graphify ${operation} failed: ${runtime.reason}\n\n${runtime.remediation ?? cliRemediation(config)}`,
                    exitCode: null,
                };
            }
            const outcome = await runProcess(runtime.command, [...runtime.args, ...args], {
                cwd,
                env: { ...process.env, ...extraEnv },
                timeoutMs,
                signal,
                onOutput: request?.onOutput,
            });
            const output = composeStreams(outcome.stdout, outcome.stderr);
            if (outcome.spawnError) {
                const spawnError = outcome.spawnError;
                const lines = [`Graphify ${operation} failed to start (${runtime.command}): ${spawnError.message || String(spawnError)}`];
                if (output)
                    lines.push('', output);
                if (spawnError.code === 'ENOENT' || spawnError.code === 'EACCES' || spawnError.code === 'EINVAL' || spawnError.code === 'EPERM') {
                    lines.push('', cliRemediation(config, runtime.source === 'custom'));
                }
                return { ok: false, text: lines.join('\n'), exitCode: null };
            }
            if (outcome.aborted || signal?.aborted) {
                return { ok: false, text: [output, `[Graphify ${operation} cancelled]`].filter(Boolean).join('\n\n'), exitCode: null };
            }
            if (outcome.timedOut) {
                return {
                    ok: false,
                    text: [output, `[Graphify ${operation} timed out after ${timeoutMs} ms]`].filter(Boolean).join('\n\n'),
                    exitCode: null,
                };
            }
            if (outcome.exitCode === 0) {
                return { ok: true, text: output || `Graphify ${operation} completed successfully.`, exitCode: 0 };
            }
            const status = outcome.exitCode !== null ? `exit code ${outcome.exitCode}` : `signal ${outcome.signal ?? 'unknown'}`;
            const lines = [];
            if (output) {
                lines.push(output);
                lines.push('');
            }
            lines.push(`[Graphify ${operation} failed: ${status}]`);
            if (MISSING_EXECUTABLE_PATTERN.test(output))
                lines.push('', cliRemediation(config, runtime.source === 'custom'));
            return { ok: false, text: lines.join('\n'), exitCode: outcome.exitCode ?? null };
        });
    }
    catch (error) {
        return { ok: false, text: `Graphify CLI operation failed: ${errorMessage(error)}`, exitCode: null };
    }
}
/**
 * Builds or updates the graph.
 * - `code` / `update`: `graphify update <projectRoot>` (AST-only, no LLM/API key needed).
 * - `full`: `graphify extract <projectRoot>` (headless AST + semantic LLM pipeline; needs a backend API key).
 */
export async function runGraphifyBuild(config, request) {
    try {
        const mode = request?.mode;
        if (!BUILD_MODES.includes(mode)) {
            return { ok: false, text: `Unknown build mode "${String(mode)}". Allowed: ${BUILD_MODES.join(', ')}.`, exitCode: null };
        }
        const projectRootRaw = typeof request?.projectRoot === 'string' ? request.projectRoot.trim() : '';
        if (!projectRootRaw)
            return { ok: false, text: 'Graphify build failed: "projectRoot" is required.', exitCode: null };
        const projectRoot = path.resolve(projectRootRaw);
        const flags = normalizeBuildFlags(mode, request?.flags);
        if (!flags.ok)
            return { ok: false, text: `Graphify build failed: ${flags.error}`, exitCode: null };
        const operationArgs = mode === 'full' ? ['extract', projectRoot, ...flags.tokens] : ['update', projectRoot, ...flags.tokens];
        const baseTimeout = positiveNumber(config?.timeoutMs, DEFAULT_CLI_TIMEOUT_MS);
        // `timeoutMs: 0` explicitly disables the timeout (used by background jobs;
        // the user cancels those explicitly instead of losing a long workspace build).
        const timeoutMs = request?.timeoutMs === 0
            ? 0
            : positiveNumber(request?.timeoutMs, Math.max(baseTimeout, mode === 'full' ? FULL_TIMEOUT_MS : UPDATE_TIMEOUT_MS));
        const result = await runGraphifyCli(config, {
            operation: mode === 'full' ? 'extract' : 'update',
            args: operationArgs,
            cwd: projectRoot,
            signal: request?.signal,
            timeoutMs,
            onOutput: request?.onOutput,
        });
        if (result.ok)
            recordBuildFreshness(projectRoot, mode, flags.tokens);
        if (!result.ok && mode === 'full' && looksLikeMissingLlmKey(result.text)) {
            return { ...result, text: `${result.text}\n\n${FULL_EXTRACT_HINT}` };
        }
        return result;
    }
    catch (error) {
        return { ok: false, text: `Graphify build failed: ${errorMessage(error)}`, exitCode: null };
    }
}
/**
 * Exports the graph in one of the allowlisted formats. `cwd` is the project root and every
 * path-valued flag must resolve inside it. Remote DB pushes are intentionally not exposed.
 */
export async function runGraphifyExport(config, request) {
    try {
        const projectRootRaw = typeof request?.projectRoot === 'string' ? request.projectRoot.trim() : '';
        if (!projectRootRaw)
            return { ok: false, text: 'Graphify export failed: "projectRoot" is required.', exitCode: null };
        const projectRoot = path.resolve(projectRootRaw);
        const plan = planExportArgs(projectRoot, request?.format, request?.flags);
        if (!plan.ok)
            return { ok: false, text: `Graphify export failed: ${plan.error}`, exitCode: null };
        const format = String(request.format).trim().toLowerCase();
        if (format === 'svg') {
            const guard = inspectSvgExportGuard(projectRoot, plan.args);
            if (guard)
                return guard;
        }
        const timeoutMs = Math.max(positiveNumber(config?.timeoutMs, DEFAULT_CLI_TIMEOUT_MS), EXPORT_TIMEOUT_MS);
        const result = await runGraphifyCli(config, {
            operation: `export ${format}`,
            args: plan.args,
            cwd: projectRoot,
            signal: request?.signal,
            timeoutMs,
        });
        return withSvgExportHint(format, result);
    }
    catch (error) {
        return { ok: false, text: `Graphify export failed: ${errorMessage(error)}`, exitCode: null };
    }
}
const SLOW_CLI_OPERATIONS = new Set(['export', 'tree', 'reflect', 'cluster-only', 'label', 'merge-graphs', 'clone', 'add', 'global', 'provider', 'benchmark', 'diagnose']);
/**
 * Handles non-build `/graphify` subcommands (`export`, `query`, `path`, `explain`, `affected`,
 * `god`, `lookup`/terse actions, `prs`, `tree`, `reflect`, `cluster`, `label`, `section`, `cycles`,
 * `hook`, `adv`, ...). Build/update return an explicit hint that the host command owns them.
 */
export async function runGraphifyCliCommand(config, input, projectRoot, signal) {
    try {
        const projectRootRaw = typeof projectRoot === 'string' && projectRoot.trim() ? projectRoot.trim() : process.cwd();
        const root = path.resolve(projectRootRaw);
        const plan = planGraphifyCliCommand(input, root);
        if (!plan.ok)
            return { ok: false, text: plan.error, exitCode: null };
        const exportFormat = plan.args[0] === 'export' ? (plan.args[1] ?? '') : '';
        if (exportFormat === 'svg') {
            const guard = inspectSvgExportGuard(plan.cwd, plan.args);
            if (guard)
                return guard;
        }
        const baseTimeout = positiveNumber(config?.timeoutMs, DEFAULT_CLI_TIMEOUT_MS);
        const slow = SLOW_CLI_OPERATIONS.has(plan.args[0] ?? '');
        const timeoutMs = slow ? Math.max(baseTimeout, ADVANCED_TIMEOUT_MS) : baseTimeout;
        const result = await runGraphifyCli(config, { operation: plan.operation, args: plan.args, cwd: plan.cwd, signal, timeoutMs });
        return exportFormat === 'svg' ? withSvgExportHint('svg', result) : result;
    }
    catch (error) {
        return { ok: false, text: `Graphify command failed: ${errorMessage(error)}`, exitCode: null };
    }
}
// Exported for tests that want to assert the allowed-flag surface without duplicating literals.
export const BUILD_UPDATE_ALLOWED_FLAGS = UPDATE_BOOL_FLAGS;
export const BUILD_FULL_ALLOWED_FLAGS = [...EXTRACT_BOOL_FLAGS, ...Object.keys(EXTRACT_VALUE_FLAGS)];
