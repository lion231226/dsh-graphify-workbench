import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Config } from '../src/config.ts'
import {
  resolveCliRuntime,
  runGraphifyBuild,
  runGraphifyCliCommand,
  runGraphifyExport,
} from '../src/cli-ops.ts'

/**
 * Real-Graphify end-to-end checks. Gated behind GRAPHIFY_E2E=1 because they spawn the
 * installed `graphify` CLI (0.9.133) in a throwaway temp project. They never touch the
 * repository workspace or the real DSH profile.
 *
 * Run with:  GRAPHIFY_E2E=1 node --test test/build-e2e.test.ts
 */
const E2E = process.env.GRAPHIFY_E2E === '1'
const skipReason = E2E ? false : 'set GRAPHIFY_E2E=1 to run real Graphify CLI end-to-end tests'

const tempDirs: string[] = []

function makeTempProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'graphify-cli-e2e-'))
  tempDirs.push(dir)
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'graphify-e2e-fixture', private: true, type: 'module' }, null, 2),
    'utf8'
  )
  fs.writeFileSync(
    path.join(dir, 'src', 'math.ts'),
    [
      'export function add(a: number, b: number): number {',
      '  return a + b',
      '}',
      '',
      'export function subtract(a: number, b: number): number {',
      '  return a - b',
      '}',
      '',
      'export function sumAll(values: number[]): number {',
      '  return values.reduce((acc, value) => acc + value, 0)',
      '}',
      '',
    ].join('\n'),
    'utf8'
  )
  fs.writeFileSync(
    path.join(dir, 'src', 'app.ts'),
    [
      "import { add, sumAll } from './math.ts'",
      '',
      'export function totalPrice(items: number[]): number {',
      '  return sumAll(items) + add(1, 2)',
      '}',
      '',
      'export function discountedPrice(items: number[]): number {',
      '  return totalPrice(items) - 1',
      '}',
      '',
    ].join('\n'),
    'utf8'
  )
  return dir
}

after(() => {
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
    } catch {
      // Best-effort cleanup of temp project only.
    }
  }
})

describe('Graphify CLI end-to-end (real graphify, temp project only)', () => {
  it('resolves the installed Graphify CLI and runs update + query + lookup + export + tree', { skip: skipReason }, async () => {
    const projectRoot = makeTempProject()
    const config = Config({ command: 'auto', timeoutMs: 180_000 })

    const runtime = resolveCliRuntime(config)
    assert.equal(runtime.available, true, `Graphify CLI should be discoverable: ${runtime.reason ?? ''} ${runtime.remediation ?? ''}`)
    assert.match(runtime.command, /graphify|uv/i)

    // 1. AST-only incremental build (no LLM/API key): `graphify update <projectRoot>`.
    const build = await runGraphifyBuild(config, { mode: 'code', projectRoot })
    assert.equal(build.ok, true, build.text)
    assert.equal(build.exitCode, 0)
    const graphJsonPath = path.join(projectRoot, 'graphify-out', 'graph.json')
    assert.ok(fs.existsSync(graphJsonPath), `graph.json should be written: ${build.text}`)
    const graph = JSON.parse(fs.readFileSync(graphJsonPath, 'utf8')) as { nodes?: unknown[]; links?: unknown[]; edges?: unknown[] }
    assert.ok(Array.isArray(graph.nodes) && graph.nodes.length >= 4, `expected extracted nodes, got ${JSON.stringify(graph.nodes?.length)}`)
    const edgeCount = (graph.links ?? graph.edges ?? []).length
    assert.ok(edgeCount >= 1, 'expected at least one extracted edge')

    // 2. `/graphify query "<q>" --depth N --budget N` through the command planner.
    const query = await runGraphifyCliCommand(config, 'query "totalPrice" --depth 2 --budget 600', projectRoot)
    assert.equal(query.ok, true, query.text)
    assert.match(query.text, /totalPrice/)
    assert.match(query.text, /(src[\\/]app\.ts|app\.ts)/)

    // 3. Terse lookup through `/graphify lookup def <name>`.
    const lookup = await runGraphifyCliCommand(config, 'lookup def totalPrice', projectRoot)
    assert.equal(lookup.ok, true, lookup.text)
    assert.match(lookup.text, /src[\\/]app\.ts/)

    // 4. Export html writes inside the project.
    const exportResult = await runGraphifyExport(config, { format: 'html', projectRoot })
    assert.equal(exportResult.ok, true, exportResult.text)
    assert.ok(fs.existsSync(path.join(projectRoot, 'graphify-out', 'graph.html')), 'export html should write graphify-out/graph.html')

    // 5. Advanced tree action via `/graphify tree --output <inside project>`.
    const tree = await runGraphifyCliCommand(config, 'tree --output graphify-out/tree.html --label "E2E Fixture"', projectRoot)
    assert.equal(tree.ok, true, tree.text)
    assert.ok(fs.existsSync(path.join(projectRoot, 'graphify-out', 'tree.html')), 'tree should write graphify-out/tree.html')

    // 6. Docs/analysis in the graph remain queryable after the AST update.
    const cycles = await runGraphifyCliCommand(config, 'cycles --json', projectRoot)
    assert.equal(cycles.ok, true, cycles.text)

    // 7. Advanced save-result + reflect + diagnose round-trip through `/graphify adv`.
    const saved = await runGraphifyCliCommand(
      config,
      'adv save-result --question "Where is totalPrice?" --answer "src/app.ts defines totalPrice." --type query --outcome useful --nodes totalPrice',
      projectRoot
    )
    assert.equal(saved.ok, true, saved.text)
    assert.match(saved.text, /Saved to graphify-out/)
    const reflected = await runGraphifyCliCommand(config, 'adv reflect', projectRoot)
    assert.equal(reflected.ok, true, reflected.text)
    assert.ok(fs.existsSync(path.join(projectRoot, 'graphify-out', 'reflections', 'LESSONS.md')))
    const diagnose = await runGraphifyCliCommand(config, 'adv diagnose multigraph --json --max-examples 2', projectRoot)
    assert.equal(diagnose.ok, true, diagnose.text)
    assert.match(diagnose.text, /[{\[]/)
  })

  it('rejects path escapes and disallowed flags without running Graphify', { skip: skipReason }, async () => {
    const projectRoot = makeTempProject()
    const config = Config({ command: 'auto', timeoutMs: 60_000 })

    const escape = await runGraphifyExport(config, { format: 'callflow-html', projectRoot, flags: ['--output=../escape.html'] })
    assert.equal(escape.ok, false)
    assert.equal(escape.exitCode, null)
    assert.match(escape.text, /inside the project root/)
    assert.equal(fs.existsSync(path.join(projectRoot, '..', 'escape.html')), false)

    const badFlag = await runGraphifyBuild(config, { mode: 'code', projectRoot, flags: ['--out=/tmp/elsewhere'] })
    assert.equal(badFlag.ok, false)
    assert.match(badFlag.text, /not allowed for graphify update/)
    assert.equal(fs.existsSync(path.join(projectRoot, 'graphify-out')), false, 'rejected build must not spawn Graphify')

    const blockedUpdate = await runGraphifyCliCommand(config, 'update', projectRoot)
    assert.equal(blockedUpdate.ok, false)
    assert.match(blockedUpdate.text, /handled by the host command/)
  })
})
