import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { Config } from '../src/config.ts'
import { runGraphifyBuild } from '../src/cli-ops.ts'
import {
  checkGraphFreshness,
  getChangedSourceInventory,
  readGraphifyIndexMetadata,
} from '../src/freshness.ts'
import type { ResolvedProject } from '../src/types.ts'

/**
 * Deterministic, CI-safe coverage for recordBuildFreshness (no real graphify
 * needed): a fake CLI writes a minimal valid graph.json while the project is a
 * real temporary git repository.
 */
function makeProject(t: { after(fn: () => void): void }): { projectRoot: string; graphJson: string; mockCli: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gwb-build-fresh-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const projectRoot = path.join(root, 'project')
  const toolsDir = path.join(root, 'tools')
  fs.mkdirSync(projectRoot, { recursive: true })
  fs.mkdirSync(toolsDir, { recursive: true })
  const git = (args: string[]) => {
    const res = spawnSync('git', args, { cwd: projectRoot, encoding: 'utf8' })
    assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`)
  }
  git(['init'])
  git(['config', 'user.name', 'Tester'])
  git(['config', 'user.email', 'test@example.com'])
  fs.writeFileSync(path.join(projectRoot, 'app.ts'), 'export const a = 1\n')
  fs.writeFileSync(path.join(projectRoot, 'README.md'), '# Guide\n')
  git(['add', '.'])
  git(['commit', '-m', 'init'])

  // The mock CLI lives outside the git project so it never appears as a change.
  const mockCli = path.join(toolsDir, 'mock-graphify.mjs')
  fs.writeFileSync(
    mockCli,
    [
      "import fs from 'node:fs'",
      "import path from 'node:path'",
      'const args = process.argv.slice(2)',
      "const root = args[1] ?? process.cwd()",
      "const out = path.join(root, 'graphify-out')",
      'fs.mkdirSync(out, { recursive: true })',
      "fs.writeFileSync(path.join(out, 'graph.json'), JSON.stringify({ nodes: [{ id: 'app', community: 0 }], links: [] }))",
      "process.stdout.write(`mock graphify ${args[0] ?? 'run'} ok\\n`)",
    ].join('\n'),
  )
  return { projectRoot, graphJson: path.join(projectRoot, 'graphify-out', 'graph.json'), mockCli }
}

function configFor(mockCli: string): Config {
  return Config({ cliCommand: process.execPath, cliArgs: [mockCli] })
}

function resolvedProject(projectRoot: string, graphJson: string): ResolvedProject {
  return {
    projectRoot,
    graphJsonPath: graphJson,
    graphDir: path.dirname(graphJson),
    hasGraph: true,
    mtimeMs: fs.statSync(graphJson).mtimeMs,
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('recordBuildFreshness (deterministic fake CLI + temp git repo)', () => {
  it('code build with no prior metadata writes a trustworthy v3 baseline', async (t) => {
    const { projectRoot, graphJson, mockCli } = makeProject(t)
    const result = await runGraphifyBuild(configFor(mockCli), { mode: 'code', projectRoot })
    assert.equal(result.ok, true, result.text)
    assert.match(result.text, /mock graphify update ok/)

    const meta = readGraphifyIndexMetadata(projectRoot, graphJson)
    assert.ok(meta)
    assert.equal(meta.version, 3)
    assert.equal(meta.git?.baselineComplete, true)
    assert.equal(checkGraphFreshness(resolvedProject(projectRoot, graphJson)).state, 'fresh')
  })

  it('code build advances the baseline when the only changes since it are code files', async (t) => {
    const { projectRoot, graphJson, mockCli } = makeProject(t)
    const config = configFor(mockCli)
    assert.equal((await runGraphifyBuild(config, { mode: 'code', projectRoot })).ok, true)
    const before = readGraphifyIndexMetadata(projectRoot, graphJson)
    assert.ok(before)

    fs.writeFileSync(path.join(projectRoot, 'app.ts'), 'export const a = 2\n')
    await sleep(15)
    const result = await runGraphifyBuild(config, { mode: 'code', projectRoot })
    assert.equal(result.ok, true, result.text)

    const after = readGraphifyIndexMetadata(projectRoot, graphJson)
    assert.ok(after)
    assert.notEqual(after.indexedAt, before.indexedAt, 'baseline should advance for code-only change sets')
    const inventory = getChangedSourceInventory(projectRoot, after, graphJson)
    assert.equal(inventory.complete, true)
    assert.deepEqual(inventory.files, [])
    assert.equal(checkGraphFreshness(resolvedProject(projectRoot, graphJson)).state, 'fresh')
  })

  it('code build does NOT advance the baseline when non-code files changed since it', async (t) => {
    const { projectRoot, graphJson, mockCli } = makeProject(t)
    const config = configFor(mockCli)
    assert.equal((await runGraphifyBuild(config, { mode: 'code', projectRoot })).ok, true)
    const before = readGraphifyIndexMetadata(projectRoot, graphJson)
    assert.ok(before)

    fs.writeFileSync(path.join(projectRoot, 'README.md'), '# Updated guide\n')
    fs.writeFileSync(path.join(projectRoot, 'app.ts'), 'export const a = 2\n')
    await sleep(15)
    const result = await runGraphifyBuild(config, { mode: 'code', projectRoot })
    assert.equal(result.ok, true, result.text)

    const after = readGraphifyIndexMetadata(projectRoot, graphJson)
    assert.ok(after)
    assert.equal(after.indexedAt, before.indexedAt, 'non-code changes must stay visible as stale')
    const inventory = getChangedSourceInventory(projectRoot, after, graphJson)
    assert.ok(inventory.files.some((file) => file.path === 'README.md'))
    assert.equal(checkGraphFreshness(resolvedProject(projectRoot, graphJson)).state, 'stale')
  })

  it('full extract advances the baseline even when non-code files changed', async (t) => {
    const { projectRoot, graphJson, mockCli } = makeProject(t)
    const config = configFor(mockCli)
    assert.equal((await runGraphifyBuild(config, { mode: 'code', projectRoot })).ok, true)
    const before = readGraphifyIndexMetadata(projectRoot, graphJson)
    assert.ok(before)

    fs.writeFileSync(path.join(projectRoot, 'README.md'), '# Updated guide\n')
    await sleep(15)
    const result = await runGraphifyBuild(config, { mode: 'full', projectRoot })
    assert.equal(result.ok, true, result.text)
    assert.match(result.text, /mock graphify extract ok/)

    const after = readGraphifyIndexMetadata(projectRoot, graphJson)
    assert.ok(after)
    assert.notEqual(after.indexedAt, before.indexedAt)
    assert.equal(checkGraphFreshness(resolvedProject(projectRoot, graphJson)).state, 'fresh')
  })

  it('full extract with --code-only removes any prior baseline and writes none', async (t) => {
    const { projectRoot, graphJson, mockCli } = makeProject(t)
    const config = configFor(mockCli)
    assert.equal((await runGraphifyBuild(config, { mode: 'code', projectRoot })).ok, true)
    assert.ok(readGraphifyIndexMetadata(projectRoot, graphJson))

    const result = await runGraphifyBuild(config, { mode: 'full', projectRoot, flags: ['--code-only'] })
    assert.equal(result.ok, true, result.text)
    assert.equal(readGraphifyIndexMetadata(projectRoot, graphJson), null)
    assert.notEqual(checkGraphFreshness(resolvedProject(projectRoot, graphJson)).strategy, 'metadata')
  })
})
