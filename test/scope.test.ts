import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  applyScopePlan,
  formatScopeSummary,
  planWorkspaceScope,
  SCOPE_BLOCK_END,
  SCOPE_BLOCK_START,
  SCOPE_PLAN_FILENAME,
  type ScopePlan,
  type ScopePlanOptions,
} from '../src/scope.ts'

function makeWorkspace(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gwb-scope-'))
}

function write(root: string, rel: string, content: string | Buffer = 'x'): void {
  const target = path.join(root, rel)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, content)
}

function sparseFile(root: string, rel: string, bytes: number): void {
  const target = path.join(root, rel)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const fd = fs.openSync(target, 'w')
  try {
    fs.ftruncateSync(fd, bytes)
  } finally {
    fs.closeSync(fd)
  }
}

const SMALL_THRESHOLDS = {
  bulkBytes: 4 * 1024 * 1024,
  bulkCodeRatio: 0.15,
  bulkBinaryRatio: 0.6,
  bigBinaryBytes: 4 * 1024 * 1024,
  bigBinaryRatio: 0.8,
}

function makeTypicalWorkspace(): string {
  const root = makeWorkspace()
  write(root, 'app/src/main.py', 'def main():\n    return 1\n')
  write(root, 'app/package.json', '{"name":"app"}\n')
  write(root, 'app/README.md', '# App\n')
  write(root, 'app/node_modules/pkg/index.js', 'module.exports = 1\n')
  write(root, 'docs/guide.md', '# Guide\n')
  write(root, 'docs/spec.pdf', '%PDF-1.4 fake\n')
  write(root, 'assets/pic.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  write(root, 'misc/notes.md', '# Notes\n')
  write(root, 'old-demo/src/legacy.py', 'def legacy():\n    return 2\n')
  write(root, '_backups/old/app.py', 'def old():\n    return 3\n')
  sparseFile(root, '_tools/models/weights.bin', 8 * 1024 * 1024)
  write(root, '_tools/scripts/tool.py', 'def tool():\n    return 4\n')
  write(root, '_wt-feature/src/work.py', 'def work():\n    return 5\n')
  write(root, '_wt-feature/.git', 'gitdir: ../../.git/worktrees/feature\n')
  write(root, '.hidden/config.json', '{"secret":true}\n')
  write(root, 'README.md', '# Workspace\n')
  return root
}

describe('workspace scope inventory and deterministic rules', () => {
  it('keeps real projects and skips bulk assets, backups, duplicate worktrees, hidden dirs and pruned deps', async () => {
    const root = makeTypicalWorkspace()
    // makeTypicalWorkspace registers no cleanup via t; manage it explicitly here.
    try {
      const plan = await planWorkspaceScope(root, {
        ai: { enabled: false },
        thresholds: SMALL_THRESHOLDS,
        env: {},
        force: true,
      })
      assert.equal(plan.version, 1)
      assert.equal(plan.root, root)
      const byPath = new Map(plan.decisions.map((decision) => [decision.path, decision]))
      assert.equal(byPath.get('app')?.action, 'include')
      assert.equal(byPath.get('docs')?.action, 'include')
      assert.equal(byPath.get('assets')?.action, 'include')
      assert.equal(byPath.get('misc')?.action, 'include')
      assert.equal(byPath.get('old-demo')?.action, 'include', 'ambiguous dirs stay included without AI')
      assert.equal(byPath.get('_tools')?.action, 'exclude')
      assert.equal(byPath.get('_tools')?.reason, 'bulk-assets')
      assert.equal(byPath.get('_backups')?.action, 'exclude')
      assert.equal(byPath.get('_backups')?.reason, 'backup-dir')
      assert.equal(byPath.get('_wt-feature')?.action, 'exclude')
      assert.equal(byPath.get('_wt-feature')?.reason, 'worktree-duplicate')
      assert.equal(byPath.get('.hidden')?.action, 'exclude')
      assert.equal(byPath.get('.hidden')?.reason, 'hidden-dir')
      assert.deepEqual([...plan.excludes].sort(), ['.hidden/', '_backups/', '_tools/', '_wt-feature/'])
      assert.equal(plan.ai.enabled, false)
      assert.equal(plan.ai.used, false)
      assert.equal(plan.ai.skippedReason, 'disabled')

      const app = plan.included.find((item) => item.path === 'app')
      assert.ok(app)
      assert.equal(app.files, 3, 'node_modules must be pruned from the inventory')
      assert.equal(app.codeFiles, 1)
      assert.ok(app.markers.includes('package.json'))
      // Root-level files count toward workspace totals and remain in scope.
      assert.ok(plan.totals.files >= 1)
      assert.equal(plan.estimated.excludedFiles, plan.excluded.reduce((total, item) => total + item.files, 0))
      assert.ok(plan.estimated.excludedBytes >= 8 * 1024 * 1024)
      assert.ok(plan.estimated.includedFiles > 0)
      assert.ok(plan.estimated.includedCodeFiles >= 2)

      const summary = formatScopeSummary(plan)
      assert.match(summary, /\[scope\] Workspace scan scope/)
      assert.match(summary, /skip _tools\/ — bulk assets/)
      assert.match(summary, /skip _backups\/ — backup directory/)
      assert.match(summary, /AI review disabled/)
      assert.match(summary, /Full extraction would semantically process/)

      const planFile = path.join(root, 'graphify-out', SCOPE_PLAN_FILENAME)
      assert.equal(fs.existsSync(planFile), true)
      const persisted = JSON.parse(fs.readFileSync(planFile, 'utf8')) as ScopePlan
      assert.equal(persisted.signature, plan.signature)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('reuses a cached plan for an unchanged inventory and re-runs rules when files change', async () => {
    const root = makeWorkspace()
    try {
      write(root, 'app/a.py', 'def a():\n    return 1\n')
      const first = await planWorkspaceScope(root, { ai: { enabled: false }, thresholds: SMALL_THRESHOLDS, env: {} })
      const second = await planWorkspaceScope(root, { ai: { enabled: false }, thresholds: SMALL_THRESHOLDS, env: {} })
      assert.equal(first.signature, second.signature)
      assert.equal(first.createdAt, second.createdAt, 'unchanged inventory returns the cached plan object')

      write(root, 'app/b.py', 'def b():\n    return 2\n')
      const third = await planWorkspaceScope(root, { ai: { enabled: false }, thresholds: SMALL_THRESHOLDS, env: {} })
      assert.notEqual(third.signature, first.signature)
      const app = third.included.find((item) => item.path === 'app')
      assert.equal(app?.codeFiles, 2)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('managed .graphifyignore block', () => {
  it('creates the file, is idempotent, and writes one pattern per excluded directory', async () => {
    const root = makeWorkspace()
    try {
      const plan = {
        version: 1,
        root,
        createdAt: new Date().toISOString(),
        signature: 'sig',
        excludes: ['_tools/', '_backups/', '_wt-feature/'],
        decisions: [],
        excluded: [],
        included: [],
        totals: { files: 0, bytes: 0, codeFiles: 0, codeBytes: 0, docFiles: 0, docBytes: 0, imageFiles: 0, imageBytes: 0, binaryBytes: 0 },
        estimated: { excludedFiles: 0, excludedBytes: 0, includedFiles: 0, includedBytes: 0, includedCodeFiles: 0, includedDocFiles: 0, includedImageFiles: 0 },
        ai: { enabled: false, used: false, skippedReason: 'disabled' },
        warnings: [],
      } satisfies ScopePlan
      const first = await applyScopePlan(root, plan)
      assert.equal(first.changed, true)
      const target = path.join(root, '.graphifyignore')
      const text = fs.readFileSync(target, 'utf8')
      assert.ok(text.includes(SCOPE_BLOCK_START))
      assert.ok(text.includes(SCOPE_BLOCK_END))
      assert.ok(text.indexOf('_tools/') > text.indexOf(SCOPE_BLOCK_START))
      assert.ok(text.indexOf('_tools/') < text.indexOf(SCOPE_BLOCK_END))
      assert.match(text, /_backups\//)
      assert.match(text, /_wt-feature\//)

      const second = await applyScopePlan(root, plan)
      assert.equal(second.changed, false)
      assert.equal(fs.readFileSync(target, 'utf8'), text)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('preserves user content byte-for-byte around an updated or removed block', async () => {
    const root = makeWorkspace()
    try {
      const target = path.join(root, '.graphifyignore')
      const userBefore = '# my rules\r\n/build-local/\r\n!important-file.txt\r\n'
      const userAfter = '\r\n# trailing user note\r\nmy-secret-cache/\r\n'
      fs.writeFileSync(
        target,
        `${userBefore}${SCOPE_BLOCK_START}\n# old managed\n_old/\n${SCOPE_BLOCK_END}\n${userAfter}`,
        'utf8',
      )
      const basePlan = {
        version: 1,
        root,
        createdAt: new Date().toISOString(),
        signature: 'sig',
        excludes: ['_tools/', '_backups/'],
        decisions: [],
        excluded: [],
        included: [],
        totals: { files: 0, bytes: 0, codeFiles: 0, codeBytes: 0, docFiles: 0, docBytes: 0, imageFiles: 0, imageBytes: 0, binaryBytes: 0 },
        estimated: { excludedFiles: 0, excludedBytes: 0, includedFiles: 0, includedBytes: 0, includedCodeFiles: 0, includedDocFiles: 0, includedImageFiles: 0 },
        ai: { enabled: false, used: false, skippedReason: 'disabled' },
        warnings: [],
      } satisfies ScopePlan
      const updated = await applyScopePlan(root, basePlan)
      assert.equal(updated.changed, true)
      const afterUpdate = fs.readFileSync(target, 'utf8')
      assert.ok(afterUpdate.startsWith(userBefore), 'user content before the block must be preserved exactly, including CRLF')
      assert.ok(afterUpdate.endsWith(userAfter), 'user content after the block must be preserved exactly')
      assert.equal(afterUpdate.includes('_old/'), false)
      assert.match(afterUpdate, /_tools\//)
      assert.equal((afterUpdate.match(new RegExp(SCOPE_BLOCK_START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) ?? []).length, 1)

      // Empty excludes remove the managed block but keep user content.
      const cleared = await applyScopePlan(root, { ...basePlan, excludes: [] })
      assert.equal(cleared.changed, true)
      assert.equal(fs.readFileSync(target, 'utf8'), `${userBefore}${userAfter}`)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('deletes the file when only the managed block existed and excludes become empty; no-ops when nothing is excluded', async () => {
    const root = makeWorkspace()
    try {
      const target = path.join(root, '.graphifyignore')
      const plan = {
        version: 1,
        root,
        createdAt: new Date().toISOString(),
        signature: 'sig',
        excludes: ['_tools/'],
        decisions: [],
        excluded: [],
        included: [],
        totals: { files: 0, bytes: 0, codeFiles: 0, codeBytes: 0, docFiles: 0, docBytes: 0, imageFiles: 0, imageBytes: 0, binaryBytes: 0 },
        estimated: { excludedFiles: 0, excludedBytes: 0, includedFiles: 0, includedBytes: 0, includedCodeFiles: 0, includedDocFiles: 0, includedImageFiles: 0 },
        ai: { enabled: false, used: false, skippedReason: 'disabled' },
        warnings: [],
      } satisfies ScopePlan
      await applyScopePlan(root, plan)
      assert.equal(fs.existsSync(target), true)
      const cleared = await applyScopePlan(root, { ...plan, excludes: [] })
      assert.equal(cleared.changed, true)
      assert.equal(fs.existsSync(target), false)

      const noop = await applyScopePlan(root, { ...plan, excludes: [] })
      assert.equal(noop.changed, false)
      assert.equal(fs.existsSync(target), false)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('appends a managed block to existing user content without disturbing it', async () => {
    const root = makeWorkspace()
    try {
      const target = path.join(root, '.graphifyignore')
      fs.writeFileSync(target, '# user only\nkeep-me/', 'utf8')
      const plan = {
        version: 1,
        root,
        createdAt: new Date().toISOString(),
        signature: 'sig',
        excludes: ['_tools/'],
        decisions: [],
        excluded: [],
        included: [],
        totals: { files: 0, bytes: 0, codeFiles: 0, codeBytes: 0, docFiles: 0, docBytes: 0, imageFiles: 0, imageBytes: 0, binaryBytes: 0 },
        estimated: { excludedFiles: 0, excludedBytes: 0, includedFiles: 0, includedBytes: 0, includedCodeFiles: 0, includedDocFiles: 0, includedImageFiles: 0 },
        ai: { enabled: false, used: false, skippedReason: 'disabled' },
        warnings: [],
      } satisfies ScopePlan
      const result = await applyScopePlan(root, plan)
      assert.equal(result.changed, true)
      const text = fs.readFileSync(target, 'utf8')
      assert.ok(text.startsWith('# user only\nkeep-me/\n'))
      assert.ok(text.includes(SCOPE_BLOCK_START))
      assert.ok(text.includes('_tools/'))
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('optional AI scope review', () => {
  it('asks the model with directory metadata only and applies its exclude/include decisions', async () => {
    const root = makeWorkspace()
    try {
      write(root, 'app/src/a.py', 'def a():\n    return 1\n')
      write(root, 'app/package.json', '{"name":"app"}\n')
      write(root, 'old-demo/src/b.py', 'def b():\n    return 2\n')
      write(root, 'docs/a.md', '# A\n')
      sparseFile(root, '_tools/models/w.bin', 8 * 1024 * 1024)
      write(root, '_tools/tool.py', 'def tool():\n    return 4\n')
      let captured: { url: string; body: any; auth: string | undefined } | null = null
      const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
        captured = {
          url: String(url),
          body: JSON.parse(String(init?.body ?? '{}')),
          auth: (init?.headers as Record<string, string> | undefined)?.Authorization,
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: 'Kept the active app and docs; excluded the old demo.',
                    decisions: [
                      { path: 'old-demo', action: 'exclude', reason: 'old demo', detail: 'Old demo project not part of active work.' },
                      { path: 'app', action: 'include', reason: 'active', detail: 'Active project.' },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }) as typeof fetch
      const options: ScopePlanOptions = {
        ai: { enabled: true, fetchImpl: fakeFetch, model: 'mock-model' },
        env: { DEEPSEEK_API_KEY: 'test-key' },
        thresholds: SMALL_THRESHOLDS,
        force: true,
      }
      const plan = await planWorkspaceScope(root, options)
      assert.equal(plan.ai.enabled, true)
      assert.equal(plan.ai.used, true)
      assert.equal(plan.ai.model, 'mock-model')
      assert.match(plan.ai.rationale ?? '', /Kept the active app/)
      const byPath = new Map(plan.decisions.map((decision) => [decision.path, decision]))
      assert.equal(byPath.get('old-demo')?.action, 'exclude')
      assert.equal(byPath.get('old-demo')?.reason, 'ai-exclude')
      assert.equal(byPath.get('old-demo')?.source, 'ai')
      assert.match(byPath.get('old-demo')?.detail ?? '', /Old demo project/)
      assert.equal(byPath.get('app')?.action, 'include')
      assert.equal(byPath.get('app')?.reason, 'ai-include')
      assert.equal(byPath.get('_tools')?.action, 'exclude')
      assert.deepEqual([...plan.excludes].sort(), ['_tools/', 'old-demo/'].sort())
      assert.ok(captured)
      const capturedValue = captured as { url: string; body: any; auth: string | undefined }
      assert.match(capturedValue.url, /\/chat\/completions$/)
      assert.equal(capturedValue.auth, 'Bearer test-key')
      assert.equal(capturedValue.body.model, 'mock-model')
      const promptText = JSON.stringify(capturedValue.body.messages)
      assert.ok(promptText.includes('old-demo'))
      assert.equal(promptText.includes(root), false, 'absolute workspace path must not be sent to the model')
      assert.equal(promptText.includes('return 9'), false, 'file contents must not be sent to the model')
      assert.equal(plan.ai.used, true)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('reuses an AI-reviewed cached plan and calls the model again only on force or inventory change', async () => {
    const root = makeWorkspace()
    try {
      write(root, 'app/a.py', 'def a():\n    return 1\n')
      write(root, 'old-demo/b.py', 'def b():\n    return 2\n')
      let calls = 0
      const fakeFetch = (async () => {
        calls += 1
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: 'Excluded old demo.',
                    decisions: [{ path: 'old-demo', action: 'exclude', reason: 'old', detail: 'Old demo.' }],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        )
      }) as typeof fetch
      const options: ScopePlanOptions = {
        ai: { enabled: true, fetchImpl: fakeFetch },
        env: { DEEPSEEK_API_KEY: 'test-key' },
        thresholds: SMALL_THRESHOLDS,
      }
      const first = await planWorkspaceScope(root, options)
      assert.equal(calls, 1)
      assert.ok(first.excludes.includes('old-demo/'))
      const second = await planWorkspaceScope(root, options)
      assert.equal(calls, 1, 'unchanged inventory must reuse the cached AI-reviewed plan')
      assert.equal(second.signature, first.signature)
      await planWorkspaceScope(root, { ...options, force: true })
      assert.equal(calls, 2, 'force must call the model again')

      write(root, 'app/c.py', 'def c():\n    return 3\n')
      const third = await planWorkspaceScope(root, options)
      assert.equal(calls, 3, 'changed inventory must re-run the planner')
      assert.ok(third.excludes.includes('old-demo/'))
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('reuseCachedPlan reuses a cached plan after the inventory changes without calling the model', async () => {
    const root = makeWorkspace()
    try {
      write(root, 'app/a.py', 'def a():\n    return 1\n')
      write(root, 'old-demo/b.py', 'def b():\n    return 2\n')
      let calls = 0
      const fakeFetch = (async () => {
        calls += 1
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: 'Excluded old demo.',
                    decisions: [{ path: 'old-demo', action: 'exclude', reason: 'old', detail: 'Old demo.' }],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        )
      }) as typeof fetch
      const options: ScopePlanOptions = {
        ai: { enabled: true, fetchImpl: fakeFetch },
        env: { DEEPSEEK_API_KEY: 'test-key' },
        thresholds: SMALL_THRESHOLDS,
      }
      const first = await planWorkspaceScope(root, options)
      assert.equal(calls, 1)

      write(root, 'app/c.py', 'def c():\n    return 3\n')
      const reused = await planWorkspaceScope(root, {
        ...options,
        ai: { enabled: false },
        reuseCachedPlan: true,
      })
      assert.equal(calls, 1, 'reuseCachedPlan must not call the model')
      assert.equal(reused.signature, first.signature, 'the stale cached plan is returned as-is')
      assert.ok(reused.excludes.includes('old-demo/'))

      const rulesOnly = await planWorkspaceScope(root, { ...options, ai: { enabled: false } })
      assert.equal(calls, 1, 'AI disabled never calls the model')
      assert.notEqual(rulesOnly.signature, first.signature, 'a manual rules-only run recomputes the plan')
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('falls back to engineering rules on API error / invalid JSON and retries on a later call', async () => {
    const root = makeWorkspace()
    try {
      write(root, 'app/a.py', 'def a():\n    return 1\n')
      write(root, 'old-demo/b.py', 'def b():\n    return 2\n')
      let calls = 0
      const failingFetch = (async () => {
        calls += 1
        return new Response('upstream exploded', { status: 500 })
      }) as typeof fetch
      const options: ScopePlanOptions = {
        ai: { enabled: true, fetchImpl: failingFetch },
        env: { DEEPSEEK_API_KEY: 'test-key' },
        thresholds: SMALL_THRESHOLDS,
      }
      const failed = await planWorkspaceScope(root, options)
      assert.equal(failed.ai.used, false)
      assert.match(failed.ai.error ?? '', /HTTP 500/)
      assert.equal(failed.decisions.find((item) => item.path === 'old-demo')?.action, 'include')
      assert.ok(failed.warnings.some((warning) => warning.includes('AI scope review unavailable')))
      assert.match(formatScopeSummary(failed), /AI review failed: .*HTTP 500/)

      let goodCalls = 0
      const goodFetch = (async () => {
        goodCalls += 1
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '```json\n{"summary":"ok","decisions":[{"path":"old-demo","action":"exclude","reason":"old","detail":"Old."}]}\n```',
                },
              },
            ],
          }),
          { status: 200 },
        )
      }) as typeof fetch
      const retried = await planWorkspaceScope(root, { ...options, ai: { enabled: true, fetchImpl: goodFetch } })
      assert.equal(goodCalls, 1, 'a previously failed AI review is retried even without force')
      assert.equal(retried.ai.used, true)
      assert.ok(retried.excludes.includes('old-demo/'))
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('skips the AI call when no API key is available or AI is disabled; invalid responses degrade to rules', async () => {
    const root = makeWorkspace()
    try {
      write(root, 'app/a.py', 'def a():\n    return 1\n')
      write(root, 'old-demo/b.py', 'def b():\n    return 2\n')
      let called = 0
      const fakeFetch = (async () => {
        called += 1
        return new Response(JSON.stringify({ choices: [{ message: { content: 'this is not JSON' } }] }), { status: 200 })
      }) as typeof fetch
      const noKey = await planWorkspaceScope(root, {
        ai: { enabled: true, fetchImpl: fakeFetch },
        env: {},
        thresholds: SMALL_THRESHOLDS,
        force: true,
      })
      assert.equal(called, 0)
      assert.equal(noKey.ai.used, false)
      assert.equal(noKey.ai.skippedReason, 'no-api-key')
      assert.equal(noKey.decisions.find((item) => item.path === 'old-demo')?.action, 'include')
      assert.match(formatScopeSummary(noKey), /AI review skipped: no API key/)

      const disabled = await planWorkspaceScope(root, {
        ai: { enabled: false, fetchImpl: fakeFetch },
        env: { DEEPSEEK_API_KEY: 'test-key' },
        thresholds: SMALL_THRESHOLDS,
        force: true,
      })
      assert.equal(disabled.ai.skippedReason, 'disabled')
      assert.equal(called, 0)

      const invalid = await planWorkspaceScope(root, {
        ai: { enabled: true, fetchImpl: fakeFetch },
        env: { DEEPSEEK_API_KEY: 'test-key' },
        thresholds: SMALL_THRESHOLDS,
        force: true,
      })
      assert.equal(called, 1)
      assert.equal(invalid.ai.used, false)
      assert.equal(invalid.excludes.includes('old-demo/'), false)
      assert.equal(invalid.decisions.find((item) => item.path === 'old-demo')?.action, 'include')
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})
