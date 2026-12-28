import type { Context } from '@deepseek-ai/cordis';
/**
 * Runtime skill registration for the DSH-adapted `graphify` skill.
 *
 * Contract verified against the installed DSH 0.4.0-rc.1 runtime
 * (`@deepseek-ai/dsh-skill/src/index.ts` inside the desktop `app.asar`):
 *
 * - `ctx.skills.register(skill)` is synchronous and returns the exact disposer
 *   that removes the contribution (Cordis effect disposer).
 * - `SkillRegistration = Omit<SkillDefinition, 'invocation' | 'provider'> & { invocation?, provider? }`
 *   where `SkillDefinition` carries `name` (kebab-case), `description`
 *   (non-empty), `content` (markdown body after frontmatter), `source`,
 *   optional `whenToUse`, `path`, `resourceBase` and `metadata`.
 * - Omitting `invocation` lets the registry default it to
 *   `{ modelInvocable: true, userInvocable: true }`; omitting `provider` uses
 *   the registry-owned `runtime` provider label.
 * - Same-name runtime registrations within one layer are first-wins: a
 *   duplicate receives a no-op disposer and cannot remove the winner.
 * - `resourceBase: { kind: 'directory', path }` makes the skill loader tell
 *   the model the base directory against which relative references such as
 *   `references/query.md` resolve.
 *
 * The `skills` service is optional in the host composition, so a missing
 * service (or an invalid/missing skill file) never throws: registration fails
 * soft with a warning and returns a no-op disposer.
 */
/** Directory resource base understood by the DSH skill loader. */
export interface GraphifySkillResourceBase {
    readonly kind: 'directory';
    readonly path: string;
}
/** Invocation policy used by DSH skill catalogs (omitted means both true). */
export interface GraphifySkillInvocation {
    readonly modelInvocable: boolean;
    readonly userInvocable: boolean;
}
/** Structural mirror of the DSH 0.4.0-rc.1 runtime skill registration. */
export interface GraphifySkillRegistration {
    readonly name: string;
    readonly description: string;
    readonly whenToUse?: string;
    readonly source: string;
    readonly content: string;
    readonly path?: string;
    readonly resourceBase?: GraphifySkillResourceBase;
    readonly invocation?: GraphifySkillInvocation;
    readonly metadata?: Readonly<Record<string, string>>;
}
/** Minimal surface of the DSH `skills` service used by this provider. */
export interface GraphifySkillsService {
    register(skill: GraphifySkillRegistration): () => void;
}
/** Parsed frontmatter and markdown body of a skill file. */
export interface ParsedGraphifySkill {
    readonly metadata: Readonly<Record<string, string>>;
    readonly name: string;
    readonly description: string;
    readonly whenToUse?: string;
    readonly body: string;
}
interface FrontmatterBlock {
    readonly metadata: Record<string, string>;
    readonly body: string;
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
export declare function splitSkillFrontmatter(text: string): FrontmatterBlock | null;
/**
 * Parse a SKILL.md into the fields DSH skill routing consumes.
 *
 * @param text - raw SKILL.md content.
 * @returns the parsed skill, or `null` when frontmatter is absent or
 *   `name` / `description` / body is empty.
 */
export declare function parseSkillFrontmatter(text: string): ParsedGraphifySkill | null;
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
export declare function registerGraphifySkill(ctx: Context, options: {
    skillDir: string;
}): () => void;
export {};
