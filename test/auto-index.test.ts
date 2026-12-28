import { afterEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import {
  AutoIndexScheduler,
  DEFAULT_AUTO_INDEX_SETTINGS,
  extractAgentCwd,
  isIgnoredWatchPath,
  registerAutoIndex,
  resolveAutoIndexSettings,
} from '../src/auto-index.ts'
import { ProjectResolver } from '../src/project-resolver.ts'
import type { Config } from '../src/config.ts'
import type { BuildRequest, CliOpResult } from '../src/cli-ops.ts'

// ---------------------------------------------------------------------------
// Fixtures and fakes (deterministic clock, temp projects, fake watcher/runner)
// ---------------------------------------------------------------------------

const tempRoots: string[] = []

afterEach(() => {
  for (const dir of tempRoots.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {
      // Temp cleanup must not mask a test failure.
    }
  }
})

function tempDir(prefix = 'dsh-gfy-auto-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempRoots.push(dir)
  return dir
}

function addGraph(dir: string): void {
  fs.mkdirSync(path.join(dir, 'graphify-out'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'graphify-out', 'graph.json'), '{"nodes":[],"links":[]}\n')
}

/** Temp directory containing graphify-out/graph.json. */
function projectDir(): string {
  const dir = tempDir()
  addGraph(dir)
  return dir
}

/** Graph-less temp project with one source file so a bootstrap build has work to do. */
function sourceProjectDir(): string {
  const dir = tempDir()
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'src', 'index.ts'), 'export const value = 1\n')
  return dir
}

function makeConfig(autoIndex: unknown, cwd?: string): Config {
  return {
    cwd: cwd ?? process.cwd(),
    autoDetect: true,
    graphPath: undefined,
    autoIndex,
  } as unknown as Config
}

interface FakeTimer {
  at: number
  fn: () => void
}

function createClock(start = 1_000_000) {
  let time = start
  let nextId = 1
  const timers = new Map<number, FakeTimer>()
  return {
    startTime: start,
    now: () => time,
    setTimeout(fn: () => void, ms: number): unknown {
      const id = nextId++
      timers.set(id, { at: time + Math.max(0, ms), fn })
      return id
    },
    clearTimeout(handle: unknown): void {
      timers.delete(handle as number)
    },
    advance(ms: number): void {
      const target = time + ms
      for (;;) {
        let foundId: number | undefined
        let foundAt = Number.POSITIVE_INFINITY
        for (const [id, timer] of timers) {
          if (timer.at <= target && timer.at < foundAt) {
            foundAt = timer.at
            foundId = id
          }
        }
        if (foundId === undefined) break
        const timer = timers.get(foundId)!
        timers.delete(foundId)
        time = timer.at
        timer.fn()
      }
      time = target
    },
    pendingCount(): number {
      return timers.size
    },
    pendingAt(): number[] {
      return [...timers.values()].map((timer) => timer.at)
    },
  }
}

type Clock = ReturnType<typeof createClock>

/** Let already-resolved runner promises and their `.finally` bookkeeping run. */
async function settle(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve))
  await new Promise<void>((resolve) => setImmediate(resolve))
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

type WatchListener = (eventType: string, filename: string | null) => void

interface FakeWatcher {
  root: string
  options: unknown
  closed: boolean
  errorListeners: Array<(error: unknown) => void>
  emit(filename: string | Buffer | null, eventType?: string): void
  emitError(error: unknown): void
  on(event: 'error', listener: (error: unknown) => void): FakeWatcher
  close(): void
}

function createWatchSpy() {
  const watchers: FakeWatcher[] = []
  const calls: Array<{ root: string; options: unknown }> = []
  const watch = (root: string, options: { recursive: true }, listener: WatchListener): FakeWatcher => {
    calls.push({ root, options })
    const errorListeners: Array<(error: unknown) => void> = []
    const watcher: FakeWatcher = {
      root,
      options,
      closed: false,
      errorListeners,
      emit(filename, eventType = 'change') {
        const name = filename == null ? null : Buffer.isBuffer(filename) ? filename.toString('utf8') : String(filename)
        listener(eventType, name)
      },
      emitError(error) {
        for (const listenerFn of [...errorListeners]) listenerFn(error)
      },
      on(event, listenerFn) {
        if (event === 'error') errorListeners.push(listenerFn)
        return watcher
      },
      close() {
        watcher.closed = true
      },
    }
    watchers.push(watcher)
    return watcher
  }
  return { watchers, calls, watch }
}

function createLogSpy() {
  const entries: Array<{ level: 'debug' | 'info' | 'warn'; text: string }> = []
  const push = (level: 'debug' | 'info' | 'warn') => (...args: unknown[]) => {
    entries.push({ level, text: args.map(String).join(' ') })
  }
  const logger = { debug: push('debug'), info: push('info'), warn: push('warn') }
  return {
    logger,
    entries,
    warnings: () => entries.filter((entry) => entry.level === 'warn'),
    infos: () => entries.filter((entry) => entry.level === 'info'),
  }
}

interface RunRecord {
  config: Config
  request: BuildRequest
  at: number
}

function createHarness(options: {
  autoIndex?: unknown
  debounceMs?: number
  minIntervalMs?: number
  run?: ((config: Config, request: BuildRequest) => unknown) | null
  resolver?: ProjectResolver | null
  watch?: ((root: string, opts: { recursive: true }, listener: WatchListener) => FakeWatcher) | null
  isCliAvailable?: () => boolean
  checkFreshness?: (root: string) => { state: 'fresh' | 'stale' | 'unknown'; autoUpdateEligible?: boolean; reason?: string; autoUpdateBlockReason?: string }
  jobs?: unknown
} = {}) {
  const clock = createClock()
  const watchSpy = createWatchSpy()
  const logSpy = createLogSpy()
  const runs: RunRecord[] = []
  const config = makeConfig(options.autoIndex ?? { mode: 'watch' })
  const runImpl =
    options.run === null
      ? undefined
      : (options.run ?? (async () => ({ ok: true, text: 'updated', exitCode: 0 })))
  const recordingRun = runImpl
    ? (c: Config, request: BuildRequest): Promise<CliOpResult> => {
        runs.push({ config: c, request, at: clock.now() })
        return runImpl(c, request) as Promise<CliOpResult>
      }
    : undefined
  const scheduler = new AutoIndexScheduler({
    config,
    resolver:
      options.resolver === undefined
        ? new ProjectResolver(config)
        : options.resolver === null
          ? undefined
          : options.resolver,
    logger: logSpy.logger,
    now: clock.now,
    watch: options.watch === undefined ? watchSpy.watch : options.watch,
    run: recordingRun,
    isCliAvailable: options.isCliAvailable,
    checkFreshness: options.checkFreshness,
    jobs: options.jobs as never,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    debounceMs: options.debounceMs,
    minIntervalMs: options.minIntervalMs,
  })
  return { clock, watchSpy, logSpy, runs, config, scheduler }
}

function createFakeContext(services: Record<string, unknown> = {}) {
  const listeners = new Map<string, Array<(payload: unknown) => void>>()
  const onCalls: string[] = []
  const context = {
    onCalls,
    on(event: string, listener: (payload: unknown) => void) {
      onCalls.push(event)
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {
        const current = listeners.get(event)
        if (!current) return
        const index = current.indexOf(listener)
        if (index >= 0) current.splice(index, 1)
      }
    },
    get(name: string) {
      return services[name]
    },
    emit(event: string, payload: unknown) {
      for (const listener of [...(listeners.get(event) ?? [])]) listener(payload)
    },
    listenerCount(event: string) {
      return listeners.get(event)?.length ?? 0
    },
  }
  return context
}

// ---------------------------------------------------------------------------
// Pure helpers: settings + path filter + payload extraction
// ---------------------------------------------------------------------------

describe('auto-index helpers', () => {
  it('normalizes autoIndex settings with safe defaults', () => {
    const defaults = {
      mode: 'auto',
      debounceMs: 5000,
      minIntervalMs: 15000,
      autoBuild: true,
      autoBuildDelayMs: 1500,
      maxConcurrentRuns: 1,
      maxAutoBuildFiles: 30000,
      discoverIntervalMs: 5000,
    }
    assert.deepEqual({ ...DEFAULT_AUTO_INDEX_SETTINGS }, defaults)
    assert.deepEqual(resolveAutoIndexSettings(undefined), defaults)
    assert.deepEqual(resolveAutoIndexSettings({}), defaults)
    assert.deepEqual(
      resolveAutoIndexSettings({ autoIndex: { mode: 'watch', debounceMs: 25, minIntervalMs: 0 } }),
      { ...defaults, mode: 'watch', debounceMs: 25, minIntervalMs: 0 },
    )
    assert.deepEqual(
      resolveAutoIndexSettings({ autoIndex: { mode: 'bogus', debounceMs: -5, minIntervalMs: Number.NaN } }),
      defaults,
    )
    assert.deepEqual(
      resolveAutoIndexSettings({ autoIndex: { mode: 'watch', debounceMs: '100', minIntervalMs: Number.POSITIVE_INFINITY } }),
      { ...defaults, mode: 'watch' },
    )
    assert.deepEqual(
      resolveAutoIndexSettings({ autoIndex: { mode: 'auto', autoBuild: false, autoBuildDelayMs: 0, maxConcurrentRuns: 3, maxAutoBuildFiles: 100, discoverIntervalMs: 0 } }),
      { ...defaults, autoBuild: false, autoBuildDelayMs: 0, maxConcurrentRuns: 3, maxAutoBuildFiles: 100, discoverIntervalMs: 0 },
    )
    assert.deepEqual(
      resolveAutoIndexSettings({ autoIndex: { mode: 'auto', autoBuild: 'no', maxConcurrentRuns: 0, discoverIntervalMs: -1 } }),
      defaults,
    )
  })

  it('ignores generated, dependency and VCS paths in watch events', () => {
    const ignored = [
      'graphify-out/graph.json',
      'graphify-out\\graph.json',
      './graphify-out/wiki/index.md',
      'src/graphify-out/cache.json',
      'node_modules/pkg/index.js',
      'packages/app/node_modules/dep/a.ts',
      '.git/HEAD',
      '.git\\index',
      '.dsh/state.json',
      '.dsh\\settings.yml',
      'dist/app.js',
      'lib/index.js',
      'src/dist/bundle.js',
      'packages/a/lib/types/index.d.ts',
      'coverage/lcov.info',
      'C:\\projects\\demo\\graphify-out\\graph.json',
    ]
    for (const name of ignored) assert.equal(isIgnoredWatchPath(name), true, `expected ignored: ${name}`)
    for (const name of ['src/app.ts', 'README.md', 'src/libx/a.ts', 'graphify-out.ts', 'libs/a.ts', 'src/index.ts']) {
      assert.equal(isIgnoredWatchPath(name), false, `expected watched: ${name}`)
    }
    assert.equal(isIgnoredWatchPath(null), false)
    assert.equal(isIgnoredWatchPath(undefined), false)
    assert.equal(isIgnoredWatchPath(''), false)
  })

  it('extracts the session cwd from agent/created payloads defensively', () => {
    assert.equal(
      extractAgentCwd({ agent: { session: { header: { cwd: '/projects/demo' } } }, source: 'startup' }),
      '/projects/demo',
    )
    assert.equal(extractAgentCwd({ session: { header: { cwd: '/projects/legacy' } } }), '/projects/legacy')
    assert.equal(extractAgentCwd({ agent: { session: { header: { cwd: '  /projects/trimmed  ' } } } }), '/projects/trimmed')
    const malformed = [
      undefined,
      null,
      'string',
      42,
      {},
      { agent: null },
      { agent: {} },
      { agent: { session: null } },
      { agent: { session: { header: null } } },
      { agent: { session: { header: {} } } },
      { agent: { session: { header: { cwd: 42 } } } },
      { agent: { session: { header: { cwd: '   ' } } } },
      { session: { header: { cwd: '' } } },
    ]
    for (const payload of malformed) assert.equal(extractAgentCwd(payload), null)
  })
})

// ---------------------------------------------------------------------------
// Scheduler: debounce, minimum interval, coalescing
// ---------------------------------------------------------------------------

describe('AutoIndexScheduler scheduling', () => {
  it('attaches one recursive watcher per root and merges rapid changes after debounceMs of quiet', async () => {
    const h = createHarness({ debounceMs: 100, minIntervalMs: 500 })
    const root = projectDir()
    const t0 = h.clock.now()

    assert.equal(h.scheduler.observeRoot(root), path.resolve(root))
    assert.equal(h.scheduler.observeRoot(root), path.resolve(root))
    assert.deepEqual(h.scheduler.activeRoots, [path.resolve(root)])
    assert.equal(h.watchSpy.watchers.length, 1)
    assert.equal(h.watchSpy.calls.length, 1)
    assert.equal(h.watchSpy.calls[0]!.root, path.resolve(root))
    assert.deepEqual(h.watchSpy.calls[0]!.options, { recursive: true })

    const watcher = h.watchSpy.watchers[0]!
    watcher.emit('src/a.ts')
    h.clock.advance(60)
    watcher.emit('src/b.ts')
    h.clock.advance(99)
    await settle()
    assert.equal(h.runs.length, 0, 'debounce restarts after each change')
    h.clock.advance(1)
    await settle()
    assert.equal(h.runs.length, 1)
    assert.equal(h.runs[0]!.at, t0 + 160)
    assert.equal(h.runs[0]!.request.mode, 'update')
    assert.equal(h.runs[0]!.request.projectRoot, path.resolve(root))
    assert.equal(h.runs[0]!.config, h.config)
    assert.equal(h.clock.pendingCount(), 0)

    // Repeated events after the run still need a full quiet debounce window and
    // the minimum interval measured from the previous run start.
    watcher.emit('src/a.ts')
    watcher.emit('src/a.ts')
    watcher.emit('src/a.ts')
    h.clock.advance(499) // t0+659: debounce elapsed at t0+260 but the 500ms window ends at t0+660
    await settle()
    assert.equal(h.runs.length, 1)
    h.clock.advance(1)
    await settle()
    assert.equal(h.runs.length, 2)
    assert.deepEqual(h.runs.map((run) => run.at), [t0 + 160, t0 + 660])
    h.scheduler.dispose()
  })

  it('enforces minIntervalMs between consecutive runs and delays coalesced changes to the window end', async () => {
    const h = createHarness({ debounceMs: 100, minIntervalMs: 500 })
    const root = projectDir()
    const t0 = h.clock.now()
    h.scheduler.observeRoot(root)
    const watcher = h.watchSpy.watchers[0]!

    watcher.emit('src/a.ts')
    h.clock.advance(100)
    await settle()
    assert.deepEqual(h.runs.map((run) => run.at), [t0 + 100])

    // A change just after the first run must wait for the cooldown window.
    h.clock.advance(10)
    watcher.emit('src/b.ts')
    h.clock.advance(140)
    watcher.emit('src/c.ts')
    h.clock.advance(50)
    watcher.emit('src/d.ts')
    h.clock.advance(299)
    await settle()
    assert.equal(h.runs.length, 1, 'no run before lastRunStartedAt + minIntervalMs')
    h.clock.advance(1)
    await settle()
    assert.deepEqual(h.runs.map((run) => run.at), [t0 + 100, t0 + 600])
    assert.equal(h.clock.pendingCount(), 0)
    h.scheduler.dispose()
  })

  it('lets a long quiet period push the next run past the cooldown end', async () => {
    const h = createHarness({ debounceMs: 100, minIntervalMs: 200 })
    const root = projectDir()
    const t0 = h.clock.now()
    h.scheduler.observeRoot(root)
    const watcher = h.watchSpy.watchers[0]!

    watcher.emit('src/a.ts')
    h.clock.advance(100)
    await settle()
    assert.deepEqual(h.runs.map((run) => run.at), [t0 + 100])

    h.clock.advance(50)
    watcher.emit('src/b.ts') // debounce t0+250, cooldown t0+300 -> t0+300
    h.clock.advance(200) // now t0+350
    await settle()
    assert.deepEqual(h.runs.map((run) => run.at), [t0 + 100, t0 + 300])

    h.clock.advance(100) // t0+450
    watcher.emit('src/c.ts') // debounce t0+550, cooldown t0+500 -> t0+550
    h.clock.advance(99) // t0+549
    await settle()
    assert.equal(h.runs.length, 2)
    h.clock.advance(1) // t0+550
    await settle()
    assert.deepEqual(h.runs.map((run) => run.at), [t0 + 100, t0 + 300, t0 + 550])
    h.scheduler.dispose()
  })

  it('tracks debounce and cooldown independently per project root', async () => {
    const h = createHarness({ debounceMs: 100, minIntervalMs: 500 })
    const rootA = projectDir()
    const rootB = projectDir()
    const t0 = h.clock.now()
    h.scheduler.observeRoot(rootA)
    h.scheduler.observeRoot(rootB)
    const watcherA = h.watchSpy.watchers[0]!
    const watcherB = h.watchSpy.watchers[1]!

    watcherA.emit('src/a.ts')
    h.clock.advance(100)
    await settle()
    watcherB.emit('src/b.ts')
    watcherA.emit('src/a2.ts') // A is cooling down until t0+600
    h.clock.advance(100)
    await settle()
    assert.deepEqual(
      h.runs.map((run) => [run.request.projectRoot, run.at]),
      [
        [path.resolve(rootA), t0 + 100],
        [path.resolve(rootB), t0 + 200],
      ],
    )
    h.clock.advance(399)
    await settle()
    assert.equal(h.runs.length, 2)
    h.clock.advance(1)
    await settle()
    assert.deepEqual(
      h.runs.map((run) => [run.request.projectRoot, run.at]),
      [
        [path.resolve(rootA), t0 + 100],
        [path.resolve(rootB), t0 + 200],
        [path.resolve(rootA), t0 + 600],
      ],
    )
    h.scheduler.dispose()
  })

  it('skips updates when graph.json disappears before the debounce fires and resumes when it returns', async () => {
    const h = createHarness({ debounceMs: 30, minIntervalMs: 50 })
    const root = projectDir()
    h.scheduler.observeRoot(root)
    const watcher = h.watchSpy.watchers[0]!

    watcher.emit('src/a.ts')
    fs.rmSync(path.join(root, 'graphify-out', 'graph.json'))
    h.clock.advance(30)
    await settle()
    assert.equal(h.runs.length, 0, 'an update must not start without graphify-out/graph.json')
    assert.deepEqual(h.scheduler.activeRoots, [path.resolve(root)], 'watcher stays attached while the project exists')

    addGraph(root)
    watcher.emit('src/a.ts')
    h.clock.advance(30)
    await settle()
    assert.equal(h.runs.length, 1)
    h.scheduler.dispose()
  })
})

// ---------------------------------------------------------------------------
// Scheduler: filtering, errors, concurrency, disposal
// ---------------------------------------------------------------------------

describe('AutoIndexScheduler filtering and failure isolation', () => {
  it('ignores generated/dependency paths and treats nameless events as changes only while idle', async () => {
    const h = createHarness({ debounceMs: 50, minIntervalMs: 200 })
    const root = projectDir()
    h.scheduler.observeRoot(root)
    const watcher = h.watchSpy.watchers[0]!

    const ignored = [
      'graphify-out/graph.json',
      'graphify-out\\graph.json',
      './graphify-out/wiki/index.md',
      'node_modules/pkg/index.js',
      '.git/HEAD',
      '.dsh/state.json',
      'dist/app.js',
      'lib/index.js',
      'src/graphify-out/x.json',
    ]
    for (const name of ignored) watcher.emit(name)
    h.clock.advance(10_000)
    await settle()
    assert.equal(h.runs.length, 0)
    assert.equal(h.clock.pendingCount(), 0)

    // Nameless events cannot be attributed to a path: while a run is in flight they
    // are ignored so graphify's own graphify-out writes cannot retrigger an update.
    const gate = deferred<CliOpResult>()
    let calls = 0
    const h2 = createHarness({
      debounceMs: 50,
      minIntervalMs: 200,
      run: () => {
        calls += 1
        return calls === 1 ? gate.promise : Promise.resolve({ ok: true, text: 'updated', exitCode: 0 })
      },
    })
    const root2 = projectDir()
    const t0 = h2.clock.now()
    h2.scheduler.observeRoot(root2)
    const watcher2 = h2.watchSpy.watchers[0]!
    watcher2.emit('src/a.ts')
    h2.clock.advance(50)
    watcher2.emit(null) // in flight: ignored
    gate.resolve({ ok: true, text: 'updated', exitCode: 0 })
    await settle()
    assert.deepEqual(h2.runs.map((run) => run.at), [t0 + 50])
    assert.equal(h2.clock.pendingCount(), 0)

    watcher2.emit(null) // idle: treated as an unknown-path change
    h2.clock.advance(200) // cooldown until t0+250
    await settle()
    assert.deepEqual(h2.runs.map((run) => run.at), [t0 + 50, t0 + 250])

    watcher2.emit(Buffer.from('src\\nested\\file.ts'))
    h2.clock.advance(200) // cooldown until t0+450
    await settle()
    assert.deepEqual(h2.runs.map((run) => run.at), [t0 + 50, t0 + 250, t0 + 450])
    h.scheduler.dispose()
    h2.scheduler.dispose()
  })

  it('never overlaps runs for one root and schedules edits made during a run for the next window', async () => {
    const gate = deferred<CliOpResult>()
    let first = true
    const h = createHarness({
      debounceMs: 50,
      minIntervalMs: 200,
      run: () => {
        if (first) {
          first = false
          return gate.promise
        }
        return Promise.resolve({ ok: true, text: 'updated', exitCode: 0 })
      },
    })
    const root = projectDir()
    const t0 = h.clock.now()
    h.scheduler.observeRoot(root)
    const watcher = h.watchSpy.watchers[0]!

    watcher.emit('src/a.ts')
    h.clock.advance(50)
    assert.equal(h.runs.length, 1, 'first run starts at t0+50 and is still in flight')

    // Edits while the run is in flight must not start an overlapping run.
    h.clock.advance(10) // t0+60
    watcher.emit('src/b.ts')
    watcher.emit('src/c.ts')
    h.clock.advance(100) // t0+160
    await settle()
    assert.equal(h.runs.length, 1)
    assert.equal(h.clock.pendingCount(), 0, 'no timer is armed while the root is running')

    gate.resolve({ ok: true, text: 'updated', exitCode: 0 })
    await settle()
    assert.equal(h.runs.length, 1)
    assert.deepEqual(h.clock.pendingAt(), [t0 + 250], 'follow-up waits for debounce and the min interval window')

    h.clock.advance(89) // t0+249
    await settle()
    assert.equal(h.runs.length, 1)
    h.clock.advance(1) // t0+250
    await settle()
    assert.deepEqual(h.runs.map((run) => run.at), [t0 + 50, t0 + 250])
    assert.equal(h.clock.pendingCount(), 0)
    h.scheduler.dispose()
  })

  it('ignores generated writes emitted during a run so graphify output cannot retrigger itself', async () => {
    const gate = deferred<CliOpResult>()
    const h = createHarness({ debounceMs: 50, minIntervalMs: 200, run: () => gate.promise })
    const root = projectDir()
    const t0 = h.clock.now()
    h.scheduler.observeRoot(root)
    const watcher = h.watchSpy.watchers[0]!

    watcher.emit('src/a.ts')
    h.clock.advance(50)
    assert.equal(h.runs.length, 1)
    watcher.emit('graphify-out/graph.json')
    watcher.emit('graphify-out/wiki/index.md')
    gate.resolve({ ok: true, text: 'updated', exitCode: 0 })
    await settle()
    assert.equal(h.runs.length, 1)
    assert.equal(h.clock.pendingCount(), 0)
    h.clock.advance(10_000)
    await settle()
    assert.deepEqual(h.runs.map((run) => run.at), [t0 + 50])
    h.scheduler.dispose()
  })

  it('logs failed or rejected updates without throwing and keeps the watcher alive', async () => {
    const outcomes: Array<() => unknown> = [
      async () => {
        throw new Error('graphify exploded')
      },
      async () => ({ ok: false, text: 'CLI failed: invalid graph', exitCode: 2 }),
      () => {
        throw new Error('sync throw')
      },
      async () => ({ ok: true, text: 'updated cleanly', exitCode: 0 }),
    ]
    let index = 0
    const h = createHarness({
      debounceMs: 30,
      minIntervalMs: 100,
      run: () => outcomes[Math.min(index++, outcomes.length - 1)]!(),
    })
    const root = projectDir()
    const t0 = h.clock.now()
    h.scheduler.observeRoot(root)
    const watcher = h.watchSpy.watchers[0]!

    watcher.emit('src/a.ts')
    h.clock.advance(30)
    await settle()
    assert.equal(h.runs.length, 1)
    assert.match(h.logSpy.warnings().at(-1)!.text, /graphify exploded/)

    watcher.emit('src/a.ts') // t0+30 -> due max(60, 130) = 130
    h.clock.advance(100)
    await settle()
    assert.equal(h.runs.length, 2)
    assert.equal(h.runs[1]!.at, t0 + 130)
    const nonOkWarning = h.logSpy.warnings().at(-1)!.text
    assert.match(nonOkWarning, /invalid graph/)
    assert.match(nonOkWarning, /exit 2/)

    watcher.emit('src/a.ts') // t0+130 -> due t0+230
    h.clock.advance(100)
    await settle()
    assert.equal(h.runs.length, 3)
    assert.match(h.logSpy.warnings().at(-1)!.text, /sync throw/)

    watcher.emit('src/a.ts') // t0+230 -> due t0+330
    h.clock.advance(100)
    await settle()
    assert.equal(h.runs.length, 4)
    assert.match(h.logSpy.infos().at(-1)!.text, /updated cleanly/)
    assert.equal(h.logSpy.warnings().length, 3)
    assert.deepEqual(h.scheduler.activeRoots, [path.resolve(root)])
    h.scheduler.dispose()
  })

  it('isolates watch failures, handles watcher errors, and can retry watching', async () => {
    const root = projectDir()
    const logs = createLogSpy()
    const clock = createClock()
    const failing = new AutoIndexScheduler({
      config: makeConfig({ mode: 'watch' }),
      logger: logs.logger,
      now: clock.now,
      watch: () => {
        throw new Error('EMFILE: too many open files')
      },
      run: async () => ({ ok: true, text: 'updated', exitCode: 0 }),
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      debounceMs: 10,
      minIntervalMs: 10,
    })
    assert.equal(failing.observeRoot(root), null)
    assert.deepEqual(failing.activeRoots, [])
    assert.match(logs.warnings().at(-1)!.text, /EMFILE/)
    failing.dispose()

    const h = createHarness({ debounceMs: 30, minIntervalMs: 100 })
    h.scheduler.observeRoot(root)
    const first = h.watchSpy.watchers[0]!
    first.emitError(new Error('watch lost'))
    assert.equal(first.closed, true)
    assert.match(h.logSpy.warnings().at(-1)!.text, /watch lost/)
    first.emit('src/late.ts')
    h.clock.advance(1000)
    await settle()
    assert.equal(h.runs.length, 0, 'a closed watcher cannot schedule updates')

    // A later observation retries the watcher and resumes indexing.
    assert.equal(h.scheduler.observeRoot(root), path.resolve(root))
    assert.equal(h.watchSpy.watchers.length, 2)
    const second = h.watchSpy.watchers[1]!
    second.emit('src/a.ts')
    h.clock.advance(30)
    await settle()
    assert.equal(h.runs.length, 1)
    h.scheduler.dispose()
  })

  it('clears timers and watchers on dispose and ignores late events, late runs and re-observation', async () => {
    // Pending debounce timer is cleared.
    const pendingHarness = createHarness({ debounceMs: 50, minIntervalMs: 100 })
    const rootA = projectDir()
    pendingHarness.scheduler.observeRoot(rootA)
    const watcherA = pendingHarness.watchSpy.watchers[0]!
    watcherA.emit('src/a.ts')
    assert.equal(pendingHarness.clock.pendingCount(), 1)
    pendingHarness.scheduler.dispose()
    assert.equal(pendingHarness.scheduler.disposed, true)
    assert.deepEqual(pendingHarness.scheduler.activeRoots, [])
    assert.equal(watcherA.closed, true)
    assert.equal(pendingHarness.clock.pendingCount(), 0)
    pendingHarness.clock.advance(10_000)
    watcherA.emit('src/late.ts')
    pendingHarness.clock.advance(10_000)
    await settle()
    assert.equal(pendingHarness.runs.length, 0)
    assert.equal(pendingHarness.scheduler.observeRoot(rootA), null)
    assert.equal(pendingHarness.watchSpy.watchers.length, 1)
    pendingHarness.scheduler.dispose() // idempotent

    // In-flight run is left to settle; its completion neither logs nor reschedules.
    const gate = deferred<CliOpResult>()
    const inFlight = createHarness({ debounceMs: 20, minIntervalMs: 100, run: () => gate.promise })
    const rootB = projectDir()
    inFlight.scheduler.observeRoot(rootB)
    const watcherB = inFlight.watchSpy.watchers[0]!
    watcherB.emit('src/b.ts')
    inFlight.clock.advance(20)
    assert.equal(inFlight.runs.length, 1)
    inFlight.scheduler.dispose()
    watcherB.emit('src/late2.ts')
    const logsBeforeSettle = inFlight.logSpy.entries.length
    gate.resolve({ ok: false, text: 'late failure', exitCode: 1 })
    await settle()
    assert.equal(inFlight.runs.length, 1)
    assert.equal(inFlight.clock.pendingCount(), 0)
    assert.equal(inFlight.logSpy.entries.length, logsBeforeSettle, 'late completion after dispose is ignored')
    inFlight.clock.advance(10_000)
    await settle()
    assert.equal(inFlight.runs.length, 1)
  })

  it('maps a session cwd in a project subdirectory to the graph project root and survives resolver failures', () => {
    const root = projectDir()
    const nested = path.join(root, 'packages', 'app', 'src')
    fs.mkdirSync(nested, { recursive: true })
    const h = createHarness({ debounceMs: 10, minIntervalMs: 10 })
    assert.equal(h.scheduler.observeRoot(nested), path.resolve(root))
    assert.deepEqual(h.watchSpy.watchers.map((watcher) => watcher.root), [path.resolve(root)])
    assert.equal(h.scheduler.observeRoot(root), path.resolve(root))
    assert.equal(h.watchSpy.watchers.length, 1)
    h.scheduler.dispose()

    const root2 = projectDir()
    const throwingResolver = {
      resolve() {
        throw new Error('resolver offline')
      },
    } as unknown as ProjectResolver
    const h2 = createHarness({ debounceMs: 10, minIntervalMs: 10, resolver: throwingResolver })
    assert.equal(h2.scheduler.observeRoot(root2), path.resolve(root2))
    assert.deepEqual(h2.watchSpy.watchers.map((watcher) => watcher.root), [path.resolve(root2)])
    h2.scheduler.dispose()
  })

  it('discovers workspace roots from registry and agents sources, deduping across them', () => {
    const rootA = projectDir()
    const rootB = projectDir()
    const noGraph = tempDir()
    const h = createHarness({ debounceMs: 10, minIntervalMs: 10 })
    const registry = {
      list: () => [
        { id: 'w1', defaultEnvironmentId: 'env1', getSessionHeaders: () => [{ cwd: rootA }] },
        { id: 'w2', defaultEnvironmentId: 'env2', getSessionHeaders: () => [] },
        { id: 'w3', defaultEnvironmentId: 'env3' },
        { id: 'w4', defaultEnvironmentId: 'missing' },
        null,
        { id: 'w5', mainDirectory: rootA },
      ],
      environments: {
        mainDirectory(id: string) {
          if (id === 'env1') return rootA
          if (id === 'env2') return rootB
          if (id === 'env3') return noGraph
          throw new Error('unknown environment')
        },
      },
    }
    assert.deepEqual(h.scheduler.observeWorkspaceRegistry(registry), [path.resolve(rootA), path.resolve(rootB)])
    assert.deepEqual(
      h.watchSpy.watchers.map((watcher) => watcher.root),
      [path.resolve(rootA), path.resolve(rootB)],
    )
    // Re-scanning the same registry never duplicates watchers.
    assert.deepEqual(h.scheduler.observeWorkspaceRegistry(registry), [path.resolve(rootA), path.resolve(rootB)])
    assert.equal(h.watchSpy.watchers.length, 2)

    // Agents and agent/created payloads share the same dedupe map.
    assert.equal(h.scheduler.observeAgentPayload({ agent: { session: { header: { cwd: rootB } } } }), path.resolve(rootB))
    assert.deepEqual(
      h.scheduler.observeAgents({
        list: () => [{ session: { header: { cwd: rootA } } }, {}, { session: { header: { cwd: noGraph } } }],
      }),
      [path.resolve(rootA)],
    )
    assert.equal(h.scheduler.observeRoot(noGraph), null)
    assert.equal(h.watchSpy.watchers.length, 2)

    assert.deepEqual(h.scheduler.observeWorkspaceRegistry(undefined), [])
    assert.deepEqual(
      h.scheduler.observeWorkspaceRegistry({
        list: () => {
          throw new Error('registry down')
        },
      }),
      [],
    )
    assert.equal(
      h.logSpy.warnings().some((entry) => entry.text.includes('registry down')),
      true,
    )
    h.scheduler.dispose()
  })

  it('supports workspace objects exposing a plain mainDirectory without an environments store', () => {
    const rootA = projectDir()
    const rootB = projectDir()
    const h = createHarness({ debounceMs: 10, minIntervalMs: 10 })
    assert.deepEqual(
      h.scheduler.observeWorkspaceRegistry({
        list: () => [{ mainDirectory: rootA }, { getSessionHeaders: () => [{ cwd: rootB }] }],
      }),
      [path.resolve(rootA), path.resolve(rootB)],
    )
    assert.equal(h.watchSpy.watchers.length, 2)
    h.scheduler.dispose()
  })
})

// ---------------------------------------------------------------------------
// registerAutoIndex (DSH wiring)
// ---------------------------------------------------------------------------

describe('AutoIndexScheduler automatic mode', () => {
  it('watches graph-less roots, bootstraps a new workspace, and refreshes after edits', async () => {
    const clock = createClock()
    const watchSpy = createWatchSpy()
    const rootNew = sourceProjectDir()
    const rootBaseline = sourceProjectDir()
    const runs: RunRecord[] = []
    const run = (c: Config, request: BuildRequest): Promise<CliOpResult> => {
      runs.push({ config: c, request, at: clock.now() })
      if (request.mode === 'code') addGraph(request.projectRoot)
      return Promise.resolve({ ok: true, text: `${request.mode} ok`, exitCode: 0 })
    }
    const h = createHarness({
      autoIndex: { mode: 'auto', debounceMs: 30, minIntervalMs: 100, autoBuildDelayMs: 15, maxConcurrentRuns: 1 },
      run,
    })
    try {
      // Existing graph-less workspace at the baseline: watched but not built eagerly.
      assert.equal(h.scheduler.observeRoot(rootBaseline, { autoBuild: false }), path.resolve(rootBaseline))
      h.clock.advance(1000)
      await settle()
      assert.equal(runs.length, 0)
      assert.equal(h.watchSpy.watchers.length, 1)

      // New workspace: bootstrap after autoBuildDelayMs using mode 'code' and no timeout.
      assert.equal(h.scheduler.observeRoot(rootNew, { autoBuild: true }), path.resolve(rootNew))
      h.clock.advance(14)
      await settle()
      assert.equal(runs.length, 0)
      h.clock.advance(1)
      await settle()
      assert.equal(runs.length, 1)
      assert.equal(runs[0]!.request.mode, 'code')
      assert.equal(runs[0]!.request.projectRoot, path.resolve(rootNew))
      assert.equal(runs[0]!.request.timeoutMs, 0)
      assert.equal(fs.existsSync(path.join(rootNew, 'graphify-out', 'graph.json')), true)

      // Next edit is an incremental update, rate-limited by minIntervalMs.
      const watcherNew = h.watchSpy.watchers.find((watcher) => watcher.root === path.resolve(rootNew))!
      watcherNew.emit('src/new-file.ts')
      h.clock.advance(99)
      await settle()
      assert.equal(runs.length, 1, 'cooldown must hold the second run back')
      h.clock.advance(1)
      await settle()
      assert.equal(runs.length, 2)
      assert.equal(runs[1]!.request.mode, 'update')
      assert.equal(runs[1]!.request.projectRoot, path.resolve(rootNew))

      // A file change in a graph-less baseline workspace bootstraps it with mode 'code'.
      const watcherBaseline = h.watchSpy.watchers.find((watcher) => watcher.root === path.resolve(rootBaseline))!
      watcherBaseline.emit('src/first.ts')
      h.clock.advance(30)
      await settle()
      assert.equal(runs.length, 3)
      assert.equal(runs[2]!.request.mode, 'code')
      assert.equal(runs[2]!.request.projectRoot, path.resolve(rootBaseline))

      // Agent/session events also request a bootstrap for a graph-less root.
      assert.equal(
        h.scheduler.observeAgentPayload({ agent: { session: { header: { cwd: rootNew } } } }),
        path.resolve(rootNew),
      )
      h.clock.advance(1000)
      await settle()
      assert.equal(runs.length, 3, 'an existing graph must not be rebuilt on agent creation')
    } finally {
      h.scheduler.dispose()
    }
  })

  it('refreshes stale graphs on attach only when incremental refresh is eligible', async () => {
    const clock = createClock()
    const stale = projectDir()
    const blocked = projectDir()
    const fresh = projectDir()
    const runs: RunRecord[] = []
    const h = createHarness({
      autoIndex: { mode: 'auto', debounceMs: 30, minIntervalMs: 100 },
      checkFreshness: (root) => {
        if (path.resolve(root) === path.resolve(blocked)) {
          return { state: 'stale', autoUpdateEligible: false, autoUpdateBlockReason: 'non-code files changed' }
        }
        if (path.resolve(root) === path.resolve(stale)) return { state: 'stale', autoUpdateEligible: true }
        return { state: 'fresh' }
      },
      run: (c, request) => {
        runs.push({ config: c, request, at: clock.now() })
        return Promise.resolve({ ok: true, text: 'updated', exitCode: 0 })
      },
    })
    try {
      h.scheduler.observeRoot(stale)
      h.scheduler.observeRoot(blocked)
      h.scheduler.observeRoot(fresh)
      h.clock.advance(30)
      await settle()
      assert.equal(runs.length, 1)
      assert.equal(runs[0]!.request.projectRoot, path.resolve(stale))
      assert.equal(runs[0]!.request.mode, 'update')
      assert.ok(
        h.logSpy.infos().some((entry) => entry.text.includes('cannot be auto-updated') && entry.text.includes('non-code files changed')),
      )
    } finally {
      h.scheduler.dispose()
    }
  })

  it('runs at most maxConcurrentRuns across workspaces and drains the queue in order', async () => {
    const clock = createClock()
    const rootA = sourceProjectDir()
    const rootB = sourceProjectDir()
    const rootC = sourceProjectDir()
    const gates = new Map<string, ReturnType<typeof deferred<CliOpResult>>>()
    for (const root of [rootA, rootB, rootC]) gates.set(path.resolve(root), deferred<CliOpResult>())
    const runs: RunRecord[] = []
    const h = createHarness({
      autoIndex: { mode: 'auto', debounceMs: 10, minIntervalMs: 10, autoBuildDelayMs: 10, maxConcurrentRuns: 1 },
      run: (c, request) => {
        runs.push({ config: c, request, at: clock.now() })
        return gates.get(path.resolve(request.projectRoot))!.promise
      },
    })
    try {
      h.scheduler.observeRoot(rootA, { autoBuild: true })
      h.scheduler.observeRoot(rootB, { autoBuild: true })
      h.scheduler.observeRoot(rootC, { autoBuild: true })
      h.clock.advance(10)
      await settle()
      assert.deepEqual(runs.map((entry) => entry.request.projectRoot), [path.resolve(rootA)])
      gates.get(path.resolve(rootA))!.resolve({ ok: true, text: 'built', exitCode: 0 })
      await settle()
      assert.deepEqual(runs.map((entry) => entry.request.projectRoot), [path.resolve(rootA), path.resolve(rootB)])
      gates.get(path.resolve(rootB))!.resolve({ ok: true, text: 'built', exitCode: 0 })
      await settle()
      assert.deepEqual(runs.map((entry) => entry.request.projectRoot), [
        path.resolve(rootA),
        path.resolve(rootB),
        path.resolve(rootC),
      ])
      gates.get(path.resolve(rootC))!.resolve({ ok: true, text: 'built', exitCode: 0 })
      await settle()
    } finally {
      h.scheduler.dispose()
      for (const gate of gates.values()) gate.resolve({ ok: true, text: 'late', exitCode: 0 })
      await settle()
    }
  })

  it('skips automatic builds when the Graphify CLI is unavailable', async () => {
    const clock = createClock()
    const root = sourceProjectDir()
    const runs: RunRecord[] = []
    const h = createHarness({
      autoIndex: { mode: 'auto', debounceMs: 10, minIntervalMs: 10, autoBuildDelayMs: 5 },
      isCliAvailable: () => false,
      run: (c, request) => {
        runs.push({ config: c, request, at: clock.now() })
        return Promise.resolve({ ok: true, text: 'should not run', exitCode: 0 })
      },
    })
    try {
      h.scheduler.observeRoot(root, { autoBuild: true })
      h.clock.advance(1000)
      await settle()
      assert.equal(runs.length, 0)
      assert.ok(h.logSpy.warnings().some((entry) => entry.text.includes('Graphify CLI is not available')))
    } finally {
      h.scheduler.dispose()
    }
  })

  it('defers bootstrapping an empty workspace until the first file event', async () => {
    const clock = createClock()
    const watchSpy = createWatchSpy()
    const root = tempDir()
    const runs: RunRecord[] = []
    const h = createHarness({
      autoIndex: { mode: 'auto', debounceMs: 10, minIntervalMs: 10, autoBuildDelayMs: 5 },
      watch: watchSpy.watch,
      run: (c, request) => {
        runs.push({ config: c, request, at: clock.now() })
        addGraph(request.projectRoot)
        return Promise.resolve({ ok: true, text: 'built', exitCode: 0 })
      },
    })
    try {
      h.scheduler.observeRoot(root, { autoBuild: true })
      h.clock.advance(100)
      await settle()
      assert.equal(runs.length, 0, 'empty workspace must not spawn a build')

      fs.mkdirSync(path.join(root, 'src'), { recursive: true })
      fs.writeFileSync(path.join(root, 'src', 'index.ts'), 'export const value = 1\n')
      watchSpy.watchers[0]!.emit('src/index.ts')
      h.clock.advance(10)
      await settle()
      assert.equal(runs.length, 1)
      assert.equal(runs[0]!.request.mode, 'code')
    } finally {
      h.scheduler.dispose()
    }
  })

  it('ignores directory-only events and still reacts to file events inside a directory', async () => {
    const clock = createClock()
    const watchSpy = createWatchSpy()
    const root = projectDir()
    fs.mkdirSync(path.join(root, 'src'), { recursive: true })
    const runs: RunRecord[] = []
    const h = createHarness({
      autoIndex: { mode: 'auto', debounceMs: 10, minIntervalMs: 10 },
      watch: watchSpy.watch,
      run: (c, request) => {
        runs.push({ config: c, request, at: clock.now() })
        return Promise.resolve({ ok: true, text: 'updated', exitCode: 0 })
      },
    })
    try {
      h.scheduler.observeRoot(root)
      const watcher = watchSpy.watchers[0]!
      watcher.emit('src')
      h.clock.advance(100)
      await settle()
      assert.equal(runs.length, 0, 'a directory-only event is not a source change')

      fs.writeFileSync(path.join(root, 'src', 'new-file.ts'), 'export const value = 1\n')
      watcher.emit(path.join('src', 'new-file.ts'))
      h.clock.advance(10)
      await settle()
      assert.equal(runs.length, 1)
      assert.equal(runs[0]!.request.mode, 'update')
    } finally {
      h.scheduler.dispose()
    }
  })

  it('skips eager bootstrap when a graph-less workspace exceeds maxAutoBuildFiles', async () => {
    const clock = createClock()
    const root = sourceProjectDir()
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"large"}\n')
    const runs: RunRecord[] = []
    const h = createHarness({
      autoIndex: { mode: 'auto', debounceMs: 10, minIntervalMs: 10, autoBuildDelayMs: 5, maxAutoBuildFiles: 1 },
      run: (c, request) => {
        runs.push({ config: c, request, at: clock.now() })
        return Promise.resolve({ ok: true, text: 'should not run', exitCode: 0 })
      },
    })
    try {
      h.scheduler.observeRoot(root, { autoBuild: true })
      h.clock.advance(1000)
      await settle()
      assert.equal(runs.length, 0)
      assert.ok(h.logSpy.warnings().some((entry) => entry.text.includes('more than 1 files')))
      // The workspace stays blocked for the lifetime of this scheduler; a manual
      // build or a plugin restart can still build it.
      h.scheduler.observeAgentPayload({ agent: { session: { header: { cwd: root } } } })
      h.clock.advance(1000)
      await settle()
      assert.equal(runs.length, 0)
    } finally {
      h.scheduler.dispose()
    }
  })

  it('does not eagerly build graph-less workspaces found through existing live agents, but a new agent event does', async () => {
    const clock = createClock()
    const root = sourceProjectDir()
    const runs: RunRecord[] = []
    const h = createHarness({
      autoIndex: { mode: 'auto', debounceMs: 10, minIntervalMs: 10, autoBuildDelayMs: 5 },
      run: (c, request) => {
        runs.push({ config: c, request, at: clock.now() })
        addGraph(request.projectRoot)
        return Promise.resolve({ ok: true, text: 'built', exitCode: 0 })
      },
    })
    try {
      const attached = h.scheduler.observeAgents([{ session: { header: { cwd: root } } }])
      assert.deepEqual(attached, [path.resolve(root)])
      h.clock.advance(1000)
      await settle()
      assert.equal(runs.length, 0, 'existing live agents must not force a bootstrap build')

      h.scheduler.observeAgentPayload({ agent: { session: { header: { cwd: root } } } })
      h.clock.advance(5)
      await settle()
      assert.equal(runs.length, 1)
      assert.equal(runs[0]!.request.mode, 'code')
    } finally {
      h.scheduler.dispose()
    }
  })

  it('starts shared-manager jobs as automatic so they reuse the scope plan without AI', async () => {
    const clock = createClock()
    const root = sourceProjectDir()
    const started: Array<{ root: string; mode: string; auto: boolean | undefined }> = []
    const jobs = {
      start: (jobRoot: string, mode: string, options?: { auto?: boolean }) => {
        started.push({ root: jobRoot, mode, auto: options?.auto })
        addGraph(jobRoot)
        return { job: { id: 'job-auto-1' }, attached: false }
      },
      waitForJob: async (jobRoot: string, jobId: string) => ({
        id: jobId,
        root: jobRoot,
        mode: 'code',
        status: 'succeeded',
        startedAt: new Date(clock.now()).toISOString(),
        endedAt: new Date(clock.now()).toISOString(),
        exitCode: 0,
        log: '',
        logFile: path.join(jobRoot, 'graphify-out', '.dsh-graphify-build.log'),
      }),
    }
    const h = createHarness({
      autoIndex: { mode: 'auto', debounceMs: 10, minIntervalMs: 10, autoBuildDelayMs: 5, maxConcurrentRuns: 1 },
      run: null,
      jobs,
      // The production default probes the real Graphify CLI; CI has no CLI
      // installed, so this scheduler-level test injects availability directly.
      isCliAvailable: () => true,
    })
    try {
      // No direct runner is injected: the scheduler must use the shared job manager.
      h.scheduler.observeRoot(root, { autoBuild: true })
      h.clock.advance(1000)
      await settle()
      assert.deepEqual(started, [{ root: path.resolve(root), mode: 'code', auto: true }])
      assert.equal(h.runs.length, 0)
    } finally {
      h.scheduler.dispose()
    }
  })
})

describe('registerAutoIndex', () => {
  it('is a safe no-op when autoIndex is off, absent, fs.watch is unavailable, or ctx lacks hooks', () => {
    const base = tempDir()
    const root = projectDir()
    const clock = createClock()
    const watchSpy = createWatchSpy()
    const logSpy = createLogSpy()
    const runs: RunRecord[] = []
    const run = (config: Config, request: BuildRequest): Promise<CliOpResult> => {
      runs.push({ config, request, at: clock.now() })
      return Promise.resolve({ ok: true, text: 'updated', exitCode: 0 })
    }
    const runtime = {
      now: clock.now,
      watch: watchSpy.watch,
      run,
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
    }
    const watchConfig = makeConfig({ mode: 'watch', debounceMs: 10, minIntervalMs: 10 }, base)

    // mode: off -> no subscription and no discovery
    const offConfig = makeConfig({ mode: 'off', debounceMs: 10, minIntervalMs: 10 }, base)
    const offCtx = createFakeContext({
      workspaceRegistry: { list: () => [{ mainDirectory: root }] },
    })
    const offRelease = registerAutoIndex(offCtx as unknown as Context, {
      config: offConfig,
      resolver: new ProjectResolver(offConfig),
      logger: logSpy.logger,
      runtime,
    })
    offCtx.emit('agent/created', { agent: { session: { header: { cwd: root } } } })
    clock.advance(1000)
    assert.equal(offCtx.onCalls.length, 0)
    assert.equal(watchSpy.calls.length, 0)
    assert.equal(runs.length, 0)
    offRelease()

    // Missing autoIndex field now defaults to mode 'auto' (graph-gated; no services here).
    const legacyConfig = makeConfig(undefined, base)
    const legacyCtx = createFakeContext()
    const legacyRelease = registerAutoIndex(legacyCtx as unknown as Context, {
      config: legacyConfig,
      resolver: new ProjectResolver(legacyConfig),
      runtime: { ...runtime, stateFile: path.join(base, 'legacy-state.json') },
    })
    assert.deepEqual(legacyCtx.onCalls, ['agent/created', 'domain/changed'])
    legacyRelease()
    assert.equal(legacyCtx.listenerCount('agent/created'), 0)
    assert.equal(legacyCtx.listenerCount('domain/changed'), 0)

    // No fs.watch capability -> no subscription, no discovery, no throw.
    const noWatchCtx = createFakeContext({
      workspaceRegistry: { list: () => [{ mainDirectory: root }] },
    })
    const noWatchRelease = registerAutoIndex(noWatchCtx as unknown as Context, {
      config: watchConfig,
      resolver: new ProjectResolver(watchConfig),
      logger: logSpy.logger,
      runtime: { ...runtime, watch: null },
    })
    assert.equal(noWatchCtx.onCalls.length, 0)
    assert.equal(watchSpy.calls.length, 0)
    noWatchRelease()

    // ctx missing on/get, null ctx, and throwing hooks must never throw.
    const emptyRelease = registerAutoIndex({} as unknown as Context, {
      config: watchConfig,
      resolver: new ProjectResolver(watchConfig),
      runtime,
    })
    emptyRelease()
    const nullRelease = registerAutoIndex(null as unknown as Context, {
      config: watchConfig,
      resolver: new ProjectResolver(watchConfig),
      runtime,
    })
    nullRelease()
    const throwingCtx = {
      on() {
        throw new Error('INACTIVE_EFFECT')
      },
      get() {
        throw new Error('service unavailable')
      },
    }
    const throwingRelease = registerAutoIndex(throwingCtx as unknown as Context, {
      config: watchConfig,
      resolver: new ProjectResolver(watchConfig),
      logger: logSpy.logger,
      runtime,
    })
    throwingRelease()
    assert.equal(watchSpy.calls.length, 0)
    assert.equal(runs.length, 0)
    assert.ok(logSpy.warnings().some((entry) => entry.text.includes('INACTIVE_EFFECT')))
  })

  it('registers cleanup as a ctx.effect so fiber unload releases watchers and listeners', () => {
    const clock = createClock()
    const watchSpy = createWatchSpy()
    const root = projectDir()
    const base = tempDir()
    const config = makeConfig({ mode: 'watch', debounceMs: 20, minIntervalMs: 50 }, base)
    const effects: Array<() => unknown> = []
    const ctx = {
      ...createFakeContext({ workspaceRegistry: { list: () => [{ mainDirectory: root }] } }),
      effect(execute: () => unknown) {
        const disposer = execute()
        if (typeof disposer === 'function') effects.push(disposer as () => unknown)
        return () => {}
      },
    }
    const release = registerAutoIndex(ctx as unknown as Context, {
      config,
      resolver: new ProjectResolver(config),
      runtime: {
        now: clock.now,
        watch: watchSpy.watch,
        run: async () => ({ ok: true, text: 'updated', exitCode: 0 }),
        setTimeout: clock.setTimeout,
        clearTimeout: clock.clearTimeout,
      },
    })
    assert.equal(watchSpy.watchers.length, 1)
    assert.equal(effects.length, 1)
    assert.equal(ctx.listenerCount('agent/created'), 1)

    // Simulate Cordis unloading the plugin fiber: only the effect disposer runs.
    effects[0]!()
    assert.equal(watchSpy.watchers[0]!.closed, true)
    assert.equal(ctx.listenerCount('agent/created'), 0)
    assert.equal(clock.pendingCount(), 0)
    release() // still safe and idempotent
  })

  it('discovers registry and agent/created roots, dedupes watchers, runs debounced updates, and disposes cleanly', async () => {
    const clock = createClock()
    const watchSpy = createWatchSpy()
    const logSpy = createLogSpy()
    const rootA = projectDir()
    const rootB = projectDir()
    const rootNoGraph = tempDir()
    const base = tempDir()
    const config = makeConfig({ mode: 'watch', debounceMs: 30, minIntervalMs: 200 }, base)
    const resolver = new ProjectResolver(config)
    const runs: RunRecord[] = []
    const run = (c: Config, request: BuildRequest): Promise<CliOpResult> => {
      runs.push({ config: c, request, at: clock.now() })
      return Promise.resolve({ ok: true, text: 'updated', exitCode: 0 })
    }
    const registry = {
      list: () => [
        { id: 'w-a', defaultEnvironmentId: 'env-a' },
        { id: 'w-none', defaultEnvironmentId: 'env-none' },
      ],
      environments: {
        mainDirectory: (id: unknown) => (id === 'env-a' ? rootA : id === 'env-none' ? rootNoGraph : undefined),
      },
    }
    const ctx = createFakeContext({ workspaceRegistry: registry })
    const release = registerAutoIndex(ctx as unknown as Context, {
      config,
      resolver,
      logger: logSpy.logger,
      runtime: {
        now: clock.now,
        watch: watchSpy.watch,
        run,
        setTimeout: clock.setTimeout,
        clearTimeout: clock.clearTimeout,
      },
    })

    try {
      assert.deepEqual(ctx.onCalls, ['agent/created'])
      assert.equal(ctx.listenerCount('agent/created'), 1)
      assert.deepEqual(
        watchSpy.watchers.map((watcher) => watcher.root),
        [path.resolve(rootA)],
      )
      assert.deepEqual(watchSpy.calls.map((call) => call.options), [{ recursive: true }])

      // Graph-less roots are skipped; new projects get watchers; duplicates never do.
      ctx.emit('agent/created', { agent: { session: { header: { cwd: rootNoGraph } } }, source: 'startup' })
      assert.equal(watchSpy.watchers.length, 1)
      ctx.emit('agent/created', { agent: { session: { header: { cwd: rootB } } }, source: 'startup' })
      assert.deepEqual(
        watchSpy.watchers.map((watcher) => watcher.root),
        [path.resolve(rootA), path.resolve(rootB)],
      )
      ctx.emit('agent/created', { agent: { session: { header: { cwd: rootA } } }, source: 'resume' })
      ctx.emit('agent/created', { agent: { session: { header: { cwd: `${rootA}${path.sep}` } } } })
      ctx.emit('agent/created', null)
      ctx.emit('agent/created', { agent: {} })
      assert.equal(watchSpy.watchers.length, 2)

      const watcherA = watchSpy.watchers[0]!
      const t0 = clock.now()
      watcherA.emit('src/index.ts')
      clock.advance(30)
      await settle()
      assert.equal(runs.length, 1)
      assert.equal(runs[0]!.config, config)
      assert.equal(runs[0]!.request.mode, 'update')
      assert.equal(runs[0]!.request.projectRoot, path.resolve(rootA))
      assert.equal(runs[0]!.at, t0 + 30)

      // Generated output and dependency writes are ignored on every watcher.
      const watcherB = watchSpy.watchers[1]!
      watcherB.emit('graphify-out/graph.json')
      watcherB.emit('node_modules/pkg/index.js')
      clock.advance(1000)
      await settle()
      assert.equal(runs.length, 1)

      release()
      release() // idempotent
      assert.equal(ctx.listenerCount('agent/created'), 0)
      assert.ok(watchSpy.watchers.every((watcher) => watcher.closed))
      assert.equal(clock.pendingCount(), 0)

      // Late events and late agent announcements after dispose do nothing.
      watcherA.emit('src/late.ts')
      ctx.emit('agent/created', { agent: { session: { header: { cwd: rootB } } } })
      clock.advance(1000)
      await settle()
      assert.equal(runs.length, 1)
      assert.equal(watchSpy.watchers.length, 2)
    } finally {
      release()
    }
  })

  it('auto mode baselines existing workspaces, builds a newly registered workspace, and builds a graph-less workspace opened by a session', async () => {
    const clock = createClock()
    const watchSpy = createWatchSpy()
    const logSpy = createLogSpy()
    const base = tempDir()
    const rootOld = sourceProjectDir()
    const rootNew = sourceProjectDir()
    let workspaces = [{ id: 'w-old', defaultEnvironmentId: 'env-old' }]
    const registry = {
      list: () => workspaces,
      environments: {
        mainDirectory: (id: unknown) => (id === 'env-old' ? rootOld : id === 'env-new' ? rootNew : undefined),
      },
    }
    const ctx = createFakeContext({ workspaceRegistry: registry })
    const runs: RunRecord[] = []
    const config = makeConfig(
      { mode: 'auto', debounceMs: 20, minIntervalMs: 50, autoBuildDelayMs: 10, maxConcurrentRuns: 1, discoverIntervalMs: 5000 },
      base,
    )
    const stateFile = path.join(base, 'auto-index-state.json')
    const release = registerAutoIndex(ctx as unknown as Context, {
      config,
      resolver: new ProjectResolver(config),
      logger: logSpy.logger,
      runtime: {
        now: clock.now,
        watch: watchSpy.watch,
        run: (c, request) => {
          runs.push({ config: c, request, at: clock.now() })
          if (request.mode === 'code') addGraph(request.projectRoot)
          return Promise.resolve({ ok: true, text: 'ok', exitCode: 0 })
        },
        isCliAvailable: () => true,
        checkFreshness: () => ({ state: 'fresh' }),
        setTimeout: clock.setTimeout,
        clearTimeout: clock.clearTimeout,
        stateFile,
      },
    })
    try {
      assert.deepEqual(ctx.onCalls, ['agent/created', 'domain/changed'])
      // Baseline graph-less workspace: watcher attached, no eager build.
      assert.equal(
        watchSpy.watchers.some((watcher) => watcher.root === path.resolve(rootOld)),
        true,
      )
      clock.advance(200)
      await settle()
      assert.equal(runs.length, 0)
      assert.equal(fs.existsSync(stateFile), true)

      // A workspace registered later is detected through domain/changed and auto-built.
      workspaces = [
        { id: 'w-old', defaultEnvironmentId: 'env-old' },
        { id: 'w-new', defaultEnvironmentId: 'env-new' },
      ]
      ctx.emit('domain/changed', { domain: 'workspace', table: 'workspaces', key: 'w-new', operation: 'put' })
      clock.advance(300)
      clock.advance(10)
      await settle()
      assert.equal(runs.length, 1)
      assert.equal(runs[0]!.request.projectRoot, path.resolve(rootNew))
      assert.equal(runs[0]!.request.mode, 'code')

      // A session opened in the baseline graph-less workspace also bootstraps it.
      ctx.emit('agent/created', { agent: { session: { header: { cwd: rootOld } } }, source: 'startup' })
      clock.advance(10)
      await settle()
      assert.equal(runs.length, 2)
      assert.equal(runs[1]!.request.projectRoot, path.resolve(rootOld))
      assert.equal(runs[1]!.request.mode, 'code')

      // A known workspace with an existing graph is not rebuilt on a new session.
      ctx.emit('agent/created', { agent: { session: { header: { cwd: rootNew } } }, source: 'resume' })
      clock.advance(1000)
      await settle()
      assert.equal(runs.length, 2)
    } finally {
      release()
      release()
    }
    assert.equal(watchSpy.watchers.every((watcher) => watcher.closed), true)
    assert.equal(clock.pendingCount(), 0)
  })
})
