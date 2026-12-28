import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import type { Context } from '@deepseek-ai/cordis'
import type { Config } from '../src/config.ts'
import type { ProjectResolver } from '../src/project-resolver.ts'
import { ProjectResolver as RealProjectResolver } from '../src/project-resolver.ts'
import {
  GUARD_SOURCE_KIND,
  registerGraphifyGuard,
} from '../src/guard.ts'

type Listener = (...args: any[]) => any

interface FakeCtx {
  ctx: Context
  listeners: Map<string, Listener[]>
  offLog: string[]
  onCalls: string[]
}

function makeFakeCtx(): FakeCtx {
  const listeners = new Map<string, Listener[]>()
  const offLog: string[] = []
  const onCalls: string[] = []
  const on = (name: string, listener: Listener) => {
    onCalls.push(name)
    const list = listeners.get(name) ?? []
    list.push(listener)
    listeners.set(name, list)
    return () => {
      offLog.push(name)
      const current = listeners.get(name) ?? []
      const index = current.indexOf(listener)
      if (index >= 0) current.splice(index, 1)
      return index >= 0
    }
  }
  return { ctx: { on } as unknown as Context, listeners, offLog, onCalls }
}

function makeConfig(overrides: Record<string, unknown> = {}): Config {
  return {
    autoDetect: true,
    graphPath: undefined,
    toolPrefix: 'graphify_',
    guard: { mode: 'soft', nudgeCap: 3 },
    ...overrides,
  } as unknown as Config
}

interface ProjectFixture {
  dir: string
  srcDir: string
  srcFile: string
  graphDir: string
  graphJson: string
  reportFile: string
}

function makeProject(t: { after(fn: () => void): void }, options: { stale?: boolean; noGraph?: boolean } = {}): ProjectFixture {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-graphify-guard-'))
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const srcDir = path.join(dir, 'src')
  const srcFile = path.join(srcDir, 'app.ts')
  fs.mkdirSync(srcDir, { recursive: true })
  fs.writeFileSync(srcFile, 'export const answer = 42\n')
  const graphDir = path.join(dir, 'graphify-out')
  const graphJson = path.join(graphDir, 'graph.json')
  const reportFile = path.join(graphDir, 'GRAPH_REPORT.md')
  if (!options.noGraph) {
    fs.mkdirSync(graphDir, { recursive: true })
    fs.writeFileSync(graphJson, JSON.stringify({ nodes: [], edges: [] }))
    fs.writeFileSync(reportFile, '# report\n')
    const now = Date.now()
    const graphMs = options.stale ? now - 120_000 : now
    const srcMs = options.stale ? now : now - 120_000
    fs.utimesSync(graphJson, new Date(graphMs), new Date(graphMs))
    fs.utimesSync(srcFile, new Date(srcMs), new Date(srcMs))
  }
  return { dir, srcDir, srcFile, graphDir, graphJson, reportFile }
}

function projectConfig(project: ProjectFixture, guard: Record<string, unknown>, extra: Record<string, unknown> = {}): Config {
  return makeConfig({ graphPath: project.graphJson, cwd: project.dir, guard, ...extra })
}

interface FakeAgent {
  agent: any
  messages: any[]
  calls: { count: number }
}

function makeAgent(id: string | undefined, cwd: string, injectMode: 'ok' | 'throw' | 'missing' | 'reject' = 'ok'): FakeAgent {
  const messages: any[] = []
  const calls = { count: 0 }
  const agent: any = { session: { header: id === undefined ? { cwd } : { cwd, id } } }
  if (id !== undefined) agent.id = id
  if (injectMode !== 'missing') {
    agent.inject = (message: any) => {
      calls.count += 1
      if (injectMode === 'throw') throw new Error('inject exploded')
      messages.push(message)
      if (injectMode === 'reject') return Promise.reject(new Error('inject rejected'))
    }
  }
  return { agent, messages, calls }
}

function makeExec(agent: any, name: string, args: unknown): any {
  return { name, arguments: args, agent, signal: new AbortController().signal }
}

async function dispatch(
  fakeCtx: FakeCtx,
  exec: any,
  next: () => Promise<any> = async () => ({ kind: 'allow' }),
): Promise<{ decision: any; nextCalls: number }> {
  const list = fakeCtx.listeners.get('tools/pre-execute') ?? []
  assert.equal(list.length, 1, 'expected exactly one tools/pre-execute listener')
  let nextCalls = 0
  const wrappedNext = async () => {
    nextCalls += 1
    return next()
  }
  const decision = await list[0]!(exec, wrappedNext)
  return { decision, nextCalls }
}

function register(config: Config, resolver: ProjectResolver, fakeCtx = makeFakeCtx(), logger?: any) {
  const dispose = registerGraphifyGuard(fakeCtx.ctx, { config, resolver, logger })
  return { dispose, fakeCtx }
}

// ---------------------------------------------------------------------------------------------
// Registration / no-op behaviour
// ---------------------------------------------------------------------------------------------

test('guard: mode off registers nothing and returns an idempotent disposer', () => {
  const fakeCtx = makeFakeCtx()
  const config = makeConfig({ guard: { mode: 'off', nudgeCap: 3 } })
  const dispose = registerGraphifyGuard(fakeCtx.ctx, { config, resolver: new RealProjectResolver(config) })
  assert.equal(typeof dispose, 'function')
  assert.equal(fakeCtx.listeners.size, 0)
  assert.deepEqual(fakeCtx.onCalls, [])
  dispose()
  dispose()
})

test('guard: context without on() is a no-op, including a missing context', () => {
  const config = makeConfig()
  let dispose = registerGraphifyGuard({} as Context, { config, resolver: new RealProjectResolver(config) })
  assert.equal(typeof dispose, 'function')
  dispose()
  dispose = registerGraphifyGuard(undefined as unknown as Context, { config, resolver: new RealProjectResolver(config) })
  assert.equal(typeof dispose, 'function')
  dispose()
})

// ---------------------------------------------------------------------------------------------
// Soft mode
// ---------------------------------------------------------------------------------------------

test('soft: queues at most nudgeCap reminders per session, always delegates next(), and uses the real tool names', async (t) => {
  const project = makeProject(t)
  const config = projectConfig(project, { mode: 'soft', nudgeCap: 2 })
  const resolver = new RealProjectResolver(config)
  const fakeCtx = makeFakeCtx()
  const { dispose } = register(config, resolver, fakeCtx)
  t.after(dispose)

  const a = makeAgent('session-a', project.dir)
  const b = makeAgent('session-b', project.dir)

  for (let index = 0; index < 4; index += 1) {
    const { decision, nextCalls } = await dispatch(fakeCtx, makeExec(a.agent, 'read', { file_path: project.srcFile }))
    assert.equal(decision.kind, 'allow')
    assert.equal(nextCalls, 1)
  }
  assert.equal(a.calls.count, 2, 'inject called only up to nudgeCap')
  assert.equal(a.messages.length, 2)

  const [first, second] = a.messages
  assert.equal(first.role, 'user')
  assert.equal(typeof first.id, 'string')
  assert.ok(first.id.length > 0)
  assert.notEqual(first.id, second.id)
  assert.equal(first.content.length, 1)
  assert.equal(first.content[0].type, 'text')
  const text: string = first.content[0].text
  assert.ok(text.includes('<system-reminder>'))
  for (const name of [
    'graphify_query_graph',
    'graphify_get_node',
    'graphify_shortest_path',
    'graphify_affected',
    'graphify_status',
  ]) {
    assert.ok(text.includes(name), `reminder should name ${name}`)
  }
  assert.deepEqual(first.source, {
    kind: GUARD_SOURCE_KIND,
    form: 'notice',
    summary: first.source.summary,
  })
  assert.equal(first.source.kind, 'graphify-guard')
  assert.equal(first.source.form, 'notice')
  assert.ok(first.source.summary.length <= 120)

  // A different session has its own nudge budget.
  let result = await dispatch(fakeCtx, makeExec(b.agent, 'grep', { pattern: 'answer' }))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(b.messages.length, 1)
  result = await dispatch(fakeCtx, makeExec(b.agent, 'bash', { command: 'cat src/app.ts' }))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(b.messages.length, 2)
})

test('soft: nudgeCap 0 never injects, and a downstream block does not consume the budget', async (t) => {
  const project = makeProject(t)
  const zeroConfig = projectConfig(project, { mode: 'soft', nudgeCap: 0 })
  const zeroCtx = makeFakeCtx()
  let disposed = register(zeroConfig, new RealProjectResolver(zeroConfig), zeroCtx)
  const zeroAgent = makeAgent('session-zero', project.dir)
  let result = await dispatch(zeroCtx, makeExec(zeroAgent.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(zeroAgent.calls.count, 0)
  disposed.dispose()

  const config = projectConfig(project, { mode: 'soft', nudgeCap: 2 })
  const fakeCtx = makeFakeCtx()
  disposed = register(config, new RealProjectResolver(config), fakeCtx)
  t.after(disposed.dispose)
  const agent = makeAgent('session-blocked', project.dir)
  const downstreamDeny = { kind: 'deny', reason: 'blocked by another policy' }
  result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }), async () => downstreamDeny)
  assert.equal(result.decision, downstreamDeny)
  assert.equal(result.nextCalls, 1)
  assert.equal(agent.calls.count, 0, 'no reminder when another policy already blocks the call')
  assert.equal(agent.messages.length, 0)

  // The budget was not spent by the blocked call.
  result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(agent.messages.length, 1)
})

test('soft: missing, throwing, rejecting, or logger-breaking injection never denies and stays silent', async (t) => {
  const project = makeProject(t)
  const config = projectConfig(project, { mode: 'soft', nudgeCap: 3 })
  const fakeCtx = makeFakeCtx()
  const throwingLogger = {
    debug() {
      throw new Error('logger exploded')
    },
  }
  const { dispose } = register(config, new RealProjectResolver(config), fakeCtx, throwingLogger)
  t.after(dispose)

  // inject absent
  const missing = makeAgent('missing-inject', project.dir, 'missing')
  let result = await dispatch(fakeCtx, makeExec(missing.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(result.nextCalls, 1)

  // inject throws synchronously: one silent attempt, no retry storm
  const thrower = makeAgent('throwing-inject', project.dir, 'throw')
  result = await dispatch(fakeCtx, makeExec(thrower.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(result.nextCalls, 1)
  result = await dispatch(fakeCtx, makeExec(thrower.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(thrower.calls.count, 1)

  // inject returns a rejected promise: no unhandled rejection, no retry after it settles
  const rejecter = makeAgent('rejecting-inject', project.dir, 'reject')
  result = await dispatch(fakeCtx, makeExec(rejecter.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(result.nextCalls, 1)
  assert.equal(rejecter.calls.count, 1)
  await new Promise((resolve) => setTimeout(resolve, 0))
  result = await dispatch(fakeCtx, makeExec(rejecter.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(rejecter.calls.count, 1)
})

// ---------------------------------------------------------------------------------------------
// Graph presence / freshness
// ---------------------------------------------------------------------------------------------

test('no graph: eligible reads are allowed and do not consume the strict one-shot', async (t) => {
  const project = makeProject(t)
  const fresh = makeProject(t)
  const config = makeConfig({ guard: { mode: 'strict', nudgeCap: 3 } })
  let hasGraph = false
  const resolver = {
    resolve() {
      return {
        projectRoot: project.dir,
        graphDir: project.graphDir,
        graphJsonPath: hasGraph ? project.graphJson : null,
        hasGraph,
        mtimeMs: hasGraph ? fs.statSync(project.graphJson).mtimeMs : undefined,
      }
    },
  } as unknown as ProjectResolver
  // The graph appears only after the first call (fresh fixture provides the real graph.json).
  fs.mkdirSync(project.graphDir, { recursive: true })
  fs.copyFileSync(fresh.graphJson, project.graphJson)
  fs.utimesSync(project.graphJson, new Date(Date.now()), new Date(Date.now()))
  const older = new Date(Date.now() - 120_000)
  fs.utimesSync(project.srcFile, older, older)

  const fakeCtx = makeFakeCtx()
  const { dispose } = register(config, resolver, fakeCtx)
  t.after(dispose)
  const agent = makeAgent('session-no-graph', project.dir)

  let result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(result.nextCalls, 1)

  hasGraph = true
  result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'deny')
})

test('stale graph does not trigger until it becomes fresh; unknown freshness never triggers', async (t) => {
  const project = makeProject(t, { stale: true })
  const config = projectConfig(project, { mode: 'strict', nudgeCap: 3 })
  const fakeCtx = makeFakeCtx()
  const { dispose } = register(config, new RealProjectResolver(config), fakeCtx)
  t.after(dispose)
  const agent = makeAgent('session-stale', project.dir)

  let result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'allow', 'stale graph must not deny')
  assert.equal(result.nextCalls, 1)

  // Make the graph newer than the source: freshness flips to fresh on the next call.
  const graphMtime = fs.statSync(project.graphJson).mtimeMs
  const older = new Date(graphMtime - 120_000)
  fs.utimesSync(project.srcFile, older, older)
  result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'deny')

  // Unknown freshness (unreadable/missing graph file behind a resolver's back) never denies.
  const unknownDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-graphify-guard-unknown-'))
  t.after(() => fs.rmSync(unknownDir, { recursive: true, force: true }))
  const unknownConfig = makeConfig({ guard: { mode: 'strict', nudgeCap: 3 } })
  const unknownResolver = {
    resolve() {
      return {
        projectRoot: unknownDir,
        graphDir: path.join(unknownDir, 'graphify-out'),
        graphJsonPath: path.join(unknownDir, 'graphify-out', 'missing.json'),
        hasGraph: true,
      }
    },
  } as unknown as ProjectResolver
  const unknownCtx = makeFakeCtx()
  const unknown = register(unknownConfig, unknownResolver, unknownCtx)
  t.after(unknown.dispose)
  const unknownAgent = makeAgent('session-unknown', unknownDir)
  result = await dispatch(unknownCtx, makeExec(unknownAgent.agent, 'read', { file_path: path.join(unknownDir, 'app.ts') }))
  assert.equal(result.decision.kind, 'allow')
  result = await dispatch(unknownCtx, makeExec(unknownAgent.agent, 'read', { file_path: path.join(unknownDir, 'app.ts') }))
  assert.equal(result.decision.kind, 'allow')
})

test('freshness is evaluated once per model step (shared toolStep) and re-evaluated on the next step', async (t) => {
  const project = makeProject(t)
  const config = projectConfig(project, { mode: 'soft', nudgeCap: 3 })
  const fakeCtx = makeFakeCtx()
  const { dispose } = register(config, new RealProjectResolver(config), fakeCtx)
  t.after(dispose)
  const agent = makeAgent('session-step-cache', project.dir)
  const stepOne = { id: 'step-1' }
  const stepTwo = { id: 'step-2' }
  const execFor = (step: object, callId: string) => ({
    ...makeExec(agent.agent, 'read', { file_path: project.srcFile }),
    toolStep: step,
    callId,
  })

  // First call in step 1 sees a fresh graph and queues reminder #1.
  let result = await dispatch(fakeCtx, execFor(stepOne, 'call-1'))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(agent.messages.length, 1)

  // The graph turns stale mid-step; the same model step keeps its cached fresh verdict.
  const now = Date.now()
  fs.utimesSync(project.graphJson, new Date(now - 300_000), new Date(now - 300_000))
  fs.utimesSync(project.srcFile, new Date(now), new Date(now))
  result = await dispatch(fakeCtx, execFor(stepOne, 'call-2'))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(agent.messages.length, 2, 'same step reuses its freshness result')

  // A new model step evaluates freshness again and sees the stale graph: no further reminder.
  result = await dispatch(fakeCtx, execFor(stepTwo, 'call-3'))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(agent.messages.length, 2, 'new step sees the stale graph and does not nudge')
})

// ---------------------------------------------------------------------------------------------
// Scope: outside project / graphify-out / non-target tools / shell writes
// ---------------------------------------------------------------------------------------------

test('strict: outside reads, graphify-out reads, non-target tools and shell writes are ignored without spending the one-shot', async (t) => {
  const project = makeProject(t)
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-graphify-guard-outside-'))
  t.after(() => fs.rmSync(outsideDir, { recursive: true, force: true }))
  const outsideFile = path.join(outsideDir, 'secret.ts')
  fs.writeFileSync(outsideFile, 'export const secret = 1\n')

  const config = projectConfig(project, { mode: 'strict', nudgeCap: 3 })
  const fakeCtx = makeFakeCtx()
  const { dispose } = register(config, new RealProjectResolver(config), fakeCtx)
  t.after(dispose)
  const agent = makeAgent('session-scope', project.dir)

  const ignored: Array<[string, unknown]> = [
    ['read', { file_path: outsideFile }],
    ['read', { file_path: path.join(project.dir, '..', 'outside.txt') }],
    ['read', { file_path: project.reportFile }],
    ['read', { file_path: project.graphJson }],
    ['grep', { pattern: 'secret', path: outsideDir }],
    ['grep', { pattern: 'answer', path: project.graphDir }],
    ['glob', { pattern: '**/*.ts', path: outsideDir }],
    ['glob', { pattern: 'graphify-out/**' }],
    ['write', { file_path: project.srcFile, content: 'export const answer = 0\n' }],
    ['edit', { file_path: project.srcFile }],
    ['bash', { command: 'rm -rf src' }],
    ['bash', { command: 'echo hacked > src/app.ts' }],
    ['bash', { command: 'cat ../outside.txt' }],
    ['bash', { command: 'cat graphify-out/GRAPH_REPORT.md' }],
    ['bash', { command: 'cat src/app.ts && rm src/app.ts' }],
    ['pwsh', { command: 'Set-Content -Path src\\app.ts -Value x' }],
    ['pwsh', { command: 'Remove-Item src -Recurse' }],
  ]
  for (const [name, args] of ignored) {
    const result = await dispatch(fakeCtx, makeExec(agent.agent, name, args))
    assert.equal(result.decision.kind, 'allow', `${name} ${JSON.stringify(args)} must not be intercepted`)
    assert.equal(result.nextCalls, 1)
  }

  // The single strict interception is still available for a genuine project source read.
  let result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'deny')
  assert.equal(result.nextCalls, 1)
  result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(result.nextCalls, 1)
})

// ---------------------------------------------------------------------------------------------
// Strict mode
// ---------------------------------------------------------------------------------------------

test('strict: first intercepted read/search per session is denied with guidance, later calls are allowed', async (t) => {
  const project = makeProject(t)
  const config = projectConfig(project, { mode: 'strict', nudgeCap: 3 })
  const fakeCtx = makeFakeCtx()
  const { dispose } = register(config, new RealProjectResolver(config), fakeCtx)
  t.after(dispose)

  const a = makeAgent('session-1', project.dir)
  const b = makeAgent('session-2', project.dir)

  let result = await dispatch(fakeCtx, makeExec(a.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'deny')
  assert.equal(result.nextCalls, 1, 'next() must be delegated even when denying')
  assert.equal(typeof result.decision.reason, 'string')
  for (const name of [
    'graphify_query_graph',
    'graphify_get_node',
    'graphify_shortest_path',
    'graphify_affected',
    'graphify_status',
  ]) {
    assert.ok(result.decision.reason.includes(name), `denial should name ${name}`)
  }
  assert.match(result.decision.reason, /first direct source read\/search/i)
  assert.match(result.decision.reason, /Later source reads and searches in this session are allowed/)
  assert.equal(a.calls.count, 0, 'strict mode does not inject reminders')

  // Same session: later reads/searches through every target tool are allowed.
  const later: Array<[string, unknown]> = [
    ['read', { file_path: project.srcFile }],
    ['grep', { pattern: 'answer', path: project.srcDir }],
    ['glob', { pattern: 'src/**/*.ts' }],
    ['bash', { command: 'cat src/app.ts' }],
    ['pwsh', { command: 'Get-Content src\\app.ts' }],
  ]
  for (const [name, args] of later) {
    result = await dispatch(fakeCtx, makeExec(a.agent, name, args))
    assert.equal(result.decision.kind, 'allow', `${name} should be allowed after the first denial`)
    assert.equal(result.nextCalls, 1)
  }

  // A different session owns its own single interception.
  result = await dispatch(fakeCtx, makeExec(b.agent, 'grep', { pattern: 'answer' }))
  assert.equal(result.decision.kind, 'deny')
  result = await dispatch(fakeCtx, makeExec(b.agent, 'grep', { pattern: 'answer' }))
  assert.equal(result.decision.kind, 'allow')
})

test('strict: other listeners are preserved; their non-allow decisions win and do not consume our one-shot', async (t) => {
  const project = makeProject(t)
  const config = projectConfig(project, { mode: 'strict', nudgeCap: 3 })
  const fakeCtx = makeFakeCtx()
  const { dispose } = register(config, new RealProjectResolver(config), fakeCtx)
  t.after(dispose)
  const agent = makeAgent('session-downstream', project.dir)

  const downstreamDeny = { kind: 'deny', reason: 'blocked by another policy', info: { name: 'Other', code: 'OTHER' } }
  let result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }), async () => downstreamDeny)
  assert.equal(result.decision, downstreamDeny, 'downstream denial must be returned untouched')
  assert.equal(result.nextCalls, 1)

  const downstreamAsk = { kind: 'ask', reason: 'needs approval' }
  result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }), async () => downstreamAsk)
  assert.equal(result.decision, downstreamAsk, 'downstream ask must be returned untouched')

  const downstreamCancel = { kind: 'cancel' }
  result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }), async () => downstreamCancel)
  assert.equal(result.decision, downstreamCancel)

  // Downstream now allows: our one-shot was never consumed.
  result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'deny')
  assert.match(result.decision.reason, /first direct source read\/search/)
  result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'allow')
})

test('strict: agents without a session id use isolated per-agent fallback state', async (t) => {
  const project = makeProject(t)
  const config = projectConfig(project, { mode: 'strict', nudgeCap: 3 })
  const fakeCtx = makeFakeCtx()
  const { dispose } = register(config, new RealProjectResolver(config), fakeCtx)
  t.after(dispose)

  const a = makeAgent(undefined, project.dir)
  const b = makeAgent(undefined, project.dir)
  assert.equal((await dispatch(fakeCtx, makeExec(a.agent, 'read', { file_path: project.srcFile }))).decision.kind, 'deny')
  assert.equal((await dispatch(fakeCtx, makeExec(a.agent, 'read', { file_path: project.srcFile }))).decision.kind, 'allow')
  assert.equal((await dispatch(fakeCtx, makeExec(b.agent, 'read', { file_path: project.srcFile }))).decision.kind, 'deny')
  assert.equal((await dispatch(fakeCtx, makeExec(b.agent, 'read', { file_path: project.srcFile }))).decision.kind, 'allow')
})

// ---------------------------------------------------------------------------------------------
// Concurrency, cleanup, fail-open
// ---------------------------------------------------------------------------------------------

test('concurrency: parallel reads get exactly one strict denial; soft mode still respects nudgeCap', async (t) => {
  const project = makeProject(t)

  const strictConfig = projectConfig(project, { mode: 'strict', nudgeCap: 3 })
  const strictCtx = makeFakeCtx()
  const strict = register(strictConfig, new RealProjectResolver(strictConfig), strictCtx)
  t.after(strict.dispose)
  const strictAgent = makeAgent('parallel-strict', project.dir)
  const strictResults = await Promise.all(
    Array.from({ length: 6 }, () => dispatch(strictCtx, makeExec(strictAgent.agent, 'read', { file_path: project.srcFile }))),
  )
  assert.equal(strictResults.filter((entry) => entry.decision.kind === 'deny').length, 1)
  assert.equal(strictResults.filter((entry) => entry.decision.kind === 'allow').length, 5)
  assert.ok(strictResults.every((entry) => entry.nextCalls === 1))

  const softConfig = projectConfig(project, { mode: 'soft', nudgeCap: 2 })
  const softCtx = makeFakeCtx()
  const soft = register(softConfig, new RealProjectResolver(softConfig), softCtx)
  t.after(soft.dispose)
  const softAgent = makeAgent('parallel-soft', project.dir)
  const softResults = await Promise.all(
    Array.from({ length: 6 }, () => dispatch(softCtx, makeExec(softAgent.agent, 'grep', { pattern: 'answer' }))),
  )
  assert.ok(softResults.every((entry) => entry.decision.kind === 'allow' && entry.nextCalls === 1))
  assert.equal(softAgent.messages.length, 2)
  assert.equal(softAgent.calls.count, 2)
})

test('cleanup: agent/disposed resets the session; dispose releases listeners and stops acting', async (t) => {
  const project = makeProject(t)
  const config = projectConfig(project, { mode: 'strict', nudgeCap: 3 })
  const fakeCtx = makeFakeCtx()
  const { dispose } = register(config, new RealProjectResolver(config), fakeCtx)
  t.after(dispose)

  assert.deepEqual(fakeCtx.onCalls, ['tools/pre-execute', 'agent/disposed'])
  const agent = makeAgent('session-cleanup', project.dir)
  let result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'deny')

  const disposedListeners = fakeCtx.listeners.get('agent/disposed') ?? []
  assert.equal(disposedListeners.length, 1)
  disposedListeners[0]!({ agent: agent.agent })

  // State was dropped on agent disposal, so the next call is again a "first" interception.
  result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'deny')

  const captured = (fakeCtx.listeners.get('tools/pre-execute') ?? [])[0]!
  dispose()
  assert.equal((fakeCtx.listeners.get('tools/pre-execute') ?? []).length, 0)
  assert.equal((fakeCtx.listeners.get('agent/disposed') ?? []).length, 0)
  assert.ok(fakeCtx.offLog.includes('tools/pre-execute'))
  assert.ok(fakeCtx.offLog.includes('agent/disposed'))

  // Even the captured listener is inert after disposal.
  const after = makeAgent('session-after-dispose', project.dir)
  const manual = await captured(makeExec(after.agent, 'read', { file_path: project.srcFile }), async () => ({ kind: 'allow' }))
  assert.equal(manual.kind, 'allow')
  assert.equal(after.messages.length, 0)
  dispose()
})

test('fail-open: resolver, freshness, next(), malformed execution and logger errors all yield allow', async (t) => {
  const project = makeProject(t)

  // Resolver throws.
  const throwingConfig = projectConfig(project, { mode: 'strict', nudgeCap: 3 })
  const throwingResolver = {
    resolve() {
      throw new Error('resolver down')
    },
  } as unknown as ProjectResolver
  const resolverCtx = makeFakeCtx()
  let disposed = register(throwingConfig, throwingResolver, resolverCtx)
  let agent = makeAgent('fail-resolver', project.dir)
  let result = await dispatch(resolverCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(result.nextCalls, 1)
  disposed.dispose()

  // Project getter used by the freshness gate throws.
  const hostileProject = {
    projectRoot: project.dir,
    graphDir: project.graphDir,
    hasGraph: true,
    get graphJsonPath(): never {
      throw new Error('graph path getter exploded')
    },
  }
  const getterCtx = makeFakeCtx()
  disposed = register(throwingConfig, { resolve: () => hostileProject } as unknown as ProjectResolver, getterCtx)
  agent = makeAgent('fail-getter', project.dir)
  result = await dispatch(getterCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'allow')
  assert.equal(result.nextCalls, 1)
  disposed.dispose()

  // next() rejects; logger throws on debug; malformed exec has a throwing arguments getter.
  const config = projectConfig(project, { mode: 'strict', nudgeCap: 3 })
  const fakeCtx = makeFakeCtx()
  const throwingLogger = {
    debug() {
      throw new Error('logger exploded')
    },
  }
  const main = register(config, new RealProjectResolver(config), fakeCtx, throwingLogger)
  t.after(main.dispose)
  agent = makeAgent('fail-next', project.dir)
  result = await dispatch(fakeCtx, makeExec(agent.agent, 'read', { file_path: project.srcFile }), async () => {
    throw new Error('downstream policy exploded')
  })
  assert.equal(result.decision.kind, 'allow')
  assert.equal(result.nextCalls, 1)

  const badExec: any = {
    name: 'read',
    agent: agent.agent,
    get arguments(): never {
      throw new Error('arguments getter exploded')
    },
  }
  result = await dispatch(fakeCtx, badExec)
  assert.equal(result.decision.kind, 'allow')
  assert.equal(result.nextCalls, 1)

  // A throwing logger must not prevent the strict denial either.
  const other = makeAgent('fail-logger-deny', project.dir)
  result = await dispatch(fakeCtx, makeExec(other.agent, 'read', { file_path: project.srcFile }))
  assert.equal(result.decision.kind, 'deny')

  // Malformed exec passed directly to the listener must not throw.
  const captured = (fakeCtx.listeners.get('tools/pre-execute') ?? [])[0]!
  for (const weird of [null, undefined, 'read', 42, {}, { name: 'read' }]) {
    const decision = await captured(weird, async () => ({ kind: 'allow' }))
    assert.equal(decision.kind, 'allow')
  }
})
