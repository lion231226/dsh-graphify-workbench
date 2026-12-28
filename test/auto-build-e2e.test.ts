import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { Config } from '../src/config.ts'
import { ProjectResolver } from '../src/project-resolver.ts'
import { registerAutoIndex } from '../src/auto-index.ts'
import { BuildJobManager } from '../src/build-jobs.ts'
import { resolveCliRuntime } from '../src/cli-ops.ts'

/**
 * Real-Graphify end-to-end check for automatic mode: a graph-less workspace is
 * bootstrapped after a session opens, and a source edit triggers an incremental
 * update through the shared build-job manager. Gated behind GRAPHIFY_E2E=1; it
 * runs in a throwaway temp project and never touches a real workspace.
 */
const E2E = process.env.GRAPHIFY_E2E === '1'
const skipReason = E2E ? false : 'set GRAPHIFY_E2E=1 to run the real Graphify auto-build end-to-end test'

function makeTempProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'graphify-auto-e2e-'))
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'auto-e2e-fixture', private: true, type: 'module' }), 'utf8')
  fs.writeFileSync(
    path.join(dir, 'src', 'math.ts'),
    [
      'export function add(a: number, b: number): number {',
      '  return a + b',
      '}',
      '',
      'export function sumAll(values: number[]): number {',
      '  return values.reduce((acc, value) => acc + value, 0)',
      '}',
      '',
    ].join('\n'),
    'utf8',
  )
  fs.writeFileSync(
    path.join(dir, 'src', 'app.ts'),
    ["import { add, sumAll } from './math.ts'", '', 'export function totalPrice(items: number[]): number {', '  return sumAll(items) + add(1, 2)', '}', '',].join('\n'),
    'utf8',
  )
  return dir
}

async function waitFor(predicate: () => boolean, timeoutMs: number, label: string): Promise<void> {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`timed out waiting for ${label}`)
}

function readJob(root: string): { status?: string; mode?: string } | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'graphify-out', '.dsh-graphify-job.json'), 'utf8'))
  } catch {
    return null
  }
}

describe('automatic mode with the real Graphify CLI', () => {
  it('bootstraps a graph for a graph-less workspace on session open and incrementally updates it after an edit', async (context) => {
    if (!E2E) {
      context.skip(skipReason)
      return
    }
    const cli = resolveCliRuntime(Config({}))
    assert.equal(cli.available, true, `Graphify CLI must be installed: ${cli.reason ?? 'unavailable'}`)
    const root = makeTempProject()
    const stateFile = path.join(os.tmpdir(), `graphify-auto-state-${process.pid}-${Date.now()}.json`)
    const listeners = new Map<string, Array<(payload: unknown) => void>>()
    const ctx = {
      on(event: string, listener: (payload: unknown) => void) {
        const list = listeners.get(event) ?? []
        list.push(listener)
        listeners.set(event, list)
        return () => {
          const current = listeners.get(event) ?? []
          const index = current.indexOf(listener)
          if (index >= 0) current.splice(index, 1)
        }
      },
      get(name: string) {
        if (name === 'workspaceRegistry') return { list: () => [{ mainDirectory: root }] }
        return undefined
      },
      effect() {
        return () => {}
      },
      emit(event: string, payload?: unknown) {
        for (const listener of [...(listeners.get(event) ?? [])]) listener(payload)
      },
    }
    const config = Config({
      cwd: root,
      autoIndex: {
        mode: 'auto',
        debounceMs: 300,
        minIntervalMs: 300,
        autoBuildDelayMs: 100,
        maxConcurrentRuns: 1,
        discoverIntervalMs: 0,
      },
    })
    const jobs = new BuildJobManager({ config, scopeEnabled: false })
    const autoLogs: string[] = []
    const jobHistory: string[] = []
    const logger = {
      debug: (...args: unknown[]) => autoLogs.push(`${new Date().toISOString()} debug ${args.map(String).join(' ')}`),
      info: (...args: unknown[]) => autoLogs.push(`${new Date().toISOString()} info ${args.map(String).join(' ')}`),
      warn: (...args: unknown[]) => autoLogs.push(`${new Date().toISOString()} warn ${args.map(String).join(' ')}`),
    }
    const release = registerAutoIndex(ctx as unknown as Context, {
      config,
      resolver: new ProjectResolver(config),
      jobs,
      logger,
      runtime: {
        stateFile,
        checkFreshness: () => ({ state: 'fresh' }),
        watch: (watchRoot, options, listener) => {
          const watcher = fs.watch(watchRoot, options, (eventType, filename) => {
            const name = filename == null ? '(null)' : String(filename)
            if (!name.replace(/\\/g, '/').includes('graphify-out')) {
              autoLogs.push(`${new Date().toISOString()} watch ${eventType} ${name}`)
            }
            listener(eventType, filename == null ? null : String(filename))
          })
          return watcher
        },
      },
    })
    const graphPath = path.join(root, 'graphify-out', 'graph.json')
    const historyTimer = setInterval(() => {
      const job = readJob(root)
      if (!job) return
      const entry = `${job.id}:${job.mode}:${job.status}`
      if (jobHistory[jobHistory.length - 1] !== entry) jobHistory.push(entry)
    }, 50)
    try {
      // Baseline graph-less workspace: watched, not built eagerly.
      await new Promise((resolve) => setTimeout(resolve, 600))
      assert.equal(fs.existsSync(graphPath), false, 'baseline workspace must not be built before a session opens')

      // A session opening in the workspace requests an automatic bootstrap build.
      ctx.emit('agent/created', { agent: { session: { header: { cwd: root } } }, source: 'startup' })
      await waitFor(() => fs.existsSync(graphPath), 120_000, 'bootstrap graph.json')
      try {
        await waitFor(() => {
          const job = readJob(root)
          return job?.status === 'succeeded' && job?.mode === 'code'
        }, 20_000, 'bootstrap job success')
      } catch (error) {
        const logPath = path.join(root, 'graphify-out', '.dsh-graphify-build.log')
        const log = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '(no build log)'
        throw new Error(
          `${(error as Error).message}; history=${jobHistory.join(' -> ')}; job=${JSON.stringify(readJob(root))}; auto logs=${autoLogs.slice(-80).join(' | ')}; log tail=${log.slice(-1200)}`,
        )
      }
      const firstGraph = JSON.parse(fs.readFileSync(graphPath, 'utf8')) as { nodes?: unknown[]; edges?: unknown[] }
      assert.ok((firstGraph.nodes?.length ?? 0) > 0, 'bootstrap graph should contain nodes')
      const bootstrapLog = fs.readFileSync(path.join(root, 'graphify-out', '.dsh-graphify-build.log'), 'utf8')
      assert.match(bootstrapLog, /Build finished successfully/)

      // A source edit triggers an incremental update, not another bootstrap.
      await new Promise((resolve) => setTimeout(resolve, 500))
      const beforeMtime = fs.statSync(graphPath).mtimeMs
      fs.appendFileSync(
        path.join(root, 'src', 'math.ts'),
        ['', 'export function multiply(a: number, b: number): number {', '  return a * b', '}', ''].join('\n'),
        'utf8',
      )
      await waitFor(() => fs.existsSync(graphPath) && fs.statSync(graphPath).mtimeMs > beforeMtime, 120_000, 'updated graph.json')
      await waitFor(() => {
        const job = readJob(root)
        return job?.status === 'succeeded' && job?.mode === 'update'
      }, 60_000, 'update job success')
      const secondGraph = JSON.parse(fs.readFileSync(graphPath, 'utf8')) as { nodes?: Array<{ id?: string; label?: string }> }
      const labels = (secondGraph.nodes ?? []).map((node) => `${node.id ?? ''} ${node.label ?? ''}`).join('\n')
      assert.ok(labels.includes('multiply'), 'updated graph should include the newly added symbol')
    } finally {
      clearInterval(historyTimer)
      release()
      try {
        jobs.dispose()
      } catch {
        // Ignore.
      }
      try {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
      } catch {
        // Best-effort cleanup of the temp project only.
      }
      try {
        fs.rmSync(stateFile, { force: true })
      } catch {
        // Ignore.
      }
    }
  })
})
