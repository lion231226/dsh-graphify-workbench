# dsh-graphify-workbench — Team contracts (v0.1.0)

Goal: a DSH-native plugin that brings **the full Graphify feature surface** into DeepSeek Harness, fused from the best community precedents, installed locally, published to GitHub, listed in the plugin market.

## Ground truth (verified 2026-12-28)

- DSH runtime: **0.4.0-rc.1** (desktop profile), Cordis ~4.3.0, Node >= 22.18.
- Graphify CLI installed: `graphify 0.9.133` at `C:\Users\81521\.local\bin\graphify.exe` (+ `graphify-mcp.exe`). Explicit `~/.local/bin` may not be on PATH of the DSH host — discovery must look there.
- Our repo: `D:\MyProject\研究学习\DSH插件\dsh-graphify-workbench` (git initialized, local branch main; Lead owns commits/push).
- Prior art (read-only, do not edit):
  - QuantumKuba host baseline (source of most `src/` pre-existing files): `..\_repos\_market-graphify\dsh-graphify-plugin` (MIT)
  - clrockrock web page + REST routes: `..\_repos\_market-graphify\dsh-graphify` (`index.js`, `client.js`, `test/`, MIT)
  - Jov3c auto-index / uv provisioning ideas: `..\_repos\_market-graphify\Jov3c-DSH-Graphify` (MIT)
  - Graphify upstream (skill, CLI, MCP): `..\_repos\graphify` (Apache-2.0; version 0.9.133)
  - Research note: `..\graphify-仓库研究与DSH插件化-2026-12-26.md`
- Publish identity: GitHub `lion231226` (gh logged in; repo `dsh-graphify-workbench` free). npm not logged in → market release will use a GitHub Release tarball. Market listing = PR to `awesome-dsh-plugin/awesome-dsh-plugin` (one entry).

## Ownership / write scopes (do not write outside yours)

| Owner | Task | Write scope |
|---|---|---|
| Lead | integration, manifests, docs, tests manifest/packed, installation, publish | `package.json`, `cordis.patch.yml`, `README*`, `CHANGELOG.md`, `NOTICE`, `LICENSE`, `docs/**`, `test/manifest.test.ts`, `test/packed-install.test.ts`, `tsdown.config.ts`, `.github/**`, `pnpm-lock.yaml` |
| host-dev | baseline host on 0.4.0-rc.1, config, runtime discovery, prompt, commands, wiring | `src/index.ts`, `src/tools.ts`, `src/commands.ts`, `src/server-process.ts`, `src/config.ts`, `src/prompt.ts`, `src/status.ts`, `src/project-resolver.ts`, `src/detector.ts`, `src/freshness.ts`, `src/client.ts`, `src/types.ts`, `src/version.ts`, `src/lossless-json.ts`, `src/schema-drift.ts`; delete `src/web-client.ts`, `src/web-command.ts`; existing baseline tests EXCEPT `test/manifest.test.ts`, `test/packed-install.test.ts`, `test/web-client.test.ts` |
| feature-dev | CLI operations, native CLI tools, `/graphify` subcommand parser, DSH skill + provider | `src/cli-ops.ts`, `src/cli-tools.ts`, `src/skill-provider.ts`, `python/**`, `skills/**`, `test/cli-ops.test.ts`, `test/cli-tools.test.ts`, `test/skill.test.ts`, `test/build-e2e.test.ts`, `test/graphify-e2e.test.ts` (only via host-dev? — see task) |
| ui-dev | self-contained Web page, REST routes, locale, icon | `client.js`, `src/web-routes.ts`, `locale/**`, `icon.svg`, `test/web-routes.test.ts`, `test/client.test.ts`, `docs/UI.md` |
| guard-dev | pre-execute guard + soft nudge policy | `src/guard.ts`, `test/guard.test.ts`, `test/guard-policy.test.ts` |
| indexer-dev | optional edit-triggered auto index (debounced) | `src/auto-index.ts`, `test/auto-index.test.ts` |

If you need a change outside your scope: message the Lead instead of editing it. Never run `git commit`, `git push`, `plugin_manager` mutations, or modify the real DSH profile; tests must use temp dirs (`fs.mkdtempSync(path.join(os.tmpdir(), ...))`). Node 24 runs `.ts` natively: tests use `node --test <file>` (no tsx). Build is `pnpm run typecheck` / `pnpm run build` (`tsc` only).

## Frozen module contracts

All modules are TypeScript ESM with `.ts` relative imports. `Config` is exported from `src/config.ts`; `ProjectResolver` from `src/project-resolver.ts`; `ResolvedProject` from `src/types.ts`.

Common logger shape (optional): `{ debug?(...a: unknown[]): void; info?(...a: unknown[]): void; warn?(...a: unknown[]): void }`.

```ts
// src/cli-ops.ts  (feature-dev)
export interface CliOpRequest { operation: string; args: string[]; cwd: string; signal?: AbortSignal; timeoutMs?: number; env?: Record<string, string> }
export interface CliOpResult { ok: boolean; text: string; exitCode: number | null }
export interface BuildRequest { mode: 'code' | 'update' | 'full'; projectRoot: string; flags?: string[]; signal?: AbortSignal }
export async function runGraphifyCli(config: Config, request: CliOpRequest): Promise<CliOpResult>
export async function runGraphifyBuild(config: Config, request: BuildRequest): Promise<CliOpResult>   // code/update → `graphify update`; full → `graphify extract`
export async function runGraphifyExport(config: Config, request: { format: string; projectRoot: string; flags?: string[]; signal?: AbortSignal }): Promise<CliOpResult>
export async function runGraphifyCliCommand(config: Config, input: string, projectRoot: string, signal?: AbortSignal): Promise<CliOpResult>  // `/graphify <subcommand...>`; never handles build/update (host command keeps those)
```

`runGraphifyCli` must be safe when called concurrently: serialize work per canonical project root (module-level promise queue) and honour `signal` (kill child). Never shell-interpolate; use `spawn(command, args, { cwd, windowsHide: true })`. The child is the installed `graphify` (search PATH and `~/.local/bin`), custom `config.cliCommand`, or `uv run --with graphifyy==<version> graphify`. Return stdout+stderr with exit code; do not throw for non-zero exit.

```ts
// src/cli-tools.ts (feature-dev)
export interface CliToolsDeps { config: Config; resolver: ProjectResolver; logger?: Logger }
export function registerCliTools(ctx: Context, deps: CliToolsDeps): () => void
// registers (with ctx.tools.register, fails softly if ctx.tools missing):
//   full mode:   graphify_build, graphify_export, graphify_lookup, graphify_advanced
//   compact:     graphify_build only
// every tool: optional `path` project dir (default session cwd via resolver.resolve({toolContext: exec}));
//   reject explicit path outside the session workspace unless config.allowExternalProjects.
```

```ts
// src/guard.ts (guard-dev)
export interface GraphifyGuardDeps { config: Config; resolver: ProjectResolver; logger?: Logger }
export function registerGraphifyGuard(ctx: Context, deps: GraphifyGuardDeps): () => void
```

```ts
// src/web-routes.ts (ui-dev)
export interface WebRoutesDeps { config: Config; resolver: ProjectResolver; logger?: Logger }
export function registerGraphifyWebRoutes(ctx: Context, deps: WebRoutesDeps): () => void
// ctx.webServer.register({ kind: 'prefix', path: '/graphify-workbench', handler(req, res) })
// GET  /graphify-workbench/api/status?path=<project>
// GET  /graphify-workbench/api/report?path=<project>
// GET  /graphify-workbench/graph.html?path=<project>
// POST /graphify-workbench/api/build  { mode: 'code'|'update'|'full', path? }
// POST /graphify-workbench/api/export { format, path? }
// Use runGraphifyBuild/runGraphifyExport from cli-ops; only allow registered workspace roots
// (ctx.get('workspaceRegistry')?.list() / resolveByPath) unless path is config.cwd / process.cwd.
// Size-cap reads; JSON errors; never shell out.
```

```ts
// src/skill-provider.ts (feature-dev)
export function registerGraphifySkill(ctx: Context, options: { skillDir: string }): () => void
// reads <skillDir>/graphify/SKILL.md and registers a runtime skill "graphify" via ctx.skills
// (register() or registerProvider(); verify the 0.4.0-rc.1 contract from the installed docs).
```

```ts
// src/auto-index.ts (indexer-dev)
export function registerAutoIndex(ctx: Context, deps: { config: Config; resolver: ProjectResolver; logger?: Logger }): () => void
// config.autoIndex = { mode: 'off'|'watch', debounceMs, minIntervalMs }
// watch=true: observe active session projects (agent/created → cwd; optional workspaceRegistry.list()),
// fs.watch(root,{recursive:true}) ignoring graphify-out/node_modules/.git/.dsh; debounce; minimum interval;
// only when graphify-out/graph.json exists; call runGraphifyBuild(config,{mode:'update',projectRoot}). Never throw.
```

## Config additions (host-dev implements in src/config.ts; all consumers rely on these names/defaults)

```ts
guard: { mode: 'off' | 'soft' | 'strict'; nudgeCap: number }              // default { mode: 'soft', nudgeCap: 3 }
autoIndex: { mode: 'off' | 'watch'; debounceMs: number; minIntervalMs: number } // default { mode: 'off', debounceMs: 20000, minIntervalMs: 180000 }
web: { enabled: boolean }                                               // default { enabled: true }
autoProvision: boolean                                                  // default false; true → run `uv tool install "graphifyy[mcp]==<graphifyVersion>"` once when runtime missing
```
(Existing fields stay: command, args, graphifyVersion, cliCommand, cliArgs, graphPath, autoDetect, enablePromptSection, timeoutMs, toolPrefix, toolMode, freshness, reconnect, allowExternalProjects, cwd.)

Other frozen facts: `DEFAULT_GRAPHIFY_VERSION = '0.9.133'`. `/graphify` command stays owned by host-dev (build/update handled with baseline metadata logic; other subcommands delegate to `runGraphifyCliCommand`). `src/index.ts` wires `registerCliTools`, `registerGraphifyGuard`, `registerAutoIndex`, and (via `ctx.inject(['skills'], …)` or optional ctx.get) `registerGraphifySkill(ctx, { skillDir: <packageRoot>/skills })`; `registerGraphifyWebRoutes` only when `config.web.enabled` and webServer is available (`ctx.inject(['webServer'], …)`). All disposers must be released on plugin disposal (`ctx.effect`). `ctx.skills`, `ctx.commands`, `ctx.webServer` injections must be optional (tests mount fake ctx without them).

## Product surface v1

- Native tools: MCP-backed Graphify tools (full: 13; compact: 6) + `graphify_status`, `graphify_capabilities`, `graphify_call`, `graphify_resource`, `graphify_project_resource`; plus CLI-backed `graphify_build`, `graphify_export`, `graphify_lookup`, `graphify_advanced`.
- `/graphify`: status | build [code|update|full] | update | export | query | path | explain | affected | lookup | adv | …
- Web workbench page (sidebar entry + main panel): stats, confidence, god nodes, communities, report preview, graph.html, Build/Update/Full/Export buttons, logs.
- Always-on guidance: dynamic prompt section (only when graph exists), guard (soft nudge / strict first-deny) via `tools/pre-execute`, optional auto-index watcher.
- Skill `graphify` (on-demand): DSH-adapted runbook covering full semantic extraction via DSH `subagent` (when no API key) and labeling/exports; references copied from upstream with attribution.
- Runtime provisioning guidance + optional auto `uv tool install`.

## Definition of done (each owner)

- Your files compile: `pnpm run typecheck` (ignore other owners' stub until integrated — report if it is a stub issue).
- Your tests pass: `node --test test/<your>.test.ts` (use temp dirs, no real profile writes).
- Report back: files changed, commands + results, known limitations, anything the Lead must wire.
- Do not edit package.json/README/cordis.patch/CHANGELOG/NOTICE. Attribution handled by Lead.
