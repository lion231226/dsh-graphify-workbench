import { describe, it, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { EventEmitter } from 'node:events'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Config } from '../src/config.ts'
import { ProjectResolver } from '../src/project-resolver.ts'
import { writeGraphifyIndexMetadata } from '../src/freshness.ts'
import { BuildJobManager } from '../src/build-jobs.ts'
import {
  registerGraphifyWebRoutes,
  handleGraphifyWebRequest,
  WEB_ROUTE_PREFIX,
  WEB_LIMITS,
} from '../src/web-routes.ts'

const tempDirs: string[] = []
after(() => {
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {
      // Best-effort cleanup of temp workspaces.
    }
  }
})

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return fs.realpathSync.native(dir)
}

function writeFile(root: string, relative: string, content: string | Buffer): void {
  const target = path.join(root, relative)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, content)
}

interface GraphFixtureOptions {
  report?: string
  html?: string
  analysis?: unknown
  graph?: unknown
  wiki?: boolean
}

function makeProject(options: GraphFixtureOptions = {}): string {
  const dir = makeTempDir('gwb-project-')
  const graph =
    options.graph !== undefined
      ? options.graph
      : {
          directed: true,
          graph: { graphify_version: '0.9.133' },
          nodes: [
            { id: 'a', label: 'alpha()', community: 0, community_name: 'Core' },
            { id: 'b', label: 'beta()', community: 0, community_name: 'Core' },
            { id: 'c', label: 'gamma()', community: 1, community_name: 'Utils' },
            { id: 'd', label: 'delta()', community: 1, community_name: 'Utils' },
          ],
          links: [
            { source: 'a', target: 'b', confidence: 'EXTRACTED', relation: 'calls' },
            { source: 'a', target: 'c', confidence: 'EXTRACTED', relation: 'imports' },
            { source: 'b', target: 'c', confidence: 'INFERRED', relation: 'calls' },
            { source: 'c', target: 'd', confidence: 'AMBIGUOUS', relation: 'uses' },
          ],
        }
  if (graph !== null) writeFile(dir, 'graphify-out/graph.json', JSON.stringify(graph))
  writeFile(dir, 'graphify-out/GRAPH_REPORT.md', options.report ?? '# Graph report\n\nhello from report\n')
  writeFile(
    dir,
    'graphify-out/graph.html',
    options.html ?? '<!doctype html><html><body><div id="graph">graph page</div></body></html>',
  )
  const analysis =
    options.analysis !== undefined
      ? options.analysis
      : { gods: [{ id: 'c', label: 'gamma()', degree: 3 }, { id: 'a', label: 'alpha()', degree: 2 }] }
  if (analysis !== null) writeFile(dir, 'graphify-out/.graphify_analysis.json', JSON.stringify(analysis))
  if (options.wiki !== false) writeFile(dir, 'graphify-out/wiki/index.md', '# Wiki\n')
  return dir
}

interface FakeWorkspace {
  id: string
  title: string
  mainDir: string
}

function makeFakeCtx(workspaces: FakeWorkspace[] = [], options: { listThrows?: boolean; resolveByPath?: boolean } = {}) {
  const routes: any[] = []
  const unregistered: number[] = []
  const registry = {
    list() {
      if (options.listThrows) throw new Error('registry unavailable')
      return workspaces.map((ws) => ({
        id: ws.id,
        title: ws.title,
        defaultEnvironmentId: `env-${ws.id}`,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        sessionIds: [],
      }))
    },
    environments: {
      mainDirectory(envId: string) {
        const ws = workspaces.find((entry) => `env-${entry.id}` === envId)
        if (!ws) throw new Error(`unknown environment ${envId}`)
        return ws.mainDir
      },
    },
    async resolveByPath(target: string) {
      const found = workspaces.find((ws) => path.resolve(ws.mainDir) === path.resolve(target))
      return found ? { id: found.id, title: found.title, defaultEnvironmentId: `env-${found.id}` } : undefined
    },
  }
  const ctx: any = {
    get(name: string) {
      if (name === 'workspaceRegistry') return registry
      return undefined
    },
    webServer: {
      register(route: any) {
        routes.push(route)
        return () => {
          routes.splice(routes.indexOf(route), 1)
          unregistered.push(1)
        }
      },
    },
    effect(fn: () => any) {
      return fn()
    },
  }
  return { ctx, routes, unregistered, registry }
}

function makeConfig(cwd: string, extra: Record<string, unknown> = {}): any {
  const config: any = Config({ cwd })
  config.web = { enabled: true }
  config.guard = { mode: 'strict', nudgeCap: 2 }
  config.toolMode = 'compact'
  Object.assign(config, extra)
  return config
}

function makeDeps(config: any, ops?: any): any {
  return { config, resolver: new ProjectResolver(config), ...(ops ? { ops } : {}) }
}

class FakeResponse extends EventEmitter {
  statusCode = 0
  headers: Record<string, any> = {}
  body: Buffer = Buffer.alloc(0)
  headersSent = false
  writableEnded = false
  writeHead(status: number, headers: Record<string, any> = {}) {
    this.statusCode = status
    this.headers = {}
    for (const [key, value] of Object.entries(headers)) this.headers[key.toLowerCase()] = value
    this.headersSent = true
    return this
  }
  end(chunk?: any) {
    if (chunk !== undefined && chunk !== null) {
      this.body = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
    }
    this.writableEnded = true
    this.emit('finish')
    return this
  }
  json() {
    return JSON.parse(this.body.toString('utf8'))
  }
}

function makeReq(method: string, url: string, body?: unknown): any {
  let stream: Readable
  if (method === 'POST' || method === 'PUT') {
    const payload = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body)
    stream = Readable.from(payload === '' ? [] : [Buffer.from(payload, 'utf8')])
  } else {
    stream = Readable.from([])
  }
  const req: any = stream
  req.method = method
  req.url = url
  req.headers = { host: '127.0.0.1', origin: 'http://127.0.0.1' }
  return req
}

async function call(deps: any, ctx: any, method: string, route: string, body?: unknown): Promise<FakeResponse> {
  const res = new FakeResponse()
  await handleGraphifyWebRequest(ctx, deps, makeReq(method, route, body), res as any)
  return res
}

async function waitForEnd(res: FakeResponse, timeoutMs = 2000): Promise<void> {
  if (res.writableEnded) return
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out waiting for response')), timeoutMs)
    res.once('finish', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

function assertNoStore(res: FakeResponse): void {
  assert.equal(res.headers['cache-control'], 'no-store')
}

describe('registerGraphifyWebRoutes', () => {
  it('registers one prefix route on /graphify-workbench and disposes it', () => {
    const project = makeProject()
    const config = makeConfig(project)
    const { ctx, routes, unregistered } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const dispose = registerGraphifyWebRoutes(ctx, makeDeps(config))
    assert.equal(routes.length, 1)
    assert.equal(routes[0].kind, 'prefix')
    assert.equal(routes[0].path, WEB_ROUTE_PREFIX)
    assert.equal(routes[0].path, '/graphify-workbench')
    assert.equal(typeof routes[0].handler, 'function')
    dispose()
    assert.equal(routes.length, 0)
    assert.equal(unregistered.length, 1)
    dispose() // Idempotent second disposal.
    assert.equal(unregistered.length, 1)
  })

  it('keeps one route across an overlapping remount and releases it only after the last mount', async () => {
    const project = makeProject()
    const config = makeConfig(project)
    const { ctx, routes, unregistered } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const disposeOld = registerGraphifyWebRoutes(ctx, makeDeps(config))
    const disposeNew = registerGraphifyWebRoutes(ctx, makeDeps(config))
    assert.equal(routes.length, 1, 'a remount must reuse the existing prefix registration')
    disposeOld()
    assert.equal(routes.length, 1, 'disposing the old mount must not remove the new route')
    const res = new FakeResponse()
    await routes[0].handler(
      makeReq('GET', `/graphify-workbench/api/status?path=${encodeURIComponent(project)}`),
      res as any,
    )
    await waitForEnd(res)
    assert.equal(res.statusCode, 200)
    disposeNew()
    assert.equal(routes.length, 0)
    assert.equal(unregistered.length, 1)

    // A later fresh mount registers again.
    const disposeAgain = registerGraphifyWebRoutes(ctx, makeDeps(config))
    assert.equal(routes.length, 1)
    disposeAgain()
    assert.equal(routes.length, 0)
  })

  it('never throws when webServer is unavailable or registration throws', () => {
    const project = makeProject()
    const config = makeConfig(project)
    const deps = makeDeps(config)
    const bareCtx: any = { get: () => undefined }
    let dispose: any
    assert.doesNotThrow(() => {
      dispose = registerGraphifyWebRoutes(bareCtx, deps)
    })
    assert.equal(typeof dispose, 'function')
    dispose()

    const failingCtx: any = {
      get: () => undefined,
      webServer: {
        register() {
          throw new Error('duplicate route')
        },
      },
    }
    assert.doesNotThrow(() => {
      dispose = registerGraphifyWebRoutes(failingCtx, deps)
    })
    dispose()
  })

  it('does not register when config.web.enabled is false', () => {
    const project = makeProject()
    const config = makeConfig(project)
    config.web = { enabled: false }
    const { ctx, routes } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const dispose = registerGraphifyWebRoutes(ctx, makeDeps(config))
    assert.equal(routes.length, 0)
    dispose()
  })

  it('serves status through the captured handler', async () => {
    const project = makeProject()
    const config = makeConfig(project)
    const { ctx, routes } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    registerGraphifyWebRoutes(ctx, makeDeps(config))
    const res = new FakeResponse()
    await routes[0].handler(
      makeReq('GET', `/graphify-workbench/api/status?path=${encodeURIComponent(project)}`),
      res as any,
    )
    await waitForEnd(res)
    assert.equal(res.statusCode, 200)
    const payload = res.json()
    assert.equal(payload.ok, true)
    assert.equal(payload.value.project, project)
    assert.equal(payload.value.stats.nodes, 4)
  })
})

describe('GET /graphify-workbench/api/workspaces', () => {
  it('returns registered workspace main directories with id/title/path', async () => {
    const project = makeProject()
    const empty = makeTempDir('gwb-empty-')
    const cwdProject = makeTempDir('gwb-cwd-')
    const config = makeConfig(cwdProject)
    const { ctx } = makeFakeCtx([
      { id: 'w1', title: 'First', mainDir: project },
      { id: 'w2', title: 'Second', mainDir: empty },
    ])
    const res = await call(makeDeps(config), ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/workspaces`)
    assert.equal(res.statusCode, 200)
    assertNoStore(res)
    assert.match(res.headers['content-type'], /application\/json/)
    const payload = res.json()
    assert.equal(payload.ok, true)
    assert.equal(payload.value.defaultProject, cwdProject)
    assert.deepEqual(
      payload.value.projects.map((entry: any) => ({ id: entry.id, title: entry.title, path: entry.path })),
      [
        { id: 'w1', title: 'First', path: project },
        { id: 'w2', title: 'Second', path: empty },
        { id: null, title: path.basename(cwdProject), path: cwdProject },
      ],
    )
  })

  it('falls back to config.cwd alone (not process.cwd) when no registry exists', async () => {
    const project = makeProject()
    const config = makeConfig(project)
    const bareCtx: any = { get: () => undefined }
    const res = await call(makeDeps(config), bareCtx, 'GET', `${WEB_ROUTE_PREFIX}/api/workspaces`)
    assert.equal(res.statusCode, 200)
    const payload = res.json()
    assert.equal(payload.value.defaultProject, project)
    assert.deepEqual(
      payload.value.projects.map((entry: any) => entry.path),
      [project],
    )
  })

  it('degrades to config.cwd when the registry throws', async () => {
    const project = makeProject()
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([], { listThrows: true })
    const res = await call(makeDeps(config), ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/workspaces`)
    assert.equal(res.statusCode, 200)
    const payload = res.json()
    assert.deepEqual(
      payload.value.projects.map((entry: any) => entry.path),
      [project],
    )
  })

  it('uses process.cwd() only when neither a registered workspace nor config.cwd exists', async () => {
    const config = Config({})
    const bareCtx: any = { get: () => undefined }
    const res = await call(makeDeps(config), bareCtx, 'GET', `${WEB_ROUTE_PREFIX}/api/workspaces`)
    assert.equal(res.statusCode, 200)
    const payload = res.json()
    assert.deepEqual(
      payload.value.projects.map((entry: any) => entry.path),
      [fs.realpathSync.native(process.cwd())],
    )
  })
})

describe('GET /graphify-workbench/api/status', () => {
  it('reports stats, confidence, god nodes, communities, artifacts, freshness, runtime and config', async () => {
    const project = makeProject()
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const res = await call(
      makeDeps(config),
      ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/api/status?path=${encodeURIComponent(project)}`,
    )
    assert.equal(res.statusCode, 200)
    assertNoStore(res)
    const { ok, value } = res.json()
    assert.equal(ok, true)
    assert.equal(value.project, project)
    assert.equal(value.graphPath, path.join(project, 'graphify-out', 'graph.json'))
    assert.equal(value.hasGraph, true)
    assert.equal(value.graphError, null)
    assert.equal(value.version, '0.9.133')
    assert.equal(typeof value.graphBytes, 'number')
    assert.equal(value.graphBytes > 0, true)

    assert.equal(value.stats.nodes, 4)
    assert.equal(value.stats.edges, 4)
    assert.equal(value.stats.communities, 2)
    assert.deepEqual(
      {
        extracted: value.stats.confidence.extracted,
        inferred: value.stats.confidence.inferred,
        ambiguous: value.stats.confidence.ambiguous,
        total: value.stats.confidence.total,
      },
      { extracted: 2, inferred: 1, ambiguous: 1, total: 4 },
    )
    assert.deepEqual(value.stats.confidence.edges, { extracted: 2, inferred: 1, ambiguous: 1 })
    assert.deepEqual(value.stats.confidence.nodes, { extracted: 0, inferred: 0, ambiguous: 0 })
    assert.deepEqual(value.stats.godNodes, [
      { id: 'c', label: 'gamma()', degree: 3 },
      { id: 'a', label: 'alpha()', degree: 2 },
    ])
    assert.deepEqual(value.stats.communitiesTop, [
      { id: 0, name: 'Core', size: 2, labels: ['alpha()', 'beta()'] },
      { id: 1, name: 'Utils', size: 2, labels: ['gamma()', 'delta()'] },
    ])

    assert.equal(value.artifacts.report, true)
    assert.equal(value.artifacts.html, true)
    assert.equal(value.artifacts.wiki, true)
    assert.equal(value.artifacts.graphJson, true)
    assert.equal(value.artifacts.analysis, true)
    assert.equal(value.artifacts.reportPath, path.join(project, 'graphify-out', 'GRAPH_REPORT.md'))
    assert.equal(value.artifacts.htmlPath, path.join(project, 'graphify-out', 'graph.html'))
    assert.equal(value.artifacts.wikiPath, path.join(project, 'graphify-out', 'wiki', 'index.md'))
    assert.equal(value.artifacts.graphJsonPath, path.join(project, 'graphify-out', 'graph.json'))

    assert.equal(typeof value.freshness.state, 'string')
    assert.equal(typeof value.runtime.available, 'boolean')
    assert.equal(typeof value.runtime.command, 'string')
    assert.equal(typeof value.runtime.source, 'string')
    assert.equal(typeof value.runtime.remediation, 'string')
    assert.deepEqual(value.config, { toolMode: 'compact', guard: { mode: 'strict', nudgeCap: 2 } })
  })

  it('computes god nodes from link degrees when no analysis sidecar exists', async () => {
    const project = makeProject({ analysis: null })
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const res = await call(
      makeDeps(config),
      ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/api/status?path=${encodeURIComponent(project)}`,
    )
    const { value } = res.json()
    // a: links a-b, a-c => 2; c: a-c, b-c, c-d => 3; b: 2; d: 1
    assert.equal(value.stats.godNodes[0].id, 'c')
    assert.equal(value.stats.godNodes[0].degree, 3)
    assert.equal(value.stats.godNodes[0].label, 'gamma()')
    assert.deepEqual(
      value.stats.godNodes.map((node: any) => [node.id, node.degree]),
      [
        ['c', 3],
        ['a', 2],
        ['b', 2],
        ['d', 1],
      ],
    )
    assert.equal(value.artifacts.analysis, false)
  })

  it('defaults to config.cwd when no path is given and accepts a trailing separator', async () => {
    const project = makeProject()
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const deps = makeDeps(config)

    const bare = await call(deps, ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/status`)
    assert.equal(bare.statusCode, 200)
    assert.equal(bare.json().value.project, project)

    const withSlash = await call(
      deps,
      ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/api/status?path=${encodeURIComponent(project + path.sep)}`,
    )
    assert.equal(withSlash.statusCode, 200)
    assert.equal(withSlash.json().value.project, project)
  })

  it('reports an empty workspace without a graph', async () => {
    const empty = makeTempDir('gwb-empty-')
    const config = makeConfig(empty)
    const { ctx } = makeFakeCtx([{ id: 'w2', title: 'Empty', mainDir: empty }])
    const res = await call(
      makeDeps(config),
      ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/api/status?path=${encodeURIComponent(empty)}`,
    )
    assert.equal(res.statusCode, 200)
    const { value } = res.json()
    assert.equal(value.project, empty)
    assert.equal(value.hasGraph, false)
    assert.equal(value.graphError, null)
    assert.deepEqual(value.stats, {
      nodes: 0,
      edges: 0,
      communities: 0,
      confidence: {
        extracted: 0,
        inferred: 0,
        ambiguous: 0,
        total: 0,
        edges: { extracted: 0, inferred: 0, ambiguous: 0 },
        nodes: { extracted: 0, inferred: 0, ambiguous: 0 },
      },
      godNodes: [],
      communitiesTop: [],
    })
    assert.deepEqual(
      {
        report: value.artifacts.report,
        html: value.artifacts.html,
        wiki: value.artifacts.wiki,
        graphJson: value.artifacts.graphJson,
        analysis: value.artifacts.analysis,
      },
      { report: false, html: false, wiki: false, graphJson: false, analysis: false },
    )
    assert.equal(value.freshness.state, 'unknown')
  })

  it('degrades to zeros with graphError when graph.json is corrupt', async () => {
    const project = makeProject({ graph: null })
    writeFile(project, 'graphify-out/graph.json', '{not json')
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const res = await call(
      makeDeps(config),
      ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/api/status?path=${encodeURIComponent(project)}`,
    )
    assert.equal(res.statusCode, 200)
    const { value } = res.json()
    assert.equal(value.hasGraph, true)
    assert.match(value.graphError, /not readable JSON/)
    assert.equal(value.stats.nodes, 0)
  })

  it('attaches structured auto-update eligibility to a stale freshness result', async () => {
    const project = makeProject()
    const graphJson = path.join(project, 'graphify-out', 'graph.json')
    fs.writeFileSync(path.join(project, '.gitignore'), 'graphify-out/\n')
    fs.writeFileSync(path.join(project, 'app.ts'), 'export const a = 1\n')
    fs.writeFileSync(path.join(project, 'README.md'), '# Guide\n')
    const git = (args: string[]) => {
      const res = spawnSync('git', args, { cwd: project, encoding: 'utf8' })
      assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`)
    }
    git(['init'])
    git(['config', 'user.name', 'Tester'])
    git(['config', 'user.email', 'test@example.com'])
    git(['add', '.'])
    git(['commit', '-m', 'init'])
    assert.ok(writeGraphifyIndexMetadata(project, graphJson))

    // Change only a non-code file: code updates cannot refresh it.
    fs.writeFileSync(path.join(project, 'README.md'), '# Updated\n')
    const config = makeConfig(makeTempDir('gwb-cwd-'))
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const res = await call(
      makeDeps(config),
      ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/api/status?path=${encodeURIComponent(project)}`,
    )
    assert.equal(res.statusCode, 200)
    const { value } = res.json()
    assert.equal(value.freshness.state, 'stale')
    assert.equal(value.freshness.autoUpdate.kind, 'requires-full-refresh')
    assert.equal(value.freshness.autoUpdate.eligible, false)
    assert.equal(value.freshness.autoUpdate.unsupportedCount, 1)
    assert.deepEqual(value.freshness.autoUpdate.unsupportedSample, ['README.md'])
  })

  it('allows a registered workspace resolved through resolveByPath even when list() misses it', async () => {
    const project = makeProject()
    const config = makeConfig(makeTempDir('gwb-cwd-'))
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Hidden', mainDir: project }])
    // Simulate a registry whose list() does not expose this workspace but resolveByPath() does.
    ctx.get = (name: string) => {
      if (name !== 'workspaceRegistry') return undefined
      return {
        list: () => [],
        async resolveByPath(target: string) {
          return path.resolve(target) === path.resolve(project) ? { id: 'w1' } : undefined
        },
      }
    }
    const res = await call(
      makeDeps(config),
      ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/api/status?path=${encodeURIComponent(project)}`,
    )
    assert.equal(res.statusCode, 200)
    assert.equal(res.json().value.project, project)
  })

  it('parses the real graphify fixture (2.5 MB graph.json, 77 KB report) without degradation', async () => {
    const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'sample-project')
    const config = makeConfig(fixture)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Fixture', mainDir: fixture }])
    const res = await call(
      makeDeps(config),
      ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/api/status?path=${encodeURIComponent(fixture)}`,
    )
    assert.equal(res.statusCode, 200)
    const { value } = res.json()
    assert.equal(value.hasGraph, true)
    assert.equal(value.graphError, null)
    assert.ok(value.stats.nodes > 1000, `expected a real graph, got ${value.stats.nodes} nodes`)
    assert.ok(value.stats.edges > value.stats.nodes)
    assert.ok(value.stats.communities > 10)
    assert.ok(value.stats.confidence.total >= value.stats.edges)
    assert.equal(value.stats.godNodes.length, 20)
    assert.ok(value.stats.godNodes[0].degree > 0)
    assert.equal(value.stats.communitiesTop.length, 10)
    for (let i = 1; i < value.stats.communitiesTop.length; i += 1) {
      assert.ok(value.stats.communitiesTop[i - 1].size >= value.stats.communitiesTop[i].size)
    }
    assert.equal(value.artifacts.graphJson, true)
    assert.equal(value.artifacts.report, true)

    const report = await call(
      makeDeps(config),
      ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/api/report?path=${encodeURIComponent(fixture)}`,
    )
    assert.equal(report.statusCode, 200)
    assert.ok(report.body.length > 10_000)
    assert.match(report.body.toString('utf8'), /Graph|community|god/i)
  })
})

describe('project allowlist and validation', () => {
  it('rejects unregistered workspaces, missing directories, relative paths and traversal', async () => {
    const project = makeProject()
    const outsider = makeProject()
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const deps = makeDeps(config)
    const access = (target: string) =>
      call(deps, ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/status?path=${encodeURIComponent(target)}`)

    const forbidden = await access(outsider)
    assert.equal(forbidden.statusCode, 403)
    assertNoStore(forbidden)
    const forbiddenPayload = forbidden.json()
    assert.equal(forbiddenPayload.ok, false)
    assert.equal(forbiddenPayload.error.code, 'graphify/path-not-allowed')

    const traversal = await access(path.join(project, '..', path.basename(outsider)))
    assert.equal(traversal.statusCode, 403)
    assert.equal(traversal.json().error.code, 'graphify/path-not-allowed')

    const missing = await access(path.join(project, 'does-not-exist'))
    assert.equal(missing.statusCode, 404)
    assert.equal(missing.json().error.code, 'graphify/project-not-found')

    const relative = await access('relative/project')
    assert.equal(relative.statusCode, 400)
    assert.equal(relative.json().error.code, 'graphify/invalid-path')

    const fileTarget = path.join(project, 'graphify-out', 'graph.json')
    const notDir = await access(fileTarget)
    assert.equal(notDir.statusCode, 404)
    assert.equal(notDir.json().error.code, 'graphify/project-not-found')
  })

  it('rejects a workspace whose environment mainDirectory cannot be resolved', async () => {
    const project = makeProject()
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    ctx.get = (name: string) => {
      if (name !== 'workspaceRegistry') return undefined
      return {
        list: () => [{ id: 'w1', title: 'Project', defaultEnvironmentId: 'missing-env' }],
        environments: { mainDirectory: () => '' },
        resolveByPath: async () => undefined,
      }
    }
    const other = makeTempDir('gwb-other-')
    const res = await call(
      makeDeps(config),
      ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/api/status?path=${encodeURIComponent(other)}`,
    )
    assert.equal(res.statusCode, 403)
  })

  it('allows a directory inside a registered workspace (e.g. a monorepo package) but not an unrelated sibling', async () => {
    const workspaceRoot = makeTempDir('gwb-ws-root-')
    const packageRoot = path.join(workspaceRoot, 'packages', 'pkg')
    writeFile(packageRoot, 'graphify-out/graph.json', JSON.stringify({ nodes: [{ id: 'a' }], links: [] }))
    writeFile(packageRoot, 'graphify-out/GRAPH_REPORT.md', '# Package report\n')
    const outsider = makeProject()
    const config = makeConfig(makeTempDir('gwb-cwd-'))
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Workspace', mainDir: workspaceRoot }])
    const access = (target: string) =>
      call(makeDeps(config), ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/status?path=${encodeURIComponent(target)}`)

    const nested = await access(packageRoot)
    assert.equal(nested.statusCode, 200)
    assert.equal(nested.json().value.project, fs.realpathSync.native(packageRoot))
    assert.equal(nested.json().value.hasGraph, true)

    const forbidden = await access(outsider)
    assert.equal(forbidden.statusCode, 403)
    assert.equal(forbidden.json().error.code, 'graphify/path-not-allowed')
  })
})

describe('GET /graphify-workbench/api/report and /graphify-workbench/graph.html', () => {
  it('serves the markdown report with no-store', async () => {
    const project = makeProject({ report: '# Title\n\nreport body\n' })
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const res = await call(
      makeDeps(config),
      ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/api/report?path=${encodeURIComponent(project)}`,
    )
    assert.equal(res.statusCode, 200)
    assertNoStore(res)
    assert.match(res.headers['content-type'], /text\/markdown/)
    assert.equal(res.body.toString('utf8'), '# Title\n\nreport body\n')
  })

  it('returns JSON 404 when the report is missing and 413 when it exceeds the cap', async () => {
    const project = makeProject({ report: '' })
    fs.rmSync(path.join(project, 'graphify-out', 'GRAPH_REPORT.md'))
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const deps = makeDeps(config)

    const missing = await call(deps, ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/report?path=${encodeURIComponent(project)}`)
    assert.equal(missing.statusCode, 404)
    assertNoStore(missing)
    assert.equal(missing.json().ok, false)
    assert.equal(missing.json().error.code, 'graphify/no-report')

    const bigProject = makeProject({ report: 'x'.repeat(WEB_LIMITS.reportBytes + 10) })
    const bigConfig = makeConfig(bigProject)
    const bigCtx = makeFakeCtx([{ id: 'w1', title: 'Big', mainDir: bigProject }])
    const tooBig = await call(
      makeDeps(bigConfig),
      bigCtx.ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/api/report?path=${encodeURIComponent(bigProject)}`,
    )
    assert.equal(tooBig.statusCode, 413)
    assert.equal(tooBig.json().error.code, 'graphify/report-too-large')
  })

  it('serves graph.html as sandboxed same-origin HTML', async () => {
    const project = makeProject({ html: '<!doctype html><html><body><p>interactive graph</p></body></html>' })
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const res = await call(
      makeDeps(config),
      ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/graph.html?path=${encodeURIComponent(project)}`,
    )
    assert.equal(res.statusCode, 200)
    assertNoStore(res)
    assert.match(res.headers['content-type'], /text\/html/)
    assert.equal(res.headers['x-content-type-options'], 'nosniff')
    assert.match(res.headers['content-security-policy'], /^sandbox /)
    assert.match(res.headers['content-security-policy'], /allow-scripts/)
    assert.match(res.body.toString('utf8'), /interactive graph/)
  })

  it('returns JSON 404 for a missing graph.html and rejects unknown queries', async () => {
    const project = makeProject()
    fs.rmSync(path.join(project, 'graphify-out', 'graph.html'))
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const res = await call(
      makeDeps(config),
      ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/graph.html?path=${encodeURIComponent(project)}`,
    )
    assert.equal(res.statusCode, 404)
    assert.equal(res.json().error.code, 'graphify/no-html')
    const unknown = await call(makeDeps(config), ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/nope`)
    assert.equal(unknown.statusCode, 404)
    assert.equal(unknown.json().error.code, 'graphify/not-found')
  })

  it('rejects a symlinked artifact that resolves outside the project', async (t) => {
    const project = makeProject({ report: '' })
    const outside = makeTempDir('gwb-outside-')
    const secret = path.join(outside, 'secret.md')
    fs.writeFileSync(secret, 'top secret')
    const link = path.join(project, 'graphify-out', 'GRAPH_REPORT.md')
    fs.rmSync(link, { force: true })
    try {
      fs.symlinkSync(secret, link, 'file')
    } catch (error) {
      t.skip(`symlinks unavailable on this host: ${String((error as Error).message)}`)
      return
    }
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const res = await call(
      makeDeps(config),
      ctx,
      'GET',
      `${WEB_ROUTE_PREFIX}/api/report?path=${encodeURIComponent(project)}`,
    )
    assert.equal(res.statusCode, 403)
    assert.equal(res.json().error.code, 'graphify/artifact-outside-project')
  })
})

describe('POST /graphify-workbench/api/build', () => {
  it('validates the project, calls the build op with mode/projectRoot/signal, and returns its result', async () => {
    const project = makeProject()
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const calls: any[] = []
    const ops = {
      build: async (cfg: any, request: any) => {
        calls.push({ cfg, request })
        return { ok: true, text: 'built graph', exitCode: 0 }
      },
    }
    const deps = makeDeps(config, ops)
    const res = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build`, { mode: 'code', path: project })
    assert.equal(res.statusCode, 200)
    assertNoStore(res)
    assert.deepEqual(res.json(), {
      ok: true,
      value: { ok: true, text: 'built graph', exitCode: 0, mode: 'code', project },
    })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].cfg, config)
    assert.equal(calls[0].request.mode, 'code')
    assert.equal(calls[0].request.projectRoot, project)
    assert.equal(calls[0].request.signal instanceof AbortSignal, true)

    for (const mode of ['update', 'full']) {
      const next = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build`, { mode, path: project })
      assert.equal(next.statusCode, 200)
      assert.equal(next.json().value.mode, mode)
    }
    assert.equal(calls.length, 3)
  })

  it('passes a non-zero CLI result through as HTTP 200 with value.ok=false', async () => {
    const project = makeProject()
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const ops = { build: async () => ({ ok: false, text: 'graphify failed: no API key', exitCode: 2 }) }
    const res = await call(makeDeps(config, ops), ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build`, {
      mode: 'full',
      path: project,
    })
    assert.equal(res.statusCode, 200)
    assert.deepEqual(res.json(), {
      ok: true,
      value: { ok: false, text: 'graphify failed: no API key', exitCode: 2, mode: 'full', project },
    })
  })

  it('returns JSON 500 when the build op throws', async () => {
    const project = makeProject()
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const ops = {
      build: async () => {
        throw new Error('spawn exploded')
      },
    }
    const res = await call(makeDeps(config, ops), ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build`, {
      mode: 'code',
      path: project,
    })
    assert.equal(res.statusCode, 500)
    assert.equal(res.json().ok, false)
    assert.equal(res.json().error.code, 'graphify/build-failed')
    assert.match(res.json().error.message, /spawn exploded/)
  })

  it('rejects invalid modes, disallowed projects, malformed JSON and oversized bodies before calling the op', async () => {
    const project = makeProject()
    const outsider = makeProject()
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    let called = 0
    const ops = {
      build: async () => {
        called += 1
        return { ok: true, text: 'should not run', exitCode: 0 }
      },
    }
    const deps = makeDeps(config, ops)

    const badMode = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build`, { mode: 'destroy', path: project })
    assert.equal(badMode.statusCode, 400)
    assert.equal(badMode.json().error.code, 'graphify/invalid-mode')

    const badModeType = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build`, { mode: 3, path: project })
    assert.equal(badModeType.statusCode, 400)
    assert.equal(badModeType.json().error.code, 'graphify/invalid-mode')

    const badPathType = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build`, { mode: 'code', path: 42 })
    assert.equal(badPathType.statusCode, 400)
    assert.equal(badPathType.json().error.code, 'graphify/invalid-path')

    const forbidden = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build`, { mode: 'code', path: outsider })
    assert.equal(forbidden.statusCode, 403)
    assert.equal(forbidden.json().error.code, 'graphify/path-not-allowed')

    const malformed = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build`, '{"mode":')
    assert.equal(malformed.statusCode, 400)
    assert.equal(malformed.json().error.code, 'graphify/invalid-json')

    const notObject = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build`, '[1,2,3]')
    assert.equal(notObject.statusCode, 400)
    assert.equal(notObject.json().error.code, 'graphify/invalid-json')

    const oversized = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build`, {
      mode: 'code',
      path: project,
      padding: 'x'.repeat(WEB_LIMITS.bodyBytes + 100),
    })
    assert.equal(oversized.statusCode, 413)
    assert.equal(oversized.json().error.code, 'graphify/body-too-large')

    assert.equal(called, 0)
  })

  it('rejects GET with 405 and an Allow header', async () => {
    const project = makeProject()
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const res = await call(makeDeps(config), ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/build?path=${encodeURIComponent(project)}`)
    assert.equal(res.statusCode, 405)
    assert.equal(res.headers.allow, 'POST')
    assert.equal(res.json().error.code, 'graphify/method-not-allowed')
  })
})

describe('POST /graphify-workbench/api/export', () => {
  it('calls the export op with format/projectRoot/signal and passes the result through', async () => {
    const project = makeProject()
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    const calls: any[] = []
    const ops = {
      export: async (cfg: any, request: any) => {
        calls.push({ cfg, request })
        return { ok: true, text: 'wrote wiki', exitCode: 0 }
      },
    }
    const res = await call(makeDeps(config, ops), ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/export`, {
      format: 'wiki',
      path: project,
    })
    assert.equal(res.statusCode, 200)
    assertNoStore(res)
    assert.deepEqual(res.json(), {
      ok: true,
      value: { ok: true, text: 'wrote wiki', exitCode: 0, format: 'wiki', project },
    })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].request.format, 'wiki')
    assert.equal(calls[0].request.projectRoot, project)
    assert.equal(calls[0].request.signal instanceof AbortSignal, true)
  })

  it('rejects unsupported formats and disallowed projects', async () => {
    const project = makeProject()
    const outsider = makeProject()
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    let called = 0
    const ops = {
      export: async () => {
        called += 1
        return { ok: true, text: 'nope', exitCode: 0 }
      },
    }
    const deps = makeDeps(config, ops)

    const badFormat = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/export`, {
      format: 'shell;rm -rf',
      path: project,
    })
    assert.equal(badFormat.statusCode, 400)
    assert.equal(badFormat.json().error.code, 'graphify/invalid-format')

    const badFormatType = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/export`, {
      format: ['wiki'],
      path: project,
    })
    assert.equal(badFormatType.statusCode, 400)
    assert.equal(badFormatType.json().error.code, 'graphify/invalid-format')

    const badPath = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/export`, {
      format: 'wiki',
      path: { evil: true },
    })
    assert.equal(badPath.statusCode, 400)
    assert.equal(badPath.json().error.code, 'graphify/invalid-path')

    const forbidden = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/export`, {
      format: 'wiki',
      path: outsider,
    })
    assert.equal(forbidden.statusCode, 403)
    assert.equal(called, 0)
  })

  it('defaults format to wiki when omitted', async () => {
    const project = makeProject()
    const config = makeConfig(project)
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    let seen = ''
    const ops = {
      export: async (_cfg: any, request: any) => {
        seen = request.format
        return { ok: true, text: 'ok', exitCode: 0 }
      },
    }
    const res = await call(makeDeps(config, ops), ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/export`, { path: project })
    assert.equal(res.statusCode, 200)
    assert.equal(seen, 'wiki')
  })
})

describe('background build jobs, cancel and automatic scope routes', () => {
  function makeJobProject(): { project: string; config: any; ctx: any } {
    const project = makeTempDir('gwb-job-route-')
    writeFile(project, 'app/main.py', 'def main():\n    return 1\n')
    writeFile(project, '_backups/old/main.py', 'def old():\n    return 2\n')
    const config = makeConfig(project)
    config.scope.ai = false
    const { ctx } = makeFakeCtx([{ id: 'w1', title: 'Project', mainDir: project }])
    return { project, config, ctx }
  }

  async function waitJob(deps: any, ctx: any, project: string, done: (status: string) => boolean): Promise<any> {
    let latest: any = null
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const res = await call(deps, ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/build/jobs/current?path=${encodeURIComponent(project)}`)
      assert.equal(res.statusCode, 200)
      latest = res.json().value.job
      if (latest && done(latest.status)) return latest
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    throw new Error(`timed out waiting for job status; latest=${JSON.stringify(latest)}`)
  }

  it('starts a background job, re-attaches via current, applies auto scope, and exposes the stored plan', async () => {
    const { project, config, ctx } = makeJobProject()
    const seen: any[] = []
    const jobs = new BuildJobManager({
      config,
      scopeAi: { enabled: false },
      runBuild: async (_cfg: any, request: any) => {
        seen.push({ mode: request.mode, root: request.projectRoot, timeoutMs: request.timeoutMs, hasSignal: request.signal instanceof AbortSignal })
        request.onOutput?.('[graphify watch] Rebuilt: 2 nodes\n')
        request.onOutput?.('Done - 1 communities.\n')
        return { ok: true, text: 'Done', exitCode: 0 }
      },
    })
    const deps = { config, resolver: new ProjectResolver(config), jobs }
    try {
      const start = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build/jobs`, { mode: 'code', path: project })
      assert.equal(start.statusCode, 200)
      assertNoStore(start)
      const started = start.json().value
      assert.equal(started.attached, false)
      assert.equal(started.job.mode, 'code')
      assert.ok(started.job.id)
      assert.equal(started.job.root, project)

      const finished = await waitJob(deps, ctx, project, (status) => status === 'succeeded' || status === 'failed')
      assert.equal(finished.status, 'succeeded')
      assert.equal(finished.exitCode, 0)
      assert.equal(finished.plan.excludes.includes('_backups/'), true)
      assert.match(finished.log, /\[scope\] Workspace scan scope/)
      assert.match(finished.log, /skip _backups\//)
      assert.match(finished.log, /Rebuilt: 2 nodes/)
      assert.match(finished.log, /Done - 1 communities/)
      assert.match(finished.log, /Build finished successfully/)
      assert.equal(seen.length, 1)
      assert.equal(seen[0].mode, 'code')
      assert.equal(seen[0].timeoutMs, 0)
      assert.equal(seen[0].hasSignal, true)
      const ignore = fs.readFileSync(path.join(project, '.graphifyignore'), 'utf8')
      assert.match(ignore, /_backups\//)
      assert.equal(ignore.includes('app/'), false)
      assert.equal(fs.existsSync(path.join(project, 'graphify-out', '.dsh-graphify-build.log')), true)
      assert.equal(fs.existsSync(path.join(project, 'graphify-out', '.dsh-graphify-job.json')), true)

      const scope = await call(deps, ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/scope?path=${encodeURIComponent(project)}`)
      assert.equal(scope.statusCode, 200)
      assert.equal(scope.json().value.enabled, true)
      assert.equal(scope.json().value.plan.excludes.includes('_backups/'), true)
    } finally {
      jobs.dispose()
    }
  })

  it('re-analyzes and applies scope through POST /api/scope/plan and serves GET /api/scope', async () => {
    const { project, config, ctx } = makeJobProject()
    const deps = { config, resolver: new ProjectResolver(config) }
    const initial = await call(deps, ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/scope?path=${encodeURIComponent(project)}`)
    assert.equal(initial.statusCode, 200)
    assert.equal(initial.json().value.enabled, true)
    assert.equal(initial.json().value.plan, null)

    const planned = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/scope/plan`, { path: project })
    assert.equal(planned.statusCode, 200)
    const value = planned.json().value
    assert.equal(value.changed, true)
    assert.equal(value.plan.excludes.includes('_backups/'), true)
    assert.equal(value.plan.ai.used, false)
    assert.match(fs.readFileSync(path.join(project, '.graphifyignore'), 'utf8'), /_backups\//)

    const stored = await call(deps, ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/scope?path=${encodeURIComponent(project)}`)
    assert.equal(stored.statusCode, 200)
    assert.equal(stored.json().value.plan.signature, value.plan.signature)
    const again = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/scope/plan`, { path: project })
    assert.equal(again.statusCode, 200)
    assert.equal(again.json().value.changed, false)
  })

  it('cancels a running job through POST /api/build/jobs/cancel', async () => {
    const { project, config, ctx } = makeJobProject()
    config.scope.enabled = false
    let startedResolve!: () => void
    const started = new Promise<void>((resolve) => {
      startedResolve = resolve
    })
    const jobs = new BuildJobManager({
      config,
      scopeEnabled: false,
      runBuild: async (_cfg: any, request: any) => {
        request.onOutput?.('long step...\n')
        startedResolve()
        return await new Promise((resolve) => {
          request.signal?.addEventListener(
            'abort',
            () => {
              resolve({ ok: false, text: '[Graphify update cancelled]', exitCode: null })
            },
            { once: true },
          )
        })
      },
    })
    const deps = { config, resolver: new ProjectResolver(config), jobs }
    try {
      const res = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build/jobs`, { mode: 'update', path: project })
      assert.equal(res.statusCode, 200)
      await started
      await waitJob(deps, ctx, project, (status) => status === 'running')
      const cancel = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build/jobs/cancel`, { path: project })
      assert.equal(cancel.statusCode, 200)
      assert.ok(cancel.json().value.job)
      const finished = await waitJob(deps, ctx, project, (status) => status === 'cancelled' || status === 'failed')
      assert.equal(finished.status, 'cancelled')
      assert.match(finished.log, /Build cancelled/)
    } finally {
      jobs.dispose()
    }
  })

  it('validates mode/path, rejects outsiders/malformed bodies, and returns 405 with Allow for wrong methods', async () => {
    const { project, config, ctx } = makeJobProject()
    const outsider = makeTempDir('gwb-job-outsider-')
    let buildCalls = 0
    const jobs = new BuildJobManager({
      config,
      scopeEnabled: false,
      runBuild: async () => {
        buildCalls += 1
        return { ok: true, text: 'ok', exitCode: 0 }
      },
    })
    const deps = { config, resolver: new ProjectResolver(config), jobs }
    try {
      const badMode = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build/jobs`, { mode: 'destroy', path: project })
      assert.equal(badMode.statusCode, 400)
      assert.equal(badMode.json().error.code, 'graphify/invalid-mode')
      const badModeType = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build/jobs`, { mode: 7, path: project })
      assert.equal(badModeType.statusCode, 400)
      const badPath = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build/jobs`, { mode: 'code', path: 42 })
      assert.equal(badPath.statusCode, 400)
      const forbidden = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build/jobs`, { mode: 'code', path: outsider })
      assert.equal(forbidden.statusCode, 403)
      assert.equal(forbidden.json().error.code, 'graphify/path-not-allowed')
      const forbiddenCurrent = await call(deps, ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/build/jobs/current?path=${encodeURIComponent(outsider)}`)
      assert.equal(forbiddenCurrent.statusCode, 403)
      const forbiddenScope = await call(deps, ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/scope?path=${encodeURIComponent(outsider)}`)
      assert.equal(forbiddenScope.statusCode, 403)
      const forbiddenPlan = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/scope/plan`, { path: outsider })
      assert.equal(forbiddenPlan.statusCode, 403)
      const malformed = await call(deps, ctx, 'POST', `${WEB_ROUTE_PREFIX}/api/build/jobs`, '{"mode":')
      assert.equal(malformed.statusCode, 400)
      assert.equal(malformed.json().error.code, 'graphify/invalid-json')
      const wrongMethod = await call(deps, ctx, 'GET', `${WEB_ROUTE_PREFIX}/api/build/jobs`)
      assert.equal(wrongMethod.statusCode, 405)
      assert.equal(wrongMethod.headers.allow, 'POST')
      assert.equal(buildCalls, 0)
    } finally {
      jobs.dispose()
    }
  })
})
