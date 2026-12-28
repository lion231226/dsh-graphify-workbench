import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import * as GraphifyPlugin from '../src/index.ts'
import { Config } from '../src/config.ts'
import {
  DEFAULT_GRAPHIFY_VERSION,
  evaluateAutoProvision,
  findCommand,
  getGraphifyBinDirectories,
  getGraphifyHomeDir,
  getGraphifyProvisionSpec,
  getUvToolBinDirectory,
  parseUvToolBinDirOutput,
  startAutoProvision,
} from '../src/server-process.ts'
import { createGraphifyPromptSection, extractPromptCwd } from '../src/prompt.ts'
import { getCanonicalGraphifyName, compareToolSchemas } from '../src/schema-drift.ts'
import { ProjectResolver } from '../src/project-resolver.ts'
import type { ToolDefinition, PromptSection } from '../src/types.ts'
import type { CommandDefinition } from '../src/commands.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const fixtureDir = path.join(__dirname, 'fixtures', 'sample-project')
const serverPath = path.join(__dirname, 'fixtures', 'fake-mcp-server.mjs')

function createExecutable(dir: string, name: string, content = '@echo off\r\n'): string {
  fs.mkdirSync(dir, { recursive: true })
  const fileName = process.platform === 'win32' ? `${name}.cmd` : name
  const file = path.join(dir, fileName)
  fs.writeFileSync(file, content, { mode: 0o755 })
  return file
}

function withEnv<T>(overrides: Record<string, string | undefined>, run: () => T): T {
  const previous = new Map<string, string | undefined>()
  for (const [key, value] of Object.entries(overrides)) {
    previous.set(key, process.env[key])
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  try {
    return run()
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

describe('Runtime discovery (native 0.4.0-rc.1 host installs)', () => {
  it('finds graphify in ~/.local/bin (Windows .cmd/.exe) even when PATH does not include it', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-host-discovery-'))
    try {
      const pathDir = path.join(root, 'path-bin')
      const homeDir = path.join(root, 'home')
      const emptyDir = path.join(root, 'empty')
      fs.mkdirSync(pathDir, { recursive: true })
      fs.mkdirSync(emptyDir, { recursive: true })
      const homeBin = path.join(homeDir, '.local', 'bin')
      const homeExe = createExecutable(homeBin, 'graphify')

      withEnv({ PATH: emptyDir, DSH_GRAPHIFY_HOME: homeDir, DSH_GRAPHIFY_UV_BIN: '' }, () => {
        assert.equal(getGraphifyHomeDir(), homeDir)
        const found = findCommand('graphify')
        assert.ok(found, 'graphify should be discovered in ~/.local/bin')
        assert.equal(found!.toLowerCase(), homeExe.toLowerCase())
        assert.ok(getGraphifyBinDirectories().some((dir) => path.resolve(dir) === path.resolve(homeBin)))
      })

      // PATH entries still win over ~/.local/bin.
      const pathExe = createExecutable(pathDir, 'graphify')
      withEnv({ PATH: pathDir, DSH_GRAPHIFY_HOME: homeDir, DSH_GRAPHIFY_UV_BIN: '' }, () => {
        const found = findCommand('graphify')
        assert.ok(found)
        assert.equal(found!.toLowerCase(), pathExe.toLowerCase())
      })
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('finds graphify-mcp in the uv tool bin directory (best-effort `uv tool dir --bin`)', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-host-uvbin-'))
    try {
      const emptyDir = path.join(root, 'empty')
      const homeDir = path.join(root, 'home')
      const uvBin = path.join(root, 'uv-tools-bin')
      fs.mkdirSync(emptyDir, { recursive: true })
      const uvExe = createExecutable(uvBin, 'graphify-mcp')
      withEnv({ PATH: emptyDir, DSH_GRAPHIFY_HOME: homeDir, DSH_GRAPHIFY_UV_BIN: uvBin }, () => {
        assert.equal(getUvToolBinDirectory(), uvBin)
        const found = findCommand('graphify-mcp')
        assert.ok(found, 'graphify-mcp should be discovered in uv tool bin')
        assert.equal(found!.toLowerCase(), uvExe.toLowerCase())
        assert.ok(getGraphifyBinDirectories().some((dir) => path.resolve(dir) === path.resolve(uvBin)))
      })
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('parses `uv tool dir --bin` output robustly', () => {
    assert.equal(parseUvToolBinDirOutput('C:\\Users\\x\\.local\\bin\r\n'), 'C:\\Users\\x\\.local\\bin')
    assert.equal(parseUvToolBinDirOutput('\n /home/x/.local/bin \n\n'), '/home/x/.local/bin')
    assert.equal(parseUvToolBinDirOutput('first\nsecond\n'), 'second')
    assert.equal(parseUvToolBinDirOutput(''), undefined)
    assert.equal(parseUvToolBinDirOutput(undefined), undefined)
    assert.equal(getUvToolBinDirectory(path.join(os.tmpdir(), 'definitely-not-a-real-uv-binary-xyz')), undefined)
  })
})

describe('Runtime auto-provisioning', () => {
  const uvRuntime = () => ({ available: true as const, command: 'uv', args: [], source: 'uv' as const })
  const installedRuntime = () => ({
    available: true as const,
    command: '/home/x/.local/bin/graphify-mcp',
    args: [],
    source: 'installed' as const,
  })
  const unavailableRuntime = () => ({ available: false as const, reason: 'missing', remediation: 'install' })

  it('pins the default Graphify version to 0.9.133', () => {
    assert.equal(DEFAULT_GRAPHIFY_VERSION, '0.9.133')
    assert.equal(getGraphifyProvisionSpec(Config({})), 'graphifyy[mcp]==0.9.133')
    assert.equal(getGraphifyProvisionSpec(Config({ graphifyVersion: ' 0.9.140 ' })), 'graphifyy[mcp]==0.9.140')
  })

  it('decides when to provision (enabled, missing install, uv available)', () => {
    assert.equal(
      evaluateAutoProvision(Config({}), { findUv: () => '/uv', resolveRuntime: uvRuntime }).needed,
      false,
      'disabled by default'
    )
    assert.equal(
      evaluateAutoProvision(Config({ autoProvision: true }), {
        findUv: () => '/uv',
        resolveRuntime: installedRuntime,
      }).needed,
      false,
      'already installed'
    )
    const decision = evaluateAutoProvision(Config({ autoProvision: true }), {
      findUv: () => '/uv',
      resolveRuntime: uvRuntime,
    })
    assert.equal(decision.needed, true)
    assert.equal(decision.uvCommand, '/uv')
    assert.equal(
      evaluateAutoProvision(Config({ autoProvision: true }), {
        findUv: () => undefined,
        resolveRuntime: unavailableRuntime,
      }).needed,
      false,
      'uv unavailable'
    )
    assert.equal(
      evaluateAutoProvision(Config({ autoProvision: true, command: '/custom/server' }), {
        findUv: () => '/uv',
        resolveRuntime: uvRuntime,
      }).needed,
      false,
      'explicit command override'
    )
  })

  it('runs `uv tool install "graphifyy[mcp]==<version>"` once in the background and logs the outcome', () => {
    class FakeChild extends EventEmitter {
      stdout = new EventEmitter()
      stderr = new EventEmitter()
      unrefCalled = false
      unref(): void {
        this.unrefCalled = true
      }
    }
    const child = new FakeChild()
    const calls: Array<{ cmd: string; args: string[]; opts: Record<string, unknown> }> = []
    const fakeSpawn = ((cmd: string, args: string[], opts: Record<string, unknown>) => {
      calls.push({ cmd, args, opts })
      return child
    }) as unknown as typeof import('node:child_process').spawn
    const logs: Array<{ level: string; text: string }> = []
    const logger = {
      debug: (text: string) => logs.push({ level: 'debug', text }),
      info: (text: string) => logs.push({ level: 'info', text }),
      warn: (text: string) => logs.push({ level: 'warn', text }),
    }

    const result = startAutoProvision(Config({ autoProvision: true }), {
      spawn: fakeSpawn,
      findUv: () => '/fake/uv',
      resolveRuntime: uvRuntime,
      logger,
    })
    assert.equal(result.started, true)
    assert.equal(result.command, '/fake/uv')
    assert.deepEqual(result.args, ['tool', 'install', 'graphifyy[mcp]==0.9.133'])
    assert.equal(calls.length, 1)
    assert.equal(calls[0]!.cmd, '/fake/uv')
    assert.deepEqual(calls[0]!.args, ['tool', 'install', 'graphifyy[mcp]==0.9.133'])
    assert.equal(child.unrefCalled, true)

    child.stderr.emit('data', 'resolved 1 package\n')
    child.emit('close', 0, null)
    assert.ok(logs.some((entry) => entry.level === 'info' && entry.text.includes('installed graphifyy[mcp]==0.9.133')))

    // Failure path: non-zero exit logs a warning and never throws.
    const failedChild = new FakeChild()
    const failLogs: string[] = []
    const failed = startAutoProvision(Config({ autoProvision: true, graphifyVersion: '0.9.140' }), {
      spawn: (() => failedChild) as unknown as typeof import('node:child_process').spawn,
      findUv: () => '/fake/uv',
      resolveRuntime: uvRuntime,
      logger: { warn: (text: string) => failLogs.push(text) },
    })
    assert.equal(failed.started, true)
    assert.deepEqual(failed.args, ['tool', 'install', 'graphifyy[mcp]==0.9.140'])
    failedChild.stderr.emit('data', 'network unreachable\n')
    failedChild.emit('close', 1, null)
    assert.ok(failLogs.some((text) => text.includes('auto-provision failed') && text.includes('network unreachable')))
  })

  it('is fail-open: disabled config does nothing, spawn errors are logged not thrown', () => {
    const logs: string[] = []
    let spawned = false
    const fakeSpawn = (() => {
      spawned = true
      return new EventEmitter()
    }) as unknown as typeof import('node:child_process').spawn
    const skipped = startAutoProvision(Config({}), { spawn: fakeSpawn, findUv: () => '/uv', resolveRuntime: uvRuntime })
    assert.equal(skipped.started, false)
    assert.equal(spawned, false)

    const throwing = startAutoProvision(Config({ autoProvision: true }), {
      spawn: (() => {
        throw new Error('spawn EACCES')
      }) as unknown as typeof import('node:child_process').spawn,
      findUv: () => '/uv',
      resolveRuntime: uvRuntime,
      logger: { warn: (text: string) => logs.push(text) },
    })
    assert.equal(throwing.started, false)
    assert.ok(logs.some((text) => text.includes('auto-provision failed to start') && text.includes('spawn EACCES')))
  })
})

describe('Dynamic graph-gated prompt section (DSH 0.4.0-rc.1 AssembleContext)', () => {
  it('reads the session cwd from the assembly context shapes', () => {
    assert.equal(extractPromptCwd({ session: { header: { cwd: 'C:\\proj' } } }), 'C:\\proj')
    assert.equal(extractPromptCwd({ agent: { session: { header: { cwd: '/proj' } } } }), '/proj')
    assert.equal(extractPromptCwd({ cwd: ' /direct ' }), '/direct')
    assert.equal(extractPromptCwd({}), undefined)
    assert.equal(extractPromptCwd(null), undefined)
  })

  it('returns guidance only when the session project has a graph', () => {
    const config = Config({})
    const resolver = new ProjectResolver(config)
    const section = createGraphifyPromptSection(null, config, resolver)
    assert.equal(section.name, 'graphify:guidance')
    assert.equal(section.order, 250)

    const text = section.text({ session: { header: { cwd: fixtureDir } } })
    assert.equal(typeof text, 'string')
    assert.ok(text.includes('graphify_query_graph'))
    assert.ok(text.includes('graphify_affected'))
    assert.ok(text.includes('graphify_get_section'))
    assert.ok(text.includes('graphify_build'))
    assert.ok(text.includes('graphify_export'))
    assert.ok(text.includes('graphify_lookup'))
    assert.ok(text.includes('graphify_advanced'))
    assert.ok(text.includes('Query the graph first'))

    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-prompt-empty-'))
    try {
      assert.equal(section.text({ session: { header: { cwd: emptyDir } } }), '')
      // Sessions are isolated: a graphless project gets no guidance even though another project has a graph.
      assert.ok(section.text({ session: { header: { cwd: fixtureDir } } }).includes('Graphify Knowledge Graph'))
    } finally {
      fs.rmSync(emptyDir, { recursive: true, force: true })
    }
  })

  it('honors prefix and tool mode, and defaults to the graphify_ prefix without a Config object', () => {
    const plain = createGraphifyPromptSection(undefined, undefined, undefined)
    const plainText = plain.text({ session: { header: { cwd: fixtureDir } } })
    assert.ok(plainText.includes('graphify_query_graph'))
    assert.ok(!plainText.includes('graphify_graphify_status'))

    const custom = createGraphifyPromptSection(null, Config({ toolPrefix: 'kg_', toolMode: 'full' }), undefined)
    const customText = custom.text({ session: { header: { cwd: fixtureDir } } })
    assert.ok(customText.includes('kg_query_graph'))
    assert.ok(customText.includes('kg_affected'))
    assert.ok(customText.includes('kg_graphify_status'))

    const bare = createGraphifyPromptSection(null, Config({ toolPrefix: '' }), undefined)
    const bareText = bare.text({ session: { header: { cwd: fixtureDir } } })
    assert.ok(bareText.includes('`query_graph`'))
    assert.ok(!bareText.includes('graphify_query_graph'))
  })

  it('keeps section text empty when the resolver fails', () => {
    const broken = {
      resolve() {
        throw new Error('boom')
      },
    } as unknown as ProjectResolver
    const section = createGraphifyPromptSection(null, Config({}), broken)
    assert.equal(section.text({ session: { header: { cwd: fixtureDir } } }), '')
  })
})

describe('Schema drift helpers with the default prefix', () => {
  it('canonicalizes all 13 prefixed MCP tool names and ignores plugin-owned tools', () => {
    for (const canonical of [
      'query_graph',
      'affected',
      'get_node',
      'get_section',
      'get_neighbors',
      'get_community',
      'god_nodes',
      'graph_stats',
      'shortest_path',
      'import_cycles',
      'list_prs',
      'get_pr_impact',
      'triage_prs',
    ]) {
      assert.equal(getCanonicalGraphifyName(`graphify_${canonical}`), canonical, `prefix strip for ${canonical}`)
      assert.equal(getCanonicalGraphifyName(canonical), canonical)
    }
    for (const owned of [
      'graphify_status',
      'graphify_capabilities',
      'graphify_call',
      'graphify_resource',
      'graphify_project_resource',
      'graphify_build',
      'graphify_export',
      'graphify_lookup',
      'graphify_advanced',
    ]) {
      assert.equal(getCanonicalGraphifyName(owned), null, `${owned} is plugin-owned`)
    }
  })

  it('reports no drift between prefixed native tools and matching upstream schemas', () => {
    const native: ToolDefinition[] = [
      {
        name: 'graphify_affected',
        parameters: {
          type: 'object',
          properties: {
            target: { type: 'string' },
            depth: { type: 'integer' },
            relations: { type: 'array', items: { type: 'string' } },
            project_path: { type: 'string' },
          },
          required: ['target'],
        },
        output: { schema: {}, render: () => [] },
        execute: async () => ({}),
      },
    ]
    const upstream = [
      {
        name: 'affected',
        inputSchema: {
          type: 'object',
          properties: {
            target: { type: 'string' },
            depth: { type: 'integer' },
            relations: { type: 'array', items: { type: 'string' } },
            project_path: { type: 'string' },
          },
          required: ['target'],
        },
      },
    ]
    const report = compareToolSchemas(native, upstream)
    assert.equal(report.hasBreakingDrift, false)
    assert.equal(report.informationalCount, 0)
    assert.equal(report.breakingCount, 0)
  })
})

describe('Plugin wiring on 0.4.0-rc.1 (optional services)', () => {
  function createFakeHost() {
    const tools = new Map<string, ToolDefinition>()
    const sections = new Map<string, PromptSection>()
    const commands = new Map<string, CommandDefinition>()
    const skills = new Map<string, Record<string, unknown>>()
    const routes: Array<Record<string, unknown>> = []
    const ctx = new Context()

    ctx.provide('tools')
    ctx.tools = {
      register(def: ToolDefinition) {
        tools.set(def.name, def)
        return () => tools.delete(def.name)
      },
    }
    ctx.provide('systemPrompt')
    ctx.systemPrompt = {
      section(sec: PromptSection) {
        sections.set(sec.name, sec)
        return () => sections.delete(sec.name)
      },
    }
    ctx.provide('commands')
    ctx.commands = {
      register(cmd: CommandDefinition) {
        commands.set(cmd.name, cmd)
        return () => commands.delete(cmd.name)
      },
    }
    ;(ctx as any).provide('skills')
    ;(ctx as any).skills = {
      register(registration: Record<string, unknown>) {
        const name = String(registration.name)
        skills.set(name, registration)
        return () => {
          if (skills.get(name) === registration) skills.delete(name)
        }
      },
    }
    ;(ctx as any).provide('webServer')
    ;(ctx as any).webServer = {
      register(route: Record<string, unknown>) {
        routes.push(route)
        return () => {
          const index = routes.indexOf(route)
          if (index >= 0) routes.splice(index, 1)
        }
      },
    }
    return { ctx, tools, sections, commands, skills, routes }
  }

  it('mounts tools, CLI tools, command, prompt, skill, guard, auto-index (off) and web routes, then releases everything', async () => {
    const { ctx, tools, sections, commands, skills, routes } = createFakeHost()
    const fiber = await ctx.plugin(GraphifyPlugin, {
      cwd: fixtureDir,
      command: process.execPath,
      args: [serverPath],
    })

    try {
      // 13 prefixed MCP tools + 5 plugin-owned + 4 CLI-backed
      assert.equal(tools.size, 22)
      assert.ok(tools.has('graphify_query_graph'))
      assert.ok(tools.has('graphify_affected'))
      assert.ok(tools.has('graphify_get_section'))
      assert.ok(tools.has('graphify_import_cycles'))
      assert.ok(tools.has('graphify_status'))
      assert.ok(tools.has('graphify_build'))
      assert.ok(tools.has('graphify_export'))
      assert.ok(tools.has('graphify_lookup'))
      assert.ok(tools.has('graphify_advanced'))

      assert.ok(sections.has('graphify:guidance'))
      const promptSec = sections.get('graphify:guidance')!
      assert.ok(
        (typeof promptSec.text === 'function' ? promptSec.text({ session: { header: { cwd: fixtureDir } } }) : promptSec.text).includes(
          'graphify_query_graph'
        )
      )

      assert.ok(commands.has('graphify'))
      const cmd = commands.get('graphify')!
      assert.match(cmd.description, /status/)
      assert.match(cmd.description, /build/)
      assert.match(cmd.description, /delegated to the Graphify CLI/)
      assert.match(cmd.input?.hint ?? '', /status/)
      assert.match(cmd.input?.hint ?? '', /build \[code\|update\|full\]/)

      // Skill registered from <packageRoot>/skills with runtime source + directory resource base
      assert.ok(skills.has('graphify'), 'graphify skill must be registered when ctx.skills exists')
      const skill = skills.get('graphify')!
      assert.equal(skill.source, 'runtime')
      assert.ok(typeof skill.description === 'string' && skill.description.length > 0)
      assert.ok(typeof skill.path === 'string' && skill.path.endsWith(path.join('skills', 'graphify', 'SKILL.md')))
      assert.deepEqual(skill.resourceBase, { kind: 'directory', path: path.join(path.resolve(__dirname, '..'), 'skills', 'graphify') })

      // Web routes registered through the prefix route shape
      assert.equal(routes.length, 1)
      assert.equal(routes[0]!.kind, 'prefix')
      assert.equal(routes[0]!.path, '/graphify-workbench')
      assert.equal(typeof routes[0]!.handler, 'function')
    } finally {
      await fiber.dispose()
    }

    assert.equal(tools.size, 0, 'all tools disposed')
    assert.equal(sections.size, 0, 'prompt section disposed')
    assert.equal(commands.size, 0, 'command disposed')
    assert.equal(skills.size, 0, 'skill disposed')
    assert.equal(routes.length, 0, 'web route disposed')
  })

  it('skips web routes when web.enabled is false and still mounts the rest', async () => {
    const { ctx, tools, skills, routes } = createFakeHost()
    const fiber = await ctx.plugin(GraphifyPlugin, {
      cwd: fixtureDir,
      command: process.execPath,
      args: [serverPath],
      web: { enabled: false },
    })
    try {
      assert.equal(routes.length, 0)
      assert.ok(tools.has('graphify_query_graph'))
      assert.ok(skills.has('graphify'))
    } finally {
      await fiber.dispose()
    }
    assert.equal(tools.size, 0)
    assert.equal(skills.size, 0)
  })

  it('exports the plugin contract expected by the packed-install checks', () => {
    assert.equal(GraphifyPlugin.DEFAULT_GRAPHIFY_VERSION, '0.9.133')
    assert.equal(typeof GraphifyPlugin.apply, 'function')
    assert.equal(typeof GraphifyPlugin.Config, 'function')
    assert.equal(typeof GraphifyPlugin.registerCliTools, 'function')
    assert.equal(typeof GraphifyPlugin.registerGraphifyGuard, 'function')
    assert.equal(typeof GraphifyPlugin.registerGraphifyWebRoutes, 'function')
    assert.equal(typeof GraphifyPlugin.registerAutoIndex, 'function')
    assert.equal(typeof GraphifyPlugin.registerGraphifySkill, 'function')
    assert.equal(typeof GraphifyPlugin.startAutoProvision, 'function')
    const defaults = GraphifyPlugin.Config({}) as unknown as ReturnType<typeof Config>
    assert.equal(defaults.toolPrefix, 'graphify_')
    assert.equal(defaults.web.enabled, true)
    assert.equal(defaults.guard.mode, 'soft')
    assert.equal(defaults.autoIndex.mode, 'auto')
    assert.equal(defaults.autoIndex.autoBuild, true)
    assert.equal(defaults.autoIndex.maxConcurrentRuns, 1)
    assert.equal(defaults.autoProvision, false)
  })
})
