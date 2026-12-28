import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const NOOP_DISPOSER = () => { };
function errorText(error) {
    return error instanceof Error ? error.message : String(error);
}
function unquoteYamlScalar(raw) {
    const value = raw.trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
        return value
            .slice(1, -1)
            .replace(/\\(["\\])/g, '$1')
            .replace(/\\n/g, '\n')
            .replace(/\\t/g, '\t');
    }
    if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
        return value.slice(1, -1).replace(/''/g, "'");
    }
    return value;
}
/**
 * Split a SKILL.md into its YAML frontmatter subset and markdown body.
 *
 * Supports the scalar forms the skill files use: plain, single-quoted,
 * double-quoted, and folded (`>` / `>-` / `>+`) or literal (`|` / `|-` / `|+`)
 * block scalars. Richer YAML (nested maps, lists) is not needed for runtime
 * skill metadata and is ignored. Returns `null` when there is no complete
 * frontmatter block.
 *
 * @param text - raw SKILL.md content (BOM and CRLF tolerated).
 * @returns parsed metadata and body, or `null` when no frontmatter block exists.
 */
export function splitSkillFrontmatter(text) {
    if (typeof text !== 'string')
        return null;
    const source = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).replace(/\r\n?/g, '\n');
    const open = /^---[ \t]*\n/.exec(source);
    if (!open)
        return null;
    const rest = source.slice(open[0].length);
    let blockEnd;
    let bodyStart;
    const immediate = /^---[ \t]*(?:\n|$)/.exec(rest);
    if (immediate) {
        blockEnd = 0;
        bodyStart = immediate[0].length;
    }
    else {
        const close = /\n---[ \t]*(?:\n|$)/.exec(rest);
        if (!close)
            return null;
        blockEnd = close.index;
        bodyStart = close.index + close[0].length;
    }
    const block = rest.slice(0, blockEnd);
    const body = rest.slice(bodyStart).replace(/^\n+/, '');
    const metadata = {};
    let currentKey = null;
    let blockStyle = null;
    for (const rawLine of block.split('\n')) {
        if (currentKey !== null && blockStyle !== null) {
            if (rawLine.trim() === '')
                continue;
            if (/^[ \t]/.test(rawLine)) {
                const line = rawLine.trim();
                const previous = metadata[currentKey];
                metadata[currentKey] =
                    blockStyle === 'folded'
                        ? previous === ''
                            ? line
                            : `${previous} ${line}`
                        : previous === ''
                            ? line
                            : `${previous}\n${line}`;
                continue;
            }
            currentKey = null;
            blockStyle = null;
        }
        if (rawLine.trim() === '' || /^[ \t]*#/.test(rawLine))
            continue;
        const match = /^([A-Za-z][\w-]*):[ \t]*(.*)$/.exec(rawLine);
        if (!match) {
            currentKey = null;
            blockStyle = null;
            continue;
        }
        const key = match[1];
        const value = match[2].trim();
        if (value === '>' || value === '>-' || value === '>+') {
            metadata[key] = '';
            currentKey = key;
            blockStyle = 'folded';
            continue;
        }
        if (value === '|' || value === '|-' || value === '|+') {
            metadata[key] = '';
            currentKey = key;
            blockStyle = 'literal';
            continue;
        }
        currentKey = null;
        blockStyle = null;
        metadata[key] = unquoteYamlScalar(value);
    }
    return { metadata, body };
}
/**
 * Parse a SKILL.md into the fields DSH skill routing consumes.
 *
 * @param text - raw SKILL.md content.
 * @returns the parsed skill, or `null` when frontmatter is absent or
 *   `name` / `description` / body is empty.
 */
export function parseSkillFrontmatter(text) {
    const split = splitSkillFrontmatter(text);
    if (split === null)
        return null;
    const name = (split.metadata.name ?? '').trim();
    const description = (split.metadata.description ?? '').trim();
    const whenToUse = (split.metadata.whenToUse ?? '').trim();
    if (name === '' || description === '' || split.body.trim() === '')
        return null;
    return {
        metadata: split.metadata,
        name,
        description,
        ...(whenToUse !== '' ? { whenToUse } : {}),
        body: split.body,
    };
}
function isSkillsService(value) {
    return (typeof value === 'object' &&
        value !== null &&
        typeof value.register === 'function');
}
function resolveSkillsService(ctx) {
    const holder = ctx;
    if (isSkillsService(holder.skills))
        return holder.skills;
    if (typeof holder.get === 'function') {
        try {
            const service = holder.get('skills');
            if (isSkillsService(service))
                return service;
        }
        catch {
            // `skills` is an optional service; a failed lookup means it is not mounted.
        }
    }
    return undefined;
}
function warn(ctx, message) {
    const holder = ctx;
    let logger = holder.logger;
    if (typeof logger === 'function') {
        try {
            logger = logger('graphify');
        }
        catch {
            logger = undefined;
        }
    }
    const record = logger;
    if (record !== undefined && record !== null && typeof record.warn === 'function') {
        try {
            record.warn(`[dsh-graphify] ${message}`);
        }
        catch {
            // Logging must never break registration or disposal.
        }
    }
}
/**
 * Register the DSH-adapted `graphify` skill from `<skillDir>/graphify/SKILL.md`.
 *
 * Reads and parses the skill file synchronously (the DSH registry requires
 * synchronous registration during plugin apply) and contributes one runtime
 * skill with `resourceBase` pointing at the `skills/graphify` directory so
 * the references resolve against it. Registration is fail-soft: a missing
 * `ctx.skills` service, a missing/invalid SKILL.md, or a registry rejection
 * logs a warning when a logger is available and returns a no-op disposer.
 *
 * The returned disposer is idempotent and removes this exact contribution.
 * If another runtime registration already owns the name `graphify`, the DSH
 * registry keeps the first winner and hands back a no-op disposer, so
 * disposing the duplicate cannot remove the winner.
 *
 * @param ctx - Cordis context; `skills` may be injected or absent.
 * @param options - `skillDir` is the directory that contains `graphify/SKILL.md`
 *   (the package root's `skills` directory).
 * @returns a disposer that unregisters the skill contribution.
 */
export function registerGraphifySkill(ctx, options) {
    const skills = resolveSkillsService(ctx);
    if (skills === undefined)
        return NOOP_DISPOSER;
    const skillDir = typeof options?.skillDir === 'string' ? options.skillDir.trim() : '';
    if (skillDir === '') {
        warn(ctx, 'registerGraphifySkill called without skillDir; skill "graphify" not registered');
        return NOOP_DISPOSER;
    }
    const graphifyDir = resolve(skillDir, 'graphify');
    const skillFile = join(graphifyDir, 'SKILL.md');
    let text;
    try {
        text = readFileSync(skillFile, 'utf8');
    }
    catch (error) {
        warn(ctx, `cannot read skill file ${skillFile} (${errorText(error)}); skill "graphify" not registered`);
        return NOOP_DISPOSER;
    }
    let parsed;
    try {
        parsed = parseSkillFrontmatter(text);
    }
    catch (error) {
        warn(ctx, `cannot parse ${skillFile} (${errorText(error)}); skill "graphify" not registered`);
        return NOOP_DISPOSER;
    }
    if (parsed === null) {
        warn(ctx, `skill file ${skillFile} has no valid frontmatter (name, description) or empty body; skill "graphify" not registered`);
        return NOOP_DISPOSER;
    }
    let remove;
    try {
        remove = skills.register({
            name: parsed.name,
            description: parsed.description,
            ...(parsed.whenToUse !== undefined ? { whenToUse: parsed.whenToUse } : {}),
            source: 'runtime',
            content: parsed.body,
            path: skillFile,
            resourceBase: { kind: 'directory', path: graphifyDir },
        });
    }
    catch (error) {
        warn(ctx, `skill registry rejected "${parsed.name}": ${errorText(error)}; skill not registered`);
        return NOOP_DISPOSER;
    }
    if (typeof remove !== 'function') {
        warn(ctx, `skill registry did not return a disposer for "${parsed.name}"; skill not registered`);
        return NOOP_DISPOSER;
    }
    const removeFn = remove;
    let disposed = false;
    return () => {
        if (disposed)
            return;
        disposed = true;
        try {
            removeFn();
        }
        catch (error) {
            warn(ctx, `failed to dispose skill "${parsed.name}": ${errorText(error)}`);
        }
    };
}
