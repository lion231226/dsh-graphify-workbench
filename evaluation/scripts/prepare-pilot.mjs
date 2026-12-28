#!/usr/bin/env node
/**
 * Prepare the isolated pilot environment for docs/EVALUATION.md.
 *
 * Creates, OUTSIDE the repository:
 *   <home-dir>/profiles/gwb-eval-c0..c3  DSH headless profiles (isolated DSH_HOME)
 *   <work-dir>/base, head                 git clones at the stale base and head refs
 *   <work-dir>/workspaces/c0..c3          per-condition workspaces (git clones + graphify-out)
 *   <work-dir>/prep.json                  refs, freshness states, hashes
 *
 * Requirements: `git`, `dsh`, the Graphify CLI (Graphify 0.9.133), and a v0.3.0
 * release tarball path (--tgz). Credentials for the DeepSeek account route are
 * read from the user's ~/.dsh/.credentials.yaml and copied into the isolated
 * DSH_HOME; they are never printed, copied into the repo, or committed.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolveDsh, runDshSync } from './dsh-command.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..')
const tasks = JSON.parse(fs.readFileSync(path.join(repoRoot, 'evaluation', 'pilot', 'tasks.json'), 'utf8'))

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}
const workDir = path.resolve(arg('work-dir', process.env.GWB_EVAL_WORK || path.join(os.tmpdir(), 'gwb-eval-work')))
const homeDir = path.resolve(arg('home-dir', process.env.GWB_EVAL_HOME || path.join(os.tmpdir(), 'gwb-eval-home')))
const tgz = arg('tgz', process.env.GWB_EVAL_TGZ || '')
const graphifyBin = arg('graphify', process.env.GRAPHIFY_BIN || 'graphify')
const dshBin = arg('dsh', process.env.DSH_BIN || 'dsh')
const headRef = arg('head-ref', tasks.headRef)
const baseRef = arg('base-ref', tasks.staleBaseRef)

if (!tgz || !fs.existsSync(tgz)) {
  console.error('prepare-pilot: --tgz <path to dsh-graphify-workbench-0.3.0.tgz> is required (or set GWB_EVAL_TGZ)')
  process.exit(2)
}

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, {
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
    ...options,
  })
  if (result.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} failed (${result.status}): ${(result.stderr || result.stdout || '').slice(-1200)}`)
  }
  return result.stdout || ''
}

const dshEnv = () => ({ ...process.env, DSH_HOME: homeDir })
const dshRunner = resolveDsh(dshBin)

fs.mkdirSync(workDir, { recursive: true })
fs.mkdirSync(homeDir, { recursive: true })

// --- credentials: copy into the isolated DSH_HOME only -------------------------
const realCreds = path.join(os.homedir(), '.dsh', '.credentials.yaml')
const evalCreds = path.join(homeDir, '.credentials.yaml')
if (fs.existsSync(realCreds)) {
  fs.copyFileSync(realCreds, evalCreds)
  console.log(`credentials copied to isolated DSH_HOME (${evalCreds})`)
} else {
  console.warn('WARN: ~/.dsh/.credentials.yaml not found; account provider may fail until credentials exist in DSH_HOME')
}

// --- profiles ------------------------------------------------------------------
const ACCOUNT_PATCH = [
  '# Evaluation profile (isolated DSH_HOME): account provider + graphify plugin.',
  '- id: credentials',
  '  disabled: false',
  '- id: authorization',
  '  disabled: false',
  '- id: deepseek-account',
  '  disabled: false',
  '- id: agent-default-model',
  '  config:',
  '    provider: deepseek-account',
  '    model: deepseek-flash',
  '',
].join('\n')

function graphifyPatch({ guardMode, autoIndexMode }) {
  return [
    '- id: dsh-graphify-workbench',
    '  config:',
    '    toolMode: full',
    '    enablePromptSection: true',
    '    autoDetect: true',
    '    guard:',
    `      mode: ${guardMode}`,
    '      nudgeCap: 3',
    '    freshness:',
    '      mode: warn',
    '    autoIndex:',
    `      mode: ${autoIndexMode}`,
    '    scope:',
    '      enabled: true',
    '    web:',
    '      enabled: false',
    '',
  ].join('\n')
}

const profilesDir = path.join(homeDir, 'profiles')
const CONDITION_PROFILES = {
  c0: { profile: 'gwb-eval-c0', guardMode: null, autoIndexMode: null },
  c1: { profile: 'gwb-eval-c1', guardMode: 'soft', autoIndexMode: 'off' },
  // autoIndex is frozen off in the agent-facing pilot so background builds
  // cannot change the graph or add files mid-run; graph state is prepared by
  // the harness (fresh vs stale) and verified before every run. Auto-indexing
  // itself is verified separately by the plugin tests and real-host record.
  c2: { profile: 'gwb-eval-c2', guardMode: 'soft', autoIndexMode: 'off' },
  c3: { profile: 'gwb-eval-c3', guardMode: 'strict', autoIndexMode: 'off' },
}

for (const [condition, def] of Object.entries(CONDITION_PROFILES)) {
  const dir = path.join(profilesDir, def.profile)
  const pkgPath = path.join(dir, 'package.json')
  if (!fs.existsSync(pkgPath)) {
    runDshSync(dshRunner, ['--profile', def.profile, '--from-default-profile', 'headless', '--dump-config'], { env: dshEnv() })
  }
  if (condition !== 'c0') {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
    if (!pkg.dependencies || !pkg.dependencies['dsh-graphify-workbench']) {
      runDshSync(dshRunner, ['plugin', '--profile', def.profile, 'add', tgz], { env: dshEnv() })
    }
  }
  const patch = condition === 'c0' ? ACCOUNT_PATCH : ACCOUNT_PATCH + graphifyPatch(def)
  fs.writeFileSync(path.join(dir, 'cordis.patch.yml'), patch, 'utf8')
  console.log(`profile ready: ${def.profile} (${condition})`)
}

// --- workspaces ----------------------------------------------------------------
function rmrf(target) {
  fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
}
function cloneAt(ref, dest) {
  rmrf(dest)
  run('git', ['clone', '-q', repoRoot, dest])
  run('git', ['-C', dest, 'checkout', '-q', ref])
  return run('git', ['-C', dest, 'rev-parse', 'HEAD']).trim()
}

const graphify = path.join(
  profilesDir,
  'gwb-eval-c2',
  'node_modules',
  'dsh-graphify-workbench',
  'lib',
  'freshness.js',
)
if (!fs.existsSync(graphify)) throw new Error(`plugin freshness module not found: ${graphify}`)
const freshness = await import(pathToFileURL(graphify).href)

function buildGraphAndMetadata(dir) {
  // Pass the absolute project root as the CLI argument, exactly as the plugin's
  // runGraphifyBuild does (graphify update <projectRoot>); a bare cwd run writes
  // a relative "." into graphify-out/.graphify_root, which would make the
  // project resolver treat graphify-out itself as the project root.
  run(graphifyBin, ['update', dir], { cwd: dir })
  const graphJson = path.join(dir, 'graphify-out', 'graph.json')
  if (!fs.existsSync(graphJson)) throw new Error(`graphify did not create ${graphJson}`)
  freshness.writeGraphifyIndexMetadata(dir, graphJson)
}
function freshnessOf(dir) {
  const graphJson = path.join(dir, 'graphify-out', 'graph.json')
  if (!fs.existsSync(graphJson)) return { hasGraph: false }
  const project = {
    projectRoot: dir,
    graphJsonPath: graphJson,
    graphDir: path.join(dir, 'graphify-out'),
    hasGraph: true,
  }
  const info = freshness.checkGraphFreshness(project)
  return {
    hasGraph: true,
    state: info.state,
    reason: info.reason,
    changedFilesCount: info.changedFilesCount,
    autoUpdateEligible: info.autoUpdateEligible,
    autoUpdateBlockReason: info.autoUpdateBlockReason,
  }
}

const baseDir = path.join(workDir, 'base')
const headDir = path.join(workDir, 'head')
const baseSha = cloneAt(baseRef, baseDir)
const headSha = cloneAt(headRef, headDir)
buildGraphAndMetadata(baseDir)
buildGraphAndMetadata(headDir)
console.log(`base ${baseRef} -> ${baseSha.slice(0, 7)}; head ${headRef} -> ${headSha.slice(0, 7)}`)

const wsRoot = path.join(workDir, 'workspaces')
rmrf(wsRoot)
fs.mkdirSync(wsRoot, { recursive: true })
const copy = (src, dest) => fs.cpSync(src, dest, { recursive: true, force: true, preserveTimestamps: true })
for (const condition of Object.keys(CONDITION_PROFILES)) {
  const dest = path.join(wsRoot, condition)
  copy(headDir, dest)
  if (condition === 'c0') {
    rmrf(path.join(dest, 'graphify-out'))
  } else if (condition === 'c1') {
    rmrf(path.join(dest, 'graphify-out'))
    copy(path.join(baseDir, 'graphify-out'), path.join(dest, 'graphify-out'))
  }
  if (condition !== 'c0') {
    // The root marker written by `graphify update <dir>` is absolute. Re-point
    // it at this condition's workspace so project resolution and freshness
    // checks see the workspace, not the template directory it was copied from.
    fs.writeFileSync(path.join(dest, 'graphify-out', '.graphify_root'), dest, 'utf8')
  }
}

const prep = {
  preparedAt: new Date().toISOString(),
  repo: repoRoot,
  repoHead: run('git', ['-C', repoRoot, 'rev-parse', 'HEAD']).trim(),
  baseRef,
  baseSha,
  headRef,
  headSha,
  tarball: tgz,
  tarballSha256: (await import('node:crypto')).createHash('sha256').update(fs.readFileSync(tgz)).digest('hex'),
  graphify: graphifyBin,
  conditions: {},
}
for (const [condition, def] of Object.entries(CONDITION_PROFILES)) {
  const dir = path.join(wsRoot, condition)
  prep.conditions[condition] = { ...def, workspace: dir, freshness: freshnessOf(dir) }
  console.log(`${condition}: ${JSON.stringify(prep.conditions[condition].freshness)}`)
}
fs.writeFileSync(path.join(workDir, 'prep.json'), JSON.stringify(prep, null, 2), 'utf8')
console.log(`wrote ${path.join(workDir, 'prep.json')}`)
console.log(`NOTE: ${homeDir} contains a copy of your credentials; it is outside the repo and should be deleted after the run.`)
