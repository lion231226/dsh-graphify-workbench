import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { Config } from '../src/config.ts'
import { ProjectResolver } from '../src/project-resolver.ts'
import { ADVANCED_ACTIONS, FULL_TIMEOUT_MS } from '../src/cli-ops.ts'
import { registerCliTools, type CliToolOutput } from '../src/cli-tools.ts'
import type { ToolDefinition, ToolRunContext } from '../src/types.ts'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

after(() => {
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch {
      // Best-effort cleanup of temp dirs only.
    }
  }
})

// ---------------------------------------------------------------------------
// Harness: temp workspace + fake Graphify CLI invoked through Node
// ---------------------------------------------------------------------------

interface FakeCliOptions {
  exitCode?: number
  stdout?: string
  stderr?: string
  delayMs?: number
}

interface FakeCli {
  dir: string
  scriptPath: string
  logPath: string
}

interface FakeCall {
  event: 'start' | 'end'
  argv: string[]
  cwd: string
}

function installFakeCli(options: FakeCliOptions = {}): FakeCli {
  const dir = makeTempDir('gf-tool-fake-')
  const logPath = path.join(dir, 'calls.jsonl')
  const scriptPath = path.join(dir, 'fake-graphify-cli.mjs')
  const cfg = {
    exitCode: options.exitCode ?? 0,
    stdout: options.stdout ?? '',
    stderr: options.stderr ?? '',
    delayMs: options.delayMs ?? 0,
  }
  const lines = [
    "import fs from 'node:fs'",
    `const cfg = ${JSON.stringify(cfg)}`,
    `const logPath = ${JSON.stringify(logPath)}`,
    "const argv = process.argv.slice(2)",
    "fs.appendFileSync(logPath, JSON.stringify({ event: 'start', argv, cwd: process.cwd() }) + '\\n')",
    "const delay = Number(process.env.FAKE_CLI_DELAY_MS ?? cfg.delayMs ?? 0)",
    "const exitCode = Number(process.env.FAKE_CLI_EXIT_CODE ?? cfg.exitCode ?? 0)",
    "const stdout = process.env.FAKE_CLI_STDOUT ?? cfg.stdout ?? ''",
    "const stderr = process.env.FAKE_CLI_STDERR ?? cfg.stderr ?? ''",
    "const finish = () => { if (stdout) process.stdout.write(stdout); if (stderr) process.stderr.write(stderr); fs.appendFileSync(logPath, JSON.stringify({ event: 'end', argv, cwd: process.cwd() }) + '\\n'); process.exit(exitCode) }",
    "if (delay > 0) setTimeout(finish, delay); else finish()",
  ]
  fs.writeFileSync(scriptPath, lines.join('\n'), 'utf8')
  return { dir, scriptPath, logPath }
}

function starts(logPath: string): FakeCall[] {
  if (!fs.existsSync(logPath)) return []
  return fs
    .readFileSync(logPath, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as FakeCall)
    .filter((call) => call.event === 'start')
}

function samePath(a: string, b: string): boolean {
  const left = path.resolve(a)
  const right = path.resolve(b)
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

function makeConfig(workspace: string, scriptPath: string, overrides: Record<string, unknown> = {}): Config {
  return Config({
    command: 'auto',
    cliCommand: process.execPath,
    cliArgs: [scriptPath],
    cwd: workspace,
    autoDetect: true,
    allowExternalProjects: false,
    toolMode: 'full',
    timeoutMs: 15_000,
    ...overrides,
  })
}

function makeExec(cwd: string, signal: AbortSignal = new AbortController().signal): ToolRunContext {
  return { signal, agent: { session: { header: { cwd } } } }
}

interface Mounted {
  ctx: Context
  tools: Map<string, ToolDefinition>
  dispose: () => void
  loggerWarnings: string[]
}

function mount(config: Config, options: { register?: (def: ToolDefinition) => () => void } = {}): Mounted {
  const tools = new Map<string, ToolDefinition>()
  const loggerWarnings: string[] = []
  const ctx = {
    tools: {
      register(def: ToolDefinition) {
        if (options.register) return options.register(def)
        tools.set(def.name, def)
        return () => {
          tools.delete(def.name)
        }
      },
    },
  } as unknown as Context
  const dispose = registerCliTools(ctx, { config, resolver: new ProjectResolver(config), logger: { warn: (...args: unknown[]) => loggerWarnings.push(args.map(String).join(' ')) } })
  return { ctx, tools, dispose, loggerWarnings }
}

interface Harness {
  workspace: string
  outside: string
  cli: FakeCli
  config: Config
}

function createHarness(cliOptions: FakeCliOptions = {}, configOverrides: Record<string, unknown> = {}): Harness {
  const cli = installFakeCli(cliOptions)
  const workspace = makeTempDir('gf-tool-ws-')
  const outside = makeTempDir('gf-tool-outside-')
  const config = makeConfig(workspace, cli.scriptPath, configOverrides)
  return { workspace, outside, cli, config }
}

async function callTool(tool: ToolDefinition, args: Record<string, unknown>, exec: ToolRunContext): Promise<CliToolOutput> {
  return (await tool.execute(args, exec)) as CliToolOutput
}

function getTool(mounted: Mounted, name: string): ToolDefinition {
  const tool = mounted.tools.get(name)
  assert.ok(tool, `tool ${name} should be registered`)
  return tool!
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

describe('registerCliTools: registration surface', () => {
  it('registers all four CLI tools in full mode with the DSH ToolDefinition shape', () => {
    const harness = createHarness()
    const mounted = mount(harness.config)
    assert.deepEqual([...mounted.tools.keys()].sort(), ['graphify_advanced', 'graphify_build', 'graphify_export', 'graphify_lookup'])

    for (const tool of mounted.tools.values()) {
      assert.equal(typeof tool.name, 'string')
      assert.equal(typeof tool.description, 'string')
      assert.ok(tool.description && tool.description.length > 40, `${tool.name} needs a useful description`)
      assert.equal(tool.parameters?.type, 'object')
      assert.equal(typeof tool.parameters?.properties, 'object')
      assert.ok(Array.isArray(tool.parameters?.required ?? []))
      assert.equal(tool.output.schema.type, 'object')
      assert.equal(tool.output.schema.properties?.text?.type, 'string')
      assert.equal(tool.output.schema.properties?.isError?.type, 'boolean')
      assert.deepEqual(tool.output.schema.required, ['text'])
      assert.equal(typeof tool.output.render, 'function')
      assert.equal(typeof tool.execute, 'function')
      assert.equal(typeof tool.timeoutMs, 'number')
      assert.ok((tool.timeoutMs ?? 0) > 0)
      assert.deepEqual(tool.output.render({}, { text: 'rendered text', isError: false }), [{ type: 'text', text: 'rendered text' }])
    }

    const build = getTool(mounted, 'graphify_build')
    assert.ok((build.timeoutMs ?? 0) >= FULL_TIMEOUT_MS)
    getTool(mounted, 'graphify_export')
    assert.equal(getTool(mounted, 'graphify_lookup').timeoutMs, 15_000)

    const advanced = getTool(mounted, 'graphify_advanced')
    assert.deepEqual(advanced.parameters?.properties?.action?.enum, [...ADVANCED_ACTIONS])
    assert.deepEqual(advanced.parameters?.required, ['action'])
    for (const key of ['question', 'answer', 'type', 'outcome', 'correction', 'nodes', 'url', 'branch', 'out', 'graph', 'tag', 'provider', 'base_url', 'env_key']) {
      assert.ok(advanced.parameters?.properties?.[key], `graphify_advanced should expose ${key}`)
    }
  })

  it('registers only graphify_build in compact tool mode', () => {
    const harness = createHarness({}, { toolMode: 'compact' })
    const mounted = mount(harness.config)
    assert.deepEqual([...mounted.tools.keys()], ['graphify_build'])
    mounted.dispose()
    assert.equal(mounted.tools.size, 0)
  })

  it('unregisters every tool on dispose and tolerates repeated disposal', () => {
    const harness = createHarness()
    const mounted = mount(harness.config)
    assert.equal(mounted.tools.size, 4)
    mounted.dispose()
    assert.equal(mounted.tools.size, 0)
    mounted.dispose()
    assert.equal(mounted.tools.size, 0)
  })

  it('fails softly when ctx.tools is missing or broken', () => {
    const harness = createHarness()
    const deps = { config: harness.config, resolver: new ProjectResolver(harness.config) }
    for (const ctx of [{} as Context, { tools: {} } as unknown as Context]) {
      const dispose = registerCliTools(ctx, deps)
      assert.equal(typeof dispose, 'function')
      dispose()
    }
    const throwingCtx = {
      get tools(): never {
        throw new Error('tools service is not available')
      },
    } as unknown as Context
    const dispose = registerCliTools(throwingCtx, deps)
    assert.equal(typeof dispose, 'function')
    dispose()
  })

  it('registers and disposes cleanly on a real Cordis Context with a tools service', () => {
    const harness = createHarness()
    const ctx = new Context()
    const registered = new Map<string, ToolDefinition>()
    ctx.provide('tools')
    ctx.tools = {
      register(def: ToolDefinition) {
        registered.set(def.name, def)
        return () => {
          registered.delete(def.name)
        }
      },
    }
    const dispose = registerCliTools(ctx, { config: harness.config, resolver: new ProjectResolver(harness.config) })
    assert.deepEqual([...registered.keys()].sort(), ['graphify_advanced', 'graphify_build', 'graphify_export', 'graphify_lookup'])

    // A real Cordis Context without the tools service must not throw on registration.
    const bare = new Context()
    const bareDispose = registerCliTools(bare, { config: harness.config, resolver: new ProjectResolver(harness.config) })
    assert.equal(typeof bareDispose, 'function')
    bareDispose()

    dispose()
    assert.equal(registered.size, 0)
  })

  it('continues registration when one tool registration throws and logs a warning', () => {
    const harness = createHarness()
    const registered = new Map<string, ToolDefinition>()
    const warnings: string[] = []
    const ctx = {
      tools: {
        register(def: ToolDefinition) {
          if (def.name === 'graphify_export') throw new Error('name collision')
          registered.set(def.name, def)
          return () => {
            registered.delete(def.name)
          }
        },
      },
    } as unknown as Context
    const dispose = registerCliTools(ctx, {
      config: harness.config,
      resolver: new ProjectResolver(harness.config),
      logger: { warn: (...args: unknown[]) => warnings.push(args.map(String).join(' ')) },
    })
    assert.deepEqual([...registered.keys()].sort(), ['graphify_advanced', 'graphify_build', 'graphify_lookup'])
    assert.ok(warnings.some((line) => line.includes('graphify_export')))
    dispose()
    assert.equal(registered.size, 0)
  })
})

// ---------------------------------------------------------------------------
// graphify_build
// ---------------------------------------------------------------------------

describe('graphify_build tool', () => {
  it('defaults to code mode (graphify update) on the session workspace', async () => {
    const harness = createHarness({ stdout: 'update-output' })
    const mounted = mount(harness.config)
    const result = await callTool(getTool(mounted, 'graphify_build'), {}, makeExec(harness.workspace))
    assert.equal(result.isError, false)
    assert.match(result.text, /succeeded/)
    assert.match(result.text, /update-output/)
    assert.deepEqual(Object.keys(result).sort(), ['isError', 'text'])
    assert.ok(JSON.parse(JSON.stringify(result)).text.includes('succeeded'))

    const calls = starts(harness.cli.logPath)
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].argv, ['update', harness.workspace])
    assert.ok(samePath(calls[0].cwd, harness.workspace))
  })

  it('maps mode=full to graphify extract and forwards allowlisted flags', async () => {
    const harness = createHarness({ stdout: 'extract-output' })
    const mounted = mount(harness.config)
    const result = await callTool(
      getTool(mounted, 'graphify_build'),
      { mode: 'full', flags: ['--backend=deepseek', '--max-workers=4', '--code-only'] },
      makeExec(harness.workspace)
    )
    assert.equal(result.isError, false)
    assert.match(result.text, /full extraction/)
    assert.match(result.text, /extract-output/)
    assert.deepEqual(starts(harness.cli.logPath)[0].argv, ['extract', harness.workspace, '--backend', 'deepseek', '--max-workers', '4', '--code-only'])
  })

  it('rejects invalid modes, bad flag types and disallowed flags before spawning', async () => {
    const harness = createHarness()
    const mounted = mount(harness.config)
    const build = getTool(mounted, 'graphify_build')
    const exec = makeExec(harness.workspace)

    const badMode = await callTool(build, { mode: 'nonsense' }, exec)
    assert.equal(badMode.isError, true)
    assert.match(badMode.text, /Invalid mode/)

    const badFlags = await callTool(build, { flags: '--force' }, exec)
    assert.equal(badFlags.isError, true)
    assert.match(badFlags.text, /array of strings/)

    const disallowed = await callTool(build, { mode: 'code', flags: ['--no-viz'] }, exec)
    assert.equal(disallowed.isError, true)
    assert.match(disallowed.text, /not allowed for graphify update/)

    const disallowedFull = await callTool(build, { mode: 'full', flags: ['--out=/tmp/elsewhere'] }, exec)
    assert.equal(disallowedFull.isError, true)
    assert.match(disallowedFull.text, /not allowed for graphify extract/)

    assert.equal(starts(harness.cli.logPath).length, 0)
  })

  it('appends DSH-specific LLM-key guidance when full extraction has no backend key', async () => {
    const harness = createHarness({
      exitCode: 1,
      stderr: 'error: no LLM API key found (2 doc/paper/image file(s) need semantic extraction). Set GEMINI_API_KEY or GOOGLE_API_KEY (gemini), DEEPSEEK_API_KEY (deepseek), or pass --backend.',
    })
    const mounted = mount(harness.config)
    const result = await callTool(getTool(mounted, 'graphify_build'), { mode: 'full' }, makeExec(harness.workspace))
    assert.equal(result.isError, true)
    assert.match(result.text, /failed for/)
    assert.match(result.text, /exit code 1/)
    assert.match(result.text, /DEEPSEEK_API_KEY/)
    assert.match(result.text, /`graphify` skill/)
    assert.match(result.text, /subagents/)
    assert.match(result.text, /--backend=deepseek/)
  })

  it('resolves a relative path inside the session workspace', async () => {
    const harness = createHarness({ stdout: 'ok' })
    const mounted = mount(harness.config)
    const sub = path.join(harness.workspace, 'packages', 'sub')
    fs.mkdirSync(sub, { recursive: true })
    const result = await callTool(getTool(mounted, 'graphify_build'), { path: 'packages/sub' }, makeExec(harness.workspace))
    assert.equal(result.isError, false, result.text)
    assert.deepEqual(starts(harness.cli.logPath)[0].argv, ['update', sub])
  })

  it('blocks an explicit path outside the session workspace unless allowExternalProjects is true', async () => {
    const workspace = makeTempDir('gf-tool-ws-')
    const outside = makeTempDir('gf-tool-outside-')
    const cli = installFakeCli({ stdout: 'ok' })
    const strictConfig = makeConfig(workspace, cli.scriptPath)
    const strict = mount(strictConfig)
    const blocked = await callTool(getTool(strict, 'graphify_build'), { path: outside }, makeExec(workspace))
    assert.equal(blocked.isError, true)
    assert.match(blocked.text, /Access to external project path/)
    assert.match(blocked.text, /blocked/)
    assert.match(blocked.text, /allowExternalProjects: true/)

    const relativeEscape = await callTool(getTool(strict, 'graphify_build'), { path: '../' + path.basename(outside) }, makeExec(workspace))
    assert.equal(relativeEscape.isError, true)
    assert.match(relativeEscape.text, /blocked/)
    assert.equal(starts(cli.logPath).length, 0, 'blocked paths must not spawn the CLI')

    const allowedConfig = makeConfig(workspace, cli.scriptPath, { allowExternalProjects: true })
    const allowed = mount(allowedConfig)
    const ok = await callTool(getTool(allowed, 'graphify_build'), { path: outside }, makeExec(workspace))
    assert.equal(ok.isError, false, ok.text)
    const calls = starts(cli.logPath)
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].argv, ['update', outside])
  })

  it('reports non-string or missing paths and unavailable runtimes without throwing', async () => {
    const harness = createHarness()
    const mounted = mount(harness.config)
    const build = getTool(mounted, 'graphify_build')
    const exec = makeExec(harness.workspace)

    const badPath = await callTool(build, { path: 42 }, exec)
    assert.equal(badPath.isError, true)
    assert.match(badPath.text, /"path" must be a string/)

    const missingPath = await callTool(build, { path: 'no-such-dir' }, exec)
    assert.equal(missingPath.isError, true)
    assert.match(missingPath.text, /does not exist/)
    assert.equal(starts(harness.cli.logPath).length, 0)

    const cliDir = makeTempDir('gf-tool-missing-cli-')
    const missingConfig = Config({ command: 'auto', cwd: harness.workspace, cliCommand: path.join(cliDir, 'missing-graphify.exe'), timeoutMs: 5000 })
    const missingMount = mount(missingConfig)
    const unavailable = await callTool(getTool(missingMount, 'graphify_build'), {}, exec)
    assert.equal(unavailable.isError, true)
    assert.match(unavailable.text, /does not exist/)
    assert.ok(unavailable.text.includes("uv tool install 'graphifyy[mcp]==0.9.133'"))
  })

  it('falls back to resolver config.cwd when the exec context has no agent cwd', async () => {
    const harness = createHarness({ stdout: 'ok' })
    const mounted = mount(harness.config)
    const result = await callTool(getTool(mounted, 'graphify_build'), {}, { signal: new AbortController().signal })
    assert.equal(result.isError, false, result.text)
    assert.deepEqual(starts(harness.cli.logPath)[0].argv, ['update', harness.workspace])
  })
})

// ---------------------------------------------------------------------------
// graphify_export
// ---------------------------------------------------------------------------

describe('graphify_export tool', () => {
  it('runs an allowlisted export with contained flags', async () => {
    const harness = createHarness({ stdout: 'exported html' })
    const mounted = mount(harness.config)
    const result = await callTool(
      getTool(mounted, 'graphify_export'),
      { format: 'html', flags: ['--no-viz', '--node-limit=100', '--graph=graphify-out/graph.json'] },
      makeExec(harness.workspace)
    )
    assert.equal(result.isError, false, result.text)
    assert.match(result.text, /export \(html\) succeeded/)
    assert.match(result.text, /exported html/)
    const call = starts(harness.cli.logPath)[0]
    assert.deepEqual(call.argv, ['export', 'html', '--no-viz', '--node-limit', '100', '--graph', path.join(harness.workspace, 'graphify-out', 'graph.json')])
    assert.ok(samePath(call.cwd, harness.workspace))
  })

  it('rejects invalid formats, escapes, blocked push flags and bad flag types without spawning', async () => {
    const harness = createHarness()
    const mounted = mount(harness.config)
    const exportTool = getTool(mounted, 'graphify_export')
    const exec = makeExec(harness.workspace)

    const missing = await callTool(exportTool, {}, exec)
    assert.equal(missing.isError, true)
    assert.match(missing.text, /Invalid format/)

    const badFormat = await callTool(exportTool, { format: 'pdf' }, exec)
    assert.equal(badFormat.isError, true)
    assert.match(badFormat.text, /Allowed: html, svg, graphml, obsidian, wiki, callflow-html, neo4j, falkordb/)

    const escape = await callTool(exportTool, { format: 'callflow-html', flags: ['--output=../evil.html'] }, exec)
    assert.equal(escape.isError, true)
    assert.match(escape.text, /inside the project root/)

    const absoluteEscape = await callTool(exportTool, { format: 'callflow-html', flags: [`--output=${path.join(harness.outside, 'evil.html')}`] }, exec)
    assert.equal(absoluteEscape.isError, true)
    assert.match(absoluteEscape.text, /inside the project root/)

    const push = await callTool(exportTool, { format: 'neo4j', flags: ['--push=bolt://localhost:7687'] }, exec)
    assert.equal(push.isError, true)
    assert.match(push.text, /blocked/)

    const badFlags = await callTool(exportTool, { format: 'html', flags: '--no-viz' }, exec)
    assert.equal(badFlags.isError, true)
    assert.match(badFlags.text, /array of strings/)

    const unknownFlag = await callTool(exportTool, { format: 'svg', flags: ['--no-viz'] }, exec)
    assert.equal(unknownFlag.isError, true)
    assert.match(unknownFlag.text, /not allowed for graphify export svg/)

    assert.equal(starts(harness.cli.logPath).length, 0)
  })

  it('blocks an external project path', async () => {
    const harness = createHarness()
    const mounted = mount(harness.config)
    const result = await callTool(getTool(mounted, 'graphify_export'), { format: 'wiki', path: harness.outside }, makeExec(harness.workspace))
    assert.equal(result.isError, true)
    assert.match(result.text, /Access to external project path/)
    assert.equal(starts(harness.cli.logPath).length, 0)
  })
})

// ---------------------------------------------------------------------------
// graphify_lookup
// ---------------------------------------------------------------------------

describe('graphify_lookup tool', () => {
  it('maps actions to terse subcommands and returns raw graph output', async () => {
    const harness = createHarness({ stdout: 'src/app.ts:2  export function totalPrice(items: number[]): number { return sumAll(items) + add(1, 2) }' })
    const mounted = mount(harness.config)
    const lookup = getTool(mounted, 'graphify_lookup')
    const exec = makeExec(harness.workspace)

    const def = await callTool(lookup, { action: 'def', name: 'totalPrice' }, exec)
    assert.equal(def.isError, false, def.text)
    assert.equal(def.text, 'src/app.ts:2  export function totalPrice(items: number[]): number { return sumAll(items) + add(1, 2) }')

    const callers = await callTool(lookup, { action: 'callers', name: 'totalPrice', depth: 2 }, exec)
    assert.equal(callers.isError, false, callers.text)

    const chain = await callTool(lookup, { action: 'chain', name: 'login', target: 'logout' }, exec)
    assert.equal(chain.isError, false, chain.text)

    assert.deepEqual(
      starts(harness.cli.logPath).map((call) => call.argv),
      [
        ['def', 'totalPrice'],
        ['callers', 'totalPrice', '--depth', '2'],
        ['chain', 'login', 'logout'],
      ]
    )
  })

  it('rejects invalid actions, cross-action fields and flag-shaped names before spawning', async () => {
    const harness = createHarness()
    const mounted = mount(harness.config)
    const lookup = getTool(mounted, 'graphify_lookup')
    const exec = makeExec(harness.workspace)

    const missingAction = await callTool(lookup, { name: 'x' }, exec)
    assert.equal(missingAction.isError, true)
    assert.match(missingAction.text, /Invalid action/)

    const badAction = await callTool(lookup, { action: 'grep', name: 'x' }, exec)
    assert.equal(badAction.isError, true)
    assert.match(badAction.text, /Invalid action/)

    const chainNoTarget = await callTool(lookup, { action: 'chain', name: 'login' }, exec)
    assert.equal(chainNoTarget.isError, true)
    assert.match(chainNoTarget.text, /requires "target"/)

    const targetOnDef = await callTool(lookup, { action: 'def', name: 'x', target: 'y' }, exec)
    assert.equal(targetOnDef.isError, true)
    assert.match(targetOnDef.text, /only valid for lookup action "chain"/)

    const depthOnDef = await callTool(lookup, { action: 'def', name: 'x', depth: 2 }, exec)
    assert.equal(depthOnDef.isError, true)
    assert.match(depthOnDef.text, /only valid for lookup action "callers"/)

    const badDepth = await callTool(lookup, { action: 'callers', name: 'x', depth: 50 }, exec)
    assert.equal(badDepth.isError, true)
    assert.match(badDepth.text, /from 1 to 10/)

    const stringDepth = await callTool(lookup, { action: 'callers', name: 'x', depth: '2' }, exec)
    assert.equal(stringDepth.isError, true)

    const flagName = await callTool(lookup, { action: 'def', name: '--graph=/etc/passwd' }, exec)
    assert.equal(flagName.isError, true)
    assert.match(flagName.text, /must not start with "-"/)

    const newlineName = await callTool(lookup, { action: 'def', name: 'a\nb' }, exec)
    assert.equal(newlineName.isError, true)

    const missingName = await callTool(lookup, { action: 'def' }, exec)
    assert.equal(missingName.isError, true)

    assert.equal(starts(harness.cli.logPath).length, 0)
  })

  it('blocks an external path and reports CLI failure as isError', async () => {
    const harness = createHarness({ exitCode: 4, stderr: 'No unique node match for totalPrice' })
    const mounted = mount(harness.config)
    const lookup = getTool(mounted, 'graphify_lookup')

    const blocked = await callTool(lookup, { action: 'def', name: 'x', path: harness.outside }, makeExec(harness.workspace))
    assert.equal(blocked.isError, true)
    assert.match(blocked.text, /Access to external project path/)
    assert.equal(starts(harness.cli.logPath).length, 0)

    const failed = await callTool(lookup, { action: 'def', name: 'totalPrice' }, makeExec(harness.workspace))
    assert.equal(failed.isError, true)
    assert.match(failed.text, /Graphify lookup \(def\) failed/)
    assert.match(failed.text, /exit code 4/)
    assert.match(failed.text, /No unique node match/)
  })
})

// ---------------------------------------------------------------------------
// graphify_advanced
// ---------------------------------------------------------------------------

describe('graphify_advanced tool', () => {
  it('runs save-result with structured fields and returns the CLI output', async () => {
    const harness = createHarness({ stdout: 'Saved to graphify-out/memory/q1.json' })
    const mounted = mount(harness.config)
    const advanced = getTool(mounted, 'graphify_advanced')
    const result = await callTool(
      advanced,
      {
        action: 'save-result',
        question: 'Where is auth?',
        answer: 'In src/auth.ts.',
        type: 'query',
        outcome: 'useful',
        nodes: ['Auth', 'login'],
        memory_dir: 'graphify-out/memory',
      },
      makeExec(harness.workspace)
    )
    assert.equal(result.isError, false, result.text)
    assert.match(result.text, /Saved to graphify-out\/memory\/q1\.json/)
    const call = starts(harness.cli.logPath)[0]
    assert.deepEqual(call.argv, [
      'save-result',
      '--question',
      'Where is auth?',
      '--answer',
      'In src/auth.ts.',
      '--type',
      'query',
      '--outcome',
      'useful',
      '--nodes',
      'Auth',
      'login',
      '--memory-dir',
      path.join(harness.workspace, 'graphify-out', 'memory'),
    ])
    assert.ok(samePath(call.cwd, harness.workspace))
  })

  it('validates action-specific fields and types before spawning', async () => {
    const harness = createHarness()
    const mounted = mount(harness.config)
    const advanced = getTool(mounted, 'graphify_advanced')
    const exec = makeExec(harness.workspace)

    const missingAction = await callTool(advanced, {}, exec)
    assert.equal(missingAction.isError, true)
    assert.match(missingAction.text, /"action" is required/)

    const unknownAction = await callTool(advanced, { action: 'shell' }, exec)
    assert.equal(unknownAction.isError, true)
    assert.match(unknownAction.text, /Unknown advanced action "shell"/)

    const missingAnswer = await callTool(advanced, { action: 'save-result', question: 'Q?' }, exec)
    assert.equal(missingAnswer.isError, true)
    assert.match(missingAnswer.text, /"answer"/)

    const misplaced = await callTool(advanced, { action: 'tree', question: 'Q' }, exec)
    assert.equal(misplaced.isError, true)
    assert.match(misplaced.text, /not valid for action "tree"/)

    const wrongType = await callTool(advanced, { action: 'save-result', question: 7, answer: 'A' }, exec)
    assert.equal(wrongType.isError, true)
    assert.match(wrongType.text, /"question" must be a string/)

    const wrongBool = await callTool(advanced, { action: 'diagnose', json: 'yes' }, exec)
    assert.equal(wrongBool.isError, true)
    assert.match(wrongBool.text, /"json" must be a boolean/)

    const wrongNodes = await callTool(advanced, { action: 'save-result', question: 'Q?', answer: 'A', nodes: 'Auth' }, exec)
    assert.equal(wrongNodes.isError, true)
    assert.match(wrongNodes.text, /array of strings/)

    const orphanCorrection = await callTool(advanced, { action: 'save-result', question: 'Q?', answer: 'A', correction: 'fix' }, exec)
    assert.equal(orphanCorrection.isError, true)
    assert.match(orphanCorrection.text, /correction.*corrected/)

    assert.equal(starts(harness.cli.logPath).length, 0)
  })

  it('contains advanced paths (tree/reflect/merge-graphs/global/add-url) inside the project', async () => {
    const harness = createHarness({ stdout: 'advanced ok' })
    const mounted = mount(harness.config)
    const advanced = getTool(mounted, 'graphify_advanced')
    const exec = makeExec(harness.workspace)

    const tree = await callTool(advanced, { action: 'tree', out: 'graphify-out/tree.html', max_children: 50, label: 'Demo' }, exec)
    assert.equal(tree.isError, false, tree.text)

    const merge = await callTool(advanced, { action: 'merge-graphs', graphs: ['graphify-out/a.json', 'graphify-out/b.json'], out: 'graphify-out/merged.json' }, exec)
    assert.equal(merge.isError, false, merge.text)

    const globalAdd = await callTool(advanced, { action: 'global-add', graph: 'graphify-out/graph.json', tag: 'repo-a' }, exec)
    assert.equal(globalAdd.isError, false, globalAdd.text)

    const list = await callTool(advanced, { action: 'global-list' }, exec)
    assert.equal(list.isError, false, list.text)

    const addUrl = await callTool(advanced, { action: 'add-url', url: 'https://example.com/article', author: 'Ada', dir: 'raw' }, exec)
    assert.equal(addUrl.isError, false, addUrl.text)

    const calls = starts(harness.cli.logPath).map((call) => call.argv)
    assert.deepEqual(calls[0], ['tree', '--output', path.join(harness.workspace, 'graphify-out', 'tree.html'), '--max-children', '50', '--label', 'Demo'])
    assert.deepEqual(calls[1], ['merge-graphs', path.join(harness.workspace, 'graphify-out', 'a.json'), path.join(harness.workspace, 'graphify-out', 'b.json'), '--out', path.join(harness.workspace, 'graphify-out', 'merged.json')])
    assert.deepEqual(calls[2], ['global', 'add', path.join(harness.workspace, 'graphify-out', 'graph.json'), '--as', 'repo-a'])
    assert.deepEqual(calls[3], ['global', 'list'])
    assert.deepEqual(calls[4], ['add', 'https://example.com/article', '--author', 'Ada', '--dir', path.join(harness.workspace, 'raw')])

    const beforeEach = starts(harness.cli.logPath).length
    const escapeTree = await callTool(advanced, { action: 'tree', out: '../tree.html' }, exec)
    assert.equal(escapeTree.isError, true)
    assert.match(escapeTree.text, /inside the project root/)
    const escapeMerge = await callTool(advanced, { action: 'merge-graphs', graphs: ['graphify-out/a.json', '../outside/b.json'] }, exec)
    assert.equal(escapeMerge.isError, true)
    assert.match(escapeMerge.text, /inside the project root/)
    const escapeGlobal = await callTool(advanced, { action: 'global-add', graph: '../outside/graph.json' }, exec)
    assert.equal(escapeGlobal.isError, true)
    const escapeAdd = await callTool(advanced, { action: 'add-url', url: 'https://example.com/a', dir: '../outside' }, exec)
    assert.equal(escapeAdd.isError, true)
    const escapeReflect = await callTool(advanced, { action: 'reflect', out: '../LESSONS.md' }, exec)
    assert.equal(escapeReflect.isError, true)
    assert.equal(starts(harness.cli.logPath).length, beforeEach, 'escaped paths must not spawn the CLI')
  })

  it('handles clone-repo cache default vs explicit project-contained out and URL validation', async () => {
    const harness = createHarness({ stdout: 'cloned' })
    const mounted = mount(harness.config)
    const advanced = getTool(mounted, 'graphify_advanced')
    const exec = makeExec(harness.workspace)

    const defaultOut = await callTool(advanced, { action: 'clone-repo', url: 'https://github.com/owner/repo', branch: 'main' }, exec)
    assert.equal(defaultOut.isError, false, defaultOut.text)

    const explicitOut = await callTool(advanced, { action: 'clone-repo', url: 'https://github.com/owner/repo', out: 'vendor/repo' }, exec)
    assert.equal(explicitOut.isError, false, explicitOut.text)

    const calls = starts(harness.cli.logPath).map((call) => call.argv)
    assert.deepEqual(calls[0], ['clone', 'https://github.com/owner/repo', '--branch', 'main'])
    assert.deepEqual(calls[1], ['clone', 'https://github.com/owner/repo', '--out', path.join(harness.workspace, 'vendor', 'repo')])

    const before = calls.length
    for (const bad of [
      { action: 'clone-repo', url: 'https://github.com/owner/repo', out: '../outside/repo' },
      { action: 'clone-repo', url: 'https://gitlab.com/owner/repo' },
      { action: 'clone-repo', url: 'file:///etc/passwd' },
      { action: 'clone-repo', url: 'https://github.com/owner/repo', branch: '--upload-pack=evil' },
      { action: 'add-url', url: 'javascript:alert(1)' },
      { action: 'provider-add', provider: 'p', base_url: 'ftp://example.com', default_model: 'm', env_key: 'MY_KEY' },
      { action: 'diagnose', directed: true, undirected: true },
      { action: 'prs', repo: 'not-a-repo' },
    ]) {
      const rejected = await callTool(advanced, bad, exec)
      assert.equal(rejected.isError, true, JSON.stringify(bad))
    }
    assert.equal(starts(harness.cli.logPath).length, before, 'rejected advanced calls must not spawn the CLI')
  })

  it('plans provider, diagnose, cycles, section, benchmark and hook actions', async () => {
    const harness = createHarness({ stdout: 'ran' })
    const mounted = mount(harness.config)
    const advanced = getTool(mounted, 'graphify_advanced')
    const exec = makeExec(harness.workspace)

    const providerList = await callTool(advanced, { action: 'provider-list' }, exec)
    assert.equal(providerList.isError, false, providerList.text)

    const providerAdd = await callTool(
      advanced,
      {
        action: 'provider-add',
        provider: 'my-provider',
        base_url: 'https://api.example.com/v1',
        default_model: 'model-x',
        env_key: 'MY_PROVIDER_API_KEY',
        pricing_input: 0.5,
        pricing_output: 1.5,
      },
      exec
    )
    assert.equal(providerAdd.isError, false, providerAdd.text)

    const diag = await callTool(advanced, { action: 'diagnose', json: true, max_examples: 3 }, exec)
    assert.equal(diag.isError, false, diag.text)

    const cycles = await callTool(advanced, { action: 'cycles', max_length: 4, top: 10, json: true }, exec)
    assert.equal(cycles.isError, false, cycles.text)

    const section = await callTool(advanced, { action: 'section', section: 'Auth Flow', max_chars: 500 }, exec)
    assert.equal(section.isError, false, section.text)

    const benchmark = await callTool(advanced, { action: 'benchmark', graph: 'graphify-out/graph.json' }, exec)
    assert.equal(benchmark.isError, false, benchmark.text)

    const hookStatus = await callTool(advanced, { action: 'hook-status' }, exec)
    assert.equal(hookStatus.isError, false, hookStatus.text)

    const checkUpdate = await callTool(advanced, { action: 'check-update' }, exec)
    assert.equal(checkUpdate.isError, false, checkUpdate.text)

    const calls = starts(harness.cli.logPath).map((call) => call.argv)
    assert.deepEqual(calls[0], ['provider', 'list'])
    assert.deepEqual(calls[1], ['provider', 'add', 'my-provider', '--base-url', 'https://api.example.com/v1', '--default-model', 'model-x', '--env-key', 'MY_PROVIDER_API_KEY', '--pricing-input', '0.5', '--pricing-output', '1.5'])
    assert.deepEqual(calls[2], ['diagnose', 'multigraph', '--json', '--max-examples', '3'])
    assert.deepEqual(calls[3], ['cycles', '--max-length', '4', '--top', '10', '--json'])
    assert.deepEqual(calls[4], ['section', 'Auth Flow', '--max-chars', '500'])
    assert.deepEqual(calls[5], ['benchmark', path.join(harness.workspace, 'graphify-out', 'graph.json')])
    assert.deepEqual(calls[6], ['hook', 'status'])
    assert.deepEqual(calls[7], ['check-update', harness.workspace])
  })

  it('surfaces CLI failures as isError results and blocks external paths', async () => {
    const harness = createHarness({ exitCode: 1, stderr: 'error: no graph found at graphify-out/graph.json' })
    const mounted = mount(harness.config)
    const advanced = getTool(mounted, 'graphify_advanced')
    const exec = makeExec(harness.workspace)

    const failed = await callTool(advanced, { action: 'reflect' }, exec)
    assert.equal(failed.isError, true)
    assert.match(failed.text, /Graphify reflect failed/)
    assert.match(failed.text, /exit code 1/)
    assert.match(failed.text, /no graph found/)

    const blocked = await callTool(advanced, { action: 'global-list', path: harness.outside }, exec)
    assert.equal(blocked.isError, true)
    assert.match(blocked.text, /Access to external project path/)
    assert.equal(starts(harness.cli.logPath).length, 1, 'blocked path must not spawn another CLI call')
  })
})
