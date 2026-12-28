import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Config } from '../src/config.ts'
import {
  BuildJobManager,
  BUILD_JOB_FILENAME,
  BUILD_LOG_FILENAME,
  MAX_JOB_LOG_CHARS,
  scopeAiFromConfig,
  type BuildJobDeps,
} from '../src/build-jobs.ts'
import { applyScopePlan, type ScopePlan } from '../src/scope.ts'

function makeRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gwb-job-'))
}

function fakePlan(root: string, excludes: string[] = ['_tools/', '_backups/']): ScopePlan {
  const baseStats = { files: 10, bytes: 1000, codeFiles: 2, codeBytes: 100, docFiles: 1, docBytes: 10, imageFiles: 0, imageBytes: 0, binaryBytes: 0, markers: [], samples: [] }
  return {
    version: 1,
    root,
    createdAt: new Date().toISOString(),
    signature: 'sig-job-test',
    excludes,
    decisions: excludes.map((pattern) => ({
      path: pattern.replace(/\/$/, ''),
      action: 'exclude' as const,
      reason: 'bulk-assets' as const,
      source: 'rule' as const,
      detail: 'bulk assets/models: 1000 B',
    })),
    excluded: excludes.map((pattern) => ({ ...baseStats, path: pattern.replace(/\/$/, ''), reason: 'bulk-assets' as const, detail: 'bulk assets/models: 1000 B' })),
    included: [{ ...baseStats, path: 'app' }],
    totals: { files: 20, bytes: 2000, codeFiles: 4, codeBytes: 200, docFiles: 2, docBytes: 20, imageFiles: 0, imageBytes: 0, binaryBytes: 0 },
    estimated: { excludedFiles: 10, excludedBytes: 1000, includedFiles: 10, includedBytes: 1000, includedCodeFiles: 2, includedDocFiles: 1, includedImageFiles: 0 },
    ai: { enabled: false, used: false, skippedReason: 'disabled' },
    warnings: [],
  }
}

function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now()
    const tick = () => {
      if (predicate()) {
        resolve()
        return
      }
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error('timed out waiting for condition'))
        return
      }
      setTimeout(tick, 10)
    }
    tick()
  })
}

function makeDeps(root: string, overrides: Partial<BuildJobDeps> = {}): BuildJobDeps {
  const config = Config({ cwd: root })
  return {
    config,
    scopeEnabled: true,
    scopeAi: { enabled: false },
    planScope: async () => fakePlan(root),
    applyScope: applyScopePlan,
    runBuild: async (_config, request) => {
      request.onOutput?.('[graphify watch] Rebuilt: 3 nodes, 2 edges\n')
      request.onOutput?.('Done - 1 communities.\n')
      return { ok: true, text: 'Done', exitCode: 0 }
    },
    ...overrides,
  }
}

describe('BuildJobManager', () => {
  it('waitForJob resolves with the terminal view for active, attached and already-settled jobs', async () => {
    const root = makeRoot()
    try {
      let release!: () => void
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const manager = new BuildJobManager(
        makeDeps(root, {
          scopeEnabled: false,
          runBuild: async () => {
            await gate
            return { ok: true, text: 'Done', exitCode: 0 }
          },
        }),
      )
      const started = manager.start(root, 'update')
      const attached = manager.start(root, 'update')
      assert.equal(attached.attached, true)
      const waiting = manager.waitForJob(root, started.job.id)
      release()
      const view = await waiting
      assert.equal(view?.status, 'succeeded')
      assert.equal(view?.exitCode, 0)
      const settled = await manager.waitForJob(root, started.job.id)
      assert.equal(settled?.status, 'succeeded')
      assert.equal(await manager.waitForJob(root, 'missing-job-id'), null)
      manager.dispose()
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('runs a build in the background, streams output to memory and log file, persists the job and applies the scope plan', async () => {
    const root = makeRoot()
    try {
      let buildStarted!: () => void
      const buildGate = new Promise<void>((resolve) => {
        buildStarted = resolve
      })
      let releaseBuild!: () => void
      const releaseGate = new Promise<void>((resolve) => {
        releaseBuild = resolve
      })
      const calls: Array<{ mode: string; root: string; timeoutMs: number | undefined; hasSignal: boolean }> = []
      const manager = new BuildJobManager(
        makeDeps(root, {
          runBuild: async (_config, request) => {
            calls.push({ mode: request.mode, root: request.projectRoot, timeoutMs: request.timeoutMs, hasSignal: request.signal instanceof AbortSignal })
            request.onOutput?.('Updating code graph...\n')
            buildStarted()
            await releaseGate
            request.onOutput?.('Done - 2 communities.\n')
            return { ok: true, text: 'Done', exitCode: 0 }
          },
        }),
      )
      try {
        const started = manager.start(root, 'code')
        assert.equal(started.attached, false)
        assert.equal(started.job.status, 'analyzing')
        assert.equal(started.job.mode, 'code')
        assert.equal(started.job.root, root)
        assert.ok(started.job.id)
        assert.match(started.job.log, /Build started/)
        assert.match(started.job.log, /Project: /)

        await buildGate
        await waitFor(() => manager.get(root)?.status === 'running')
        const running = manager.get(root)
        assert.ok(running)
        assert.equal(running?.status, 'running')
        assert.equal(running?.plan?.excludes.includes('_tools/'), true)
        assert.match(running?.log ?? '', /\[scope\] Workspace scan scope/)
        assert.match(running?.log ?? '', /skip _tools\//)
        assert.match(running?.log ?? '', /Updating code graph/)
        // .graphifyignore is written before the CLI starts.
        const ignore = fs.readFileSync(path.join(root, '.graphifyignore'), 'utf8')
        assert.match(ignore, /_tools\//)
        assert.match(ignore, /_backups\//)
        assert.equal(calls.length, 1)
        assert.equal(calls[0].mode, 'code')
        assert.equal(calls[0].root, root)
        assert.equal(calls[0].timeoutMs, 0, 'background jobs must not carry the 3/15 minute HTTP timeout')
        assert.equal(calls[0].hasSignal, true)

        // A second start while running attaches to the same job instead of spawning another.
        const attachedStart = manager.start(root, 'full')
        assert.equal(attachedStart.attached, true)
        assert.equal(attachedStart.job.id, started.job.id)
        assert.equal(attachedStart.job.mode, 'code')
        assert.equal(calls.length, 1)

        releaseBuild()
        await waitFor(() => manager.get(root)?.status === 'succeeded')
        const finished = manager.get(root)
        assert.ok(finished)
        assert.equal(finished?.status, 'succeeded')
        assert.equal(finished?.exitCode, 0)
        assert.equal(finished?.scopeChanged, true)
        assert.match(finished?.log ?? '', /Build finished successfully/)
        assert.match(finished?.log ?? '', /Done - 2 communities/)
        assert.equal(manager.get(root)?.mode, 'code')

        const logFile = path.join(root, 'graphify-out', BUILD_LOG_FILENAME)
        const jobFile = path.join(root, 'graphify-out', BUILD_JOB_FILENAME)
        const diskLog = fs.readFileSync(logFile, 'utf8')
        assert.match(diskLog, /Updating code graph/)
        assert.match(diskLog, /\[scope\] Workspace scan scope/)
        assert.match(diskLog, /Build finished successfully/)
        const persisted = JSON.parse(fs.readFileSync(jobFile, 'utf8'))
        assert.equal(persisted.status, 'succeeded')
        assert.equal(persisted.mode, 'code')
        assert.equal(persisted.plan.excludes.includes('_tools/'), true)
      } finally {
        manager.dispose()
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('cancels a running job only when explicitly asked, marks it cancelled and keeps the log', async () => {
    const root = makeRoot()
    try {
      const manager = new BuildJobManager(
        makeDeps(root, {
          planScope: async () => fakePlan(root, []),
          runBuild: async (_config, request) => {
            request.onOutput?.('long running step...\n')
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
        }),
      )
      try {
        const { job } = manager.start(root, 'update')
        await waitFor(() => manager.get(root)?.status === 'running')
        const cancelled = manager.cancel(root)
        assert.ok(cancelled)
        assert.equal(cancelled?.id, job.id)
        await waitFor(() => manager.get(root)?.status === 'cancelled')
        const finished = manager.get(root)
        assert.equal(finished?.status, 'cancelled')
        assert.equal(finished?.error, 'Cancelled by user')
        assert.match(finished?.log ?? '', /long running step/)
        assert.match(finished?.log ?? '', /Build cancelled/)
        const persisted = JSON.parse(fs.readFileSync(path.join(root, 'graphify-out', BUILD_JOB_FILENAME), 'utf8'))
        assert.equal(persisted.status, 'cancelled')
      } finally {
        manager.dispose()
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('reports CLI failure with a concise error, preserves the output and does not mark success', async () => {
    const root = makeRoot()
    try {
      const manager = new BuildJobManager(
        makeDeps(root, {
          planScope: async () => fakePlan(root, []),
          runBuild: async (_config, request) => {
            request.onOutput?.('error: no LLM API key found\n')
            return { ok: false, text: 'error: no LLM API key found\n\nHint: set DEEPSEEK_API_KEY', exitCode: 1 }
          },
        }),
      )
      try {
        manager.start(root, 'full')
        await waitFor(() => manager.get(root)?.status === 'failed')
        const job = manager.get(root)
        assert.equal(job?.status, 'failed')
        assert.equal(job?.exitCode, 1)
        assert.match(job?.error ?? '', /no LLM API key/)
        assert.match(job?.log ?? '', /error: no LLM API key found/)
        assert.match(job?.log ?? '', /Build failed after/)
        assert.equal(job?.plan?.excludes.length, 0)
      } finally {
        manager.dispose()
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('fails before spawning the CLI when scope analysis fails or the ignore file cannot be written', async () => {
    const root = makeRoot()
    try {
      let buildCalls = 0
      const runBuild = async () => {
        buildCalls += 1
        return { ok: true, text: 'should not run', exitCode: 0 }
      }
      const scopeFailManager = new BuildJobManager(
        makeDeps(root, {
          planScope: async () => {
            throw new Error('inventory exploded')
          },
          runBuild,
        }),
      )
      try {
        scopeFailManager.start(root, 'code')
        await waitFor(() => scopeFailManager.get(root)?.status === 'failed')
        const failed = scopeFailManager.get(root)
        assert.match(failed?.error ?? '', /Workspace scope analysis failed: inventory exploded/)
        assert.match(failed?.log ?? '', /\[scope\] ERROR/)
        assert.equal(buildCalls, 0)
      } finally {
        scopeFailManager.dispose()
      }

      const applyFailManager = new BuildJobManager(
        makeDeps(root, {
          applyScope: async () => {
            throw new Error('read-only workspace')
          },
          runBuild,
        }),
      )
      try {
        applyFailManager.start(root, 'code')
        await waitFor(() => applyFailManager.get(root)?.status === 'failed')
        const failed = applyFailManager.get(root)
        assert.match(failed?.error ?? '', /Could not write \.graphifyignore \(read-only workspace\)/)
        assert.equal(buildCalls, 0)
      } finally {
        applyFailManager.dispose()
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('can skip auto scoping via scopeEnabled=false and still runs the CLI as a background job', async () => {
    const root = makeRoot()
    try {
      let planned = 0
      let applied = 0
      let observedTimeout: number | undefined
      const manager = new BuildJobManager(
        makeDeps(root, {
          scopeEnabled: false,
          planScope: async () => {
            planned += 1
            return fakePlan(root)
          },
          applyScope: async () => {
            applied += 1
            return { changed: false }
          },
          runBuild: async (_config, request) => {
            observedTimeout = request.timeoutMs
            request.onOutput?.('plain build\n')
            return { ok: true, text: 'ok', exitCode: 0 }
          },
        }),
      )
      try {
        manager.start(root, 'update')
        await waitFor(() => manager.get(root)?.status === 'succeeded')
        assert.equal(planned, 0)
        assert.equal(applied, 0)
        assert.equal(observedTimeout, 0)
        assert.match(manager.get(root)?.log ?? '', /Automatic workspace scoping is disabled/)
        assert.equal(fs.existsSync(path.join(root, '.graphifyignore')), false)
      } finally {
        manager.dispose()
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('reads the persisted last job after a restart and reports a job caught mid-run as interrupted', async () => {
    const root = makeRoot()
    try {
      const out = path.join(root, 'graphify-out')
      fs.mkdirSync(out, { recursive: true })
      fs.writeFileSync(
        path.join(out, BUILD_JOB_FILENAME),
        JSON.stringify({ id: 'old-job', root, mode: 'full', status: 'running', startedAt: '2026-12-28T12:00:00.000Z' }),
      )
      fs.writeFileSync(path.join(out, BUILD_LOG_FILENAME), 'line one\nline two\n')
      const manager = new BuildJobManager(makeDeps(root))
      try {
        const job = manager.get(root)
        assert.equal(job?.id, 'old-job')
        assert.equal(job?.status, 'interrupted')
        assert.match(job?.error ?? '', /DSH host restarted/)
        assert.equal(job?.log, 'line one\nline two\n')
        assert.equal(job?.logFile, path.join(out, BUILD_LOG_FILENAME))
      } finally {
        manager.dispose()
      }
      // A completed persisted job is returned as-is with its tail log.
      fs.writeFileSync(
        path.join(out, BUILD_JOB_FILENAME),
        JSON.stringify({ id: 'done-job', root, mode: 'code', status: 'succeeded', startedAt: '2026-12-28T12:00:00.000Z', endedAt: '2026-12-28T12:01:00.000Z', exitCode: 0 }),
      )
      const readOnly = new BuildJobManager(makeDeps(root))
      try {
        const job = readOnly.get(root)
        assert.equal(job?.status, 'succeeded')
        assert.equal(job?.exitCode, 0)
      } finally {
        readOnly.dispose()
      }
      // Logs larger than the in-memory cap are tailed to MAX_JOB_LOG_CHARS.
      fs.writeFileSync(path.join(out, BUILD_LOG_FILENAME), 'x'.repeat(MAX_JOB_LOG_CHARS + 500) + 'END')
      const tailManager = new BuildJobManager(makeDeps(root))
      try {
        const job = tailManager.get(root)
        assert.equal(job?.log.length, MAX_JOB_LOG_CHARS)
        assert.ok(job?.log.endsWith('END'))
      } finally {
        tailManager.dispose()
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('keeps automatic jobs LLM-free by disabling AI scope review and reusing the cached plan', async () => {
    const root = makeRoot()
    try {
      const seen: Array<{ aiEnabled: boolean | undefined; reuse: boolean | undefined }> = []
      const manager = new BuildJobManager(
        makeDeps(root, {
          scopeAi: {
            enabled: true,
            fetchImpl: (async () => {
              throw new Error('automatic or AI-disabled runs must not call the model')
            }) as typeof fetch,
          },
          planScope: async (_root, options) => {
            seen.push({ aiEnabled: options?.ai?.enabled, reuse: options?.reuseCachedPlan })
            return fakePlan(root)
          },
        }),
      )
      const auto = manager.start(root, 'update', { auto: true })
      const autoView = await manager.waitForJob(root, auto.job.id)
      assert.equal(autoView?.status, 'succeeded')
      assert.deepEqual(seen[0], { aiEnabled: false, reuse: true })
      assert.match(autoView?.log ?? '', /Automatic run: reusing the cached scope plan without AI review/)

      const manual = manager.start(root, 'update')
      const manualView = await manager.waitForJob(root, manual.job.id)
      assert.equal(manualView?.status, 'succeeded')
      assert.deepEqual(seen[1], { aiEnabled: true, reuse: false })
      assert.doesNotMatch(manualView?.log ?? '', /Automatic run/)
      manager.dispose()
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('derives AI planner options from plugin config', () => {
    const config = Config({ scope: { ai: false, aiModel: 'custom-model', aiBaseUrl: 'http://127.0.0.1:1/v1', aiApiKeyEnv: 'MY_KEY', aiTimeoutMs: 1234 } })
    const ai = scopeAiFromConfig(config)
    assert.equal(ai.enabled, false)
    assert.equal(ai.model, 'custom-model')
    assert.equal(ai.baseUrl, 'http://127.0.0.1:1/v1')
    assert.equal(ai.apiKeyEnv, 'MY_KEY')
    assert.equal(ai.timeoutMs, 1234)
    const defaults = scopeAiFromConfig(Config({}))
    assert.equal(defaults.enabled, true)
    assert.equal(defaults.model, 'deepseek-chat')
    assert.equal(defaults.apiKeyEnv, 'DEEPSEEK_API_KEY')
  })
})
