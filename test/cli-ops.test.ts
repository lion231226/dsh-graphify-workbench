import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Config } from '../src/config.ts'
import {
  ADVANCED_ACTIONS,
  EXPORT_FORMATS,
  LOOKUP_ACTIONS,
  PINNED_GRAPHIFY_VERSION,
  normalizeBuildFlags,
  planAdvanced,
  planAdvancedTokens,
  planAdvancedToolCall,
  planExportArgs,
  planGraphifyCliCommand,
  planLookup,
  resolveCliRuntime,
  runGraphifyBuild,
  runGraphifyCli,
  runGraphifyCliCommand,
  runGraphifyExport,
  tokenizeCliInput,
} from '../src/cli-ops.ts'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

after(() => {
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch {
      // Best-effort cleanup of temp dirs only.
    }
  }
})

// ---------------------------------------------------------------------------
// Fake CLI (Node script invoked through `cliCommand = process.execPath`)
// ---------------------------------------------------------------------------

interface FakeCliOptions {
  exitCode?: number
  stdout?: string
  stderr?: string
  delayMs?: number
}

interface FakeCli {
  dir: string
  scriptPath: string
  logPath: string
}

interface FakeCall {
  event: 'start' | 'end'
  argv: string[]
  cwd: string
}

function installFakeCli(options: FakeCliOptions = {}): FakeCli {
  const dir = makeTempDir('gf-cli-fake-')
  const logPath = path.join(dir, 'calls.jsonl')
  const scriptPath = path.join(dir, 'fake-graphify-cli.mjs')
  const cfg = {
    exitCode: options.exitCode ?? 0,
    stdout: options.stdout ?? '',
    stderr: options.stderr ?? '',
    delayMs: options.delayMs ?? 0,
  }
  const lines = [
    "import fs from 'node:fs'",
    `const cfg = ${JSON.stringify(cfg)}`,
    `const logPath = ${JSON.stringify(logPath)}`,
    "const argv = process.argv.slice(2)",
    "const record = (event) => fs.appendFileSync(logPath, JSON.stringify({ event, argv, cwd: process.cwd() }) + '\\n')",
    "record('start')",
    "const delay = Number(process.env.FAKE_CLI_DELAY_MS ?? cfg.delayMs ?? 0)",
    "const exitCode = Number(process.env.FAKE_CLI_EXIT_CODE ?? cfg.exitCode ?? 0)",
    "const stdout = process.env.FAKE_CLI_STDOUT ?? cfg.stdout ?? ''",
    "const stderr = process.env.FAKE_CLI_STDERR ?? cfg.stderr ?? ''",
    "const finish = () => { if (stdout) process.stdout.write(stdout); if (stderr) process.stderr.write(stderr); record('end'); process.exit(exitCode) }",
    "if (delay > 0) setTimeout(finish, delay); else finish()",
  ]
  fs.writeFileSync(scriptPath, lines.join('\n'), 'utf8')
  return { dir, scriptPath, logPath }
}

function readCalls(logPath: string): FakeCall[] {
  if (!fs.existsSync(logPath)) return []
  return fs
    .readFileSync(logPath, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as FakeCall)
}

function starts(logPath: string): FakeCall[] {
  return readCalls(logPath).filter((call) => call.event === 'start')
}

function makeConfig(fake: FakeCli, overrides: Record<string, unknown> = {}): Config {
  return Config({
    command: 'auto',
    cliCommand: process.execPath,
    cliArgs: [fake.scriptPath],
    timeoutMs: 15_000,
    ...overrides,
  })
}

function samePath(a: string, b: string): boolean {
  const left = path.resolve(a)
  const right = path.resolve(b)
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

function createFakeExecutable(dir: string, name: string): string {
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, name)
  fs.writeFileSync(file, '', 'utf8')
  return file
}

// ---------------------------------------------------------------------------
// Pure planners
// ---------------------------------------------------------------------------

describe('tokenizeCliInput', () => {
  it('keeps quoted phrases together and supports escapes', () => {
    const result = tokenizeCliInput('query "how does auth work" --dfs --budget=500 \'single quoted\'')
    assert.equal(result.ok, true)
    if (!result.ok) return
    assert.deepEqual(result.tokens, ['query', 'how does auth work', '--dfs', '--budget=500', 'single quoted'])
  })

  it('rejects unfinished quotes and preserves Windows-style backslashes', () => {
    const quote = tokenizeCliInput('query "unfinished')
    assert.equal(quote.ok, false)
    if (!quote.ok) assert.match(quote.error, /Unfinished quote/)
    const windowsPath = tokenizeCliInput('export callflow-html --output=C:\\work\\proj\\out.html "say \\"hi\\""')
    assert.equal(windowsPath.ok, true)
    if (windowsPath.ok) {
      assert.deepEqual(windowsPath.tokens, ['export', 'callflow-html', '--output=C:\\work\\proj\\out.html', 'say "hi"'])
    }
  })

  it('returns no tokens for blank input', () => {
    const result = tokenizeCliInput('   ')
    assert.equal(result.ok, true)
    if (result.ok) assert.deepEqual(result.tokens, [])
  })
})

describe('planGraphifyCliCommand: routing and build/update ownership', () => {
  const root = path.resolve('C:/work/proj')

  it('never handles build/update/extract and points to the host command', () => {
    for (const input of ['build', 'build full', 'update', 'extract']) {
      const plan = planGraphifyCliCommand(input, root)
      assert.equal(plan.ok, false, input)
      if (!plan.ok) {
        assert.match(plan.error, /handled by the host command/)
        assert.match(plan.error, /graphify_build/)
      }
    }
  })

  it('reports status/help/unknown subcommands clearly', () => {
    const status = planGraphifyCliCommand('status', root)
    assert.equal(status.ok, false)
    if (!status.ok) assert.match(status.error, /host command/)
    const help = planGraphifyCliCommand('help', root)
    assert.equal(help.ok, false)
    if (!help.ok) assert.match(help.error, /Graphify subcommands:/)
    const unknown = planGraphifyCliCommand('frobnicate', root)
    assert.equal(unknown.ok, false)
    if (!unknown.ok) assert.match(unknown.error, /Unknown \/graphify subcommand "frobnicate"/)
    const empty = planGraphifyCliCommand('  ', root)
    assert.equal(empty.ok, false)
  })

  it('accepts an optional leading /graphify token', () => {
    const plan = planGraphifyCliCommand('/graphify explain totalPrice --all', root)
    assert.equal(plan.ok, true)
    if (plan.ok) assert.deepEqual(plan.args, ['explain', 'totalPrice', '--all'])
  })
})

describe('planGraphifyCliCommand: export', () => {
  const root = path.resolve('C:/work/proj')

  it('builds export html flags', () => {
    const plan = planGraphifyCliCommand('export html --no-viz --node-limit 100 --graph graphify-out/graph.json', root)
    assert.equal(plan.ok, true)
    if (!plan.ok) return
    assert.deepEqual(plan.args, ['export', 'html', '--no-viz', '--node-limit', '100', '--graph', path.join(root, 'graphify-out', 'graph.json')])
    assert.equal(plan.cwd, root)
    assert.equal(plan.operation, 'export html')
  })

  it('builds export obsidian/callflow-html flags with project-contained paths', () => {
    const obsidian = planGraphifyCliCommand('export obsidian --dir=graphify-out/vault', root)
    assert.equal(obsidian.ok, true)
    if (obsidian.ok) {
      assert.deepEqual(obsidian.args, ['export', 'obsidian', '--dir', path.join(root, 'graphify-out', 'vault')])
    }
    const callflow = planGraphifyCliCommand('export callflow-html --output out/flow.html --lang zh-CN --max-sections 8 --max-diagram-nodes 12', root)
    assert.equal(callflow.ok, true)
    if (callflow.ok) {
      assert.deepEqual(callflow.args, [
        'export',
        'callflow-html',
        '--output',
        path.join(root, 'out', 'flow.html'),
        '--lang',
        'zh-CN',
        '--max-sections',
        '8',
        '--max-diagram-nodes',
        '12',
      ])
    }
  })

  it('rejects escapes, unknown flags, unknown formats and remote pushes', () => {
    const escape = planGraphifyCliCommand('export callflow-html --output ../escape.html', root)
    assert.equal(escape.ok, false)
    if (!escape.ok) assert.match(escape.error, /inside the project root/)

    const absEscape = planGraphifyCliCommand(`export callflow-html --output ${path.parse(root).root}escape.html`, root)
    assert.equal(absEscape.ok, false)

    const unknownFlag = planGraphifyCliCommand('export svg --no-viz', root)
    assert.equal(unknownFlag.ok, false)
    if (!unknownFlag.ok) assert.match(unknownFlag.error, /Unknown option "--no-viz"/)

    const badFormat = planGraphifyCliCommand('export pdf', root)
    assert.equal(badFormat.ok, false)
    if (!badFormat.ok) assert.match(badFormat.error, /Unsupported export format/)
    for (const format of EXPORT_FORMATS) {
      assert.equal(planGraphifyCliCommand(`export ${format}`, root).ok, true, format)
    }

    const push = planGraphifyCliCommand('export neo4j --push bolt://localhost:7687', root)
    assert.equal(push.ok, false)
    if (!push.ok) assert.match(push.error, /blocked|Unknown option/)

    const duplicate = planGraphifyCliCommand('export html --no-viz --no-viz', root)
    assert.equal(duplicate.ok, false)
    if (!duplicate.ok) assert.match(duplicate.error, /more than once/)

    const positional = planGraphifyCliCommand('export html extra', root)
    assert.equal(positional.ok, false)
  })
})

describe('planGraphifyCliCommand: query/path/explain/affected/god/lookup', () => {
  const root = path.resolve('C:/work/proj')

  it('parses query with flags and quoted questions', () => {
    const plan = planGraphifyCliCommand('query "how does auth work" --dfs --depth 3 --budget 500 --context call --seed Auth --no-tests', root)
    assert.equal(plan.ok, true)
    if (!plan.ok) return
    assert.deepEqual(plan.args, ['query', 'how does auth work', '--dfs', '--depth', '3', '--budget', '500', '--context', 'call', '--seed', 'Auth', '--no-tests'])
    assert.equal(plan.operation, 'query')
  })

  it('rejects malformed queries without leaking flags', () => {
    const bare = planGraphifyCliCommand('query how does auth work', root)
    assert.equal(bare.ok, false)
    if (!bare.ok) assert.match(bare.error, /wrap multi-word questions in quotes/)
    const badDepth = planGraphifyCliCommand('query "x" --depth 9', root)
    assert.equal(badDepth.ok, false)
    if (!badDepth.ok) assert.match(badDepth.error, /--depth/)
    const badBudget = planGraphifyCliCommand('query "x" --budget 10', root)
    assert.equal(badBudget.ok, false)
    const unknown = planGraphifyCliCommand('query "x" --yolo', root)
    assert.equal(unknown.ok, false)
    if (!unknown.ok) assert.match(unknown.error, /Unknown option "--yolo"/)
    const missing = planGraphifyCliCommand('query', root)
    assert.equal(missing.ok, false)
  })

  it('parses path/explain/affected/god', () => {
    const pathPlan = planGraphifyCliCommand('path "A" "B" --undirected', root)
    assert.equal(pathPlan.ok, true)
    if (pathPlan.ok) assert.deepEqual(pathPlan.args, ['path', 'A', 'B', '--undirected'])

    const conflict = planGraphifyCliCommand('path A B --directed --undirected', root)
    assert.equal(conflict.ok, false)

    const explain = planGraphifyCliCommand('explain totalPrice --all', root)
    assert.equal(explain.ok, true)
    if (explain.ok) assert.deepEqual(explain.args, ['explain', 'totalPrice', '--all'])

    const affected = planGraphifyCliCommand('affected totalPrice --depth 2 --relation calls --relation references', root)
    assert.equal(affected.ok, true)
    if (affected.ok) assert.deepEqual(affected.args, ['affected', 'totalPrice', '--depth', '2', '--relation', 'calls', '--relation', 'references'])

    const god = planGraphifyCliCommand('god --top 5 --json --exclude-hubs 90', root)
    assert.equal(god.ok, true)
    if (god.ok) assert.deepEqual(god.args, ['god-nodes', '--top', '5', '--json', '--exclude-hubs', '90'])
  })

  it('parses lookup and direct terse actions', () => {
    const callers = planGraphifyCliCommand('lookup callers totalPrice --depth 2', root)
    assert.equal(callers.ok, true)
    if (callers.ok) assert.deepEqual(callers.args, ['callers', 'totalPrice', '--depth', '2'])

    const chain = planGraphifyCliCommand('lookup chain login logout', root)
    assert.equal(chain.ok, true)
    if (chain.ok) assert.deepEqual(chain.args, ['chain', 'login', 'logout'])

    const direct = planGraphifyCliCommand('def totalPrice', root)
    assert.equal(direct.ok, true)
    if (direct.ok) assert.deepEqual(direct.args, ['def', 'totalPrice'])

    const missingTarget = planGraphifyCliCommand('lookup chain login', root)
    assert.equal(missingTarget.ok, false)
    if (!missingTarget.ok) assert.match(missingTarget.error, /chain/)
    const badAction = planGraphifyCliCommand('lookup frobnicate x', root)
    assert.equal(badAction.ok, false)
    for (const action of LOOKUP_ACTIONS) {
      assert.equal(planLookup(action, 'x', action === 'chain' ? 'y' : undefined).ok, true, action)
    }
  })

  it('rejects flag-shaped operands (no --graph injection)', () => {
    const plan = planGraphifyCliCommand('lookup def --graph=/etc/passwd', root)
    assert.equal(plan.ok, false)
    if (!plan.ok) assert.ok(plan.error.includes('Unknown option "--graph"'), plan.error)
  })
})

describe('planGraphifyCliCommand: tree/reflect/cluster/label/hook/prs/section/cycles', () => {
  const root = path.resolve('C:/work/proj')

  it('builds tree and reflect with contained output paths', () => {
    const tree = planGraphifyCliCommand('tree --output graphify-out/tree.html --max-children 50 --label "My Project"', root)
    assert.equal(tree.ok, true)
    if (tree.ok) {
      assert.deepEqual(tree.args, ['tree', '--output', path.join(root, 'graphify-out', 'tree.html'), '--max-children', '50', '--label', 'My Project'])
    }
    const escape = planGraphifyCliCommand('tree --output ../x.html', root)
    assert.equal(escape.ok, false)
    if (!escape.ok) assert.match(escape.error, /inside the project root/)

    const reflect = planGraphifyCliCommand('reflect --out graphify-out/lessons.md --if-stale --min-corroboration 3', root)
    assert.equal(reflect.ok, true)
    if (reflect.ok) {
      assert.deepEqual(reflect.args, ['reflect', '--out', path.join(root, 'graphify-out', 'lessons.md'), '--min-corroboration', '3', '--if-stale'])
    }
  })

  it('builds cluster/label/prs/section/cycles/hook', () => {
    const cluster = planGraphifyCliCommand('cluster --no-viz --no-label', root)
    assert.equal(cluster.ok, true)
    if (cluster.ok) assert.deepEqual(cluster.args, ['cluster-only', root, '--no-viz', '--no-label'])

    const label = planGraphifyCliCommand('label --missing-only --backend deepseek --batch-size 40', root)
    assert.equal(label.ok, true)
    if (label.ok) assert.deepEqual(label.args, ['label', root, '--missing-only', '--backend', 'deepseek', '--batch-size', '40'])

    const hook = planGraphifyCliCommand('hook status', root)
    assert.equal(hook.ok, true)
    if (hook.ok) assert.deepEqual(hook.args, ['hook', 'status'])
    assert.equal(planGraphifyCliCommand('hook install extra', root).ok, false)
    assert.equal(planGraphifyCliCommand('hook nope', root).ok, false)

    const prs = planGraphifyCliCommand('prs --base main --triage 42', root)
    assert.equal(prs.ok, true)
    if (prs.ok) assert.deepEqual(prs.args, ['prs', '--base', 'main', '--triage', '42'])

    const section = planGraphifyCliCommand('section "Auth Flow" --max-chars 500', root)
    assert.equal(section.ok, true)
    if (section.ok) assert.deepEqual(section.args, ['section', 'Auth Flow', '--max-chars', '500'])

    const cycles = planGraphifyCliCommand('cycles --json --max-length 4 --top 10', root)
    assert.equal(cycles.ok, true)
    if (cycles.ok) assert.deepEqual(cycles.args, ['cycles', '--max-length', '4', '--top', '10', '--json'])
  })
})

describe('planAdvanced and /graphify adv', () => {
  const root = path.resolve('C:/work/proj')

  it('plans save-result with validated fields', () => {
    const plan = planAdvancedTokens(
      ['save-result', '--question', 'Where is auth?', '--answer', 'In src/auth.ts.', '--type', 'query', '--outcome', 'useful', '--nodes', 'Auth', 'login', '--memory-dir', 'graphify-out/memory'],
      root
    )
    assert.equal(plan.ok, true)
    if (!plan.ok) return
    assert.deepEqual(plan.args, [
      'save-result',
      '--question',
      'Where is auth?',
      '--answer',
      'In src/auth.ts.',
      '--type',
      'query',
      '--outcome',
      'useful',
      '--nodes',
      'Auth',
      'login',
      '--memory-dir',
      path.join(root, 'graphify-out', 'memory'),
    ])
  })

  it('validates save-result requirements and enums', () => {
    const noAnswer = planAdvanced(root, { action: 'save-result', question: 'Q?' })
    assert.equal(noAnswer.ok, false)
    if (!noAnswer.ok) assert.match(noAnswer.error, /"answer"/)

    const badType = planAdvanced(root, { action: 'save-result', question: 'Q?', answer: 'A', type: 'nonsense' })
    assert.equal(badType.ok, false)
    const badOutcome = planAdvanced(root, { action: 'save-result', question: 'Q?', answer: 'A', outcome: 'meh' })
    assert.equal(badOutcome.ok, false)
    const orphanCorrection = planAdvanced(root, { action: 'save-result', question: 'Q?', answer: 'A', correction: 'fix' })
    assert.equal(orphanCorrection.ok, false)
    if (!orphanCorrection.ok) assert.match(orphanCorrection.error, /correction.*corrected/)

    const corrected = planAdvanced(root, { action: 'save-result', question: 'Q?', answer: 'A', outcome: 'corrected', correction: 'The right answer.' })
    assert.equal(corrected.ok, true)
    if (corrected.ok) {
      assert.ok(corrected.args.includes('--correction'))
      assert.ok(corrected.args.includes('The right answer.'))
    }

    const escapeMemory = planAdvanced(root, { action: 'save-result', question: 'Q?', answer: 'A', memoryDir: '../outside' })
    assert.equal(escapeMemory.ok, false)
    if (!escapeMemory.ok) assert.match(escapeMemory.error, /inside the project root/)
  })

  it('plans merge-graphs/global/clone/add-url with containment rules', () => {
    const merged = planAdvancedTokens(['merge-graphs', 'graphify-out/a.json', 'graphify-out/b.json', '--out', 'graphify-out/merged.json'], root)
    assert.equal(merged.ok, true)
    if (merged.ok) {
      assert.deepEqual(merged.args, [
        'merge-graphs',
        path.join(root, 'graphify-out', 'a.json'),
        path.join(root, 'graphify-out', 'b.json'),
        '--out',
        path.join(root, 'graphify-out', 'merged.json'),
      ])
    }
    assert.equal(planAdvancedTokens(['merge-graphs', 'graphify-out/a.json'], root).ok, false)
    const mergedEscape = planAdvancedTokens(['merge-graphs', 'graphify-out/a.json', '../outside/b.json'], root)
    assert.equal(mergedEscape.ok, false)
    if (!mergedEscape.ok) assert.match(mergedEscape.error, /inside the project root/)

    const globalAdd = planAdvancedTokens(['global', 'add', 'graphify-out/graph.json', '--as', 'my-repo'], root)
    assert.equal(globalAdd.ok, true)
    if (globalAdd.ok) assert.deepEqual(globalAdd.args, ['global', 'add', path.join(root, 'graphify-out', 'graph.json'), '--as', 'my-repo'])
    assert.equal(planAdvancedTokens(['global', 'list'], root).ok, true)
    assert.equal(planAdvancedTokens(['global', 'path'], root).ok, true)
    const globalRemove = planAdvancedTokens(['global', 'remove', 'my-repo'], root)
    assert.equal(globalRemove.ok, true)
    if (globalRemove.ok) assert.deepEqual(globalRemove.args, ['global', 'remove', 'my-repo'])

    const cloneDefault = planAdvancedTokens(['clone-repo', 'https://github.com/owner/repo', '--branch', 'main'], root)
    assert.equal(cloneDefault.ok, true)
    if (cloneDefault.ok) assert.deepEqual(cloneDefault.args, ['clone', 'https://github.com/owner/repo', '--branch', 'main'])

    const cloneInside = planAdvancedTokens(['clone-repo', 'https://github.com/owner/repo', '--out', 'vendor/repo'], root)
    assert.equal(cloneInside.ok, true)
    if (cloneInside.ok) {
      assert.deepEqual(cloneInside.args, ['clone', 'https://github.com/owner/repo', '--out', path.join(root, 'vendor', 'repo')])
    }

    const cloneOutside = planAdvancedTokens(['clone-repo', 'https://github.com/owner/repo', '--out', '../repo'], root)
    assert.equal(cloneOutside.ok, false)
    if (!cloneOutside.ok) assert.match(cloneOutside.error, /inside the project root/)

    const cloneBadUrl = planAdvancedTokens(['clone-repo', 'https://gitlab.com/owner/repo'], root)
    assert.equal(cloneBadUrl.ok, false)
    if (!cloneBadUrl.ok) assert.match(cloneBadUrl.error, /github\.com/)
    assert.equal(planAdvancedTokens(['clone-repo', 'file:///etc/passwd'], root).ok, false)
    assert.equal(planAdvancedTokens(['clone-repo', 'https://github.com/owner/repo', '--branch', '--upload-pack=evil'], root).ok, false)

    const addUrl = planAdvancedTokens(['add-url', 'https://example.com/docs/article', '--author', 'Ada', '--dir', 'raw'], root)
    assert.equal(addUrl.ok, true)
    if (addUrl.ok) {
      assert.deepEqual(addUrl.args, ['add', 'https://example.com/docs/article', '--author', 'Ada', '--dir', path.join(root, 'raw')])
    }
    assert.equal(planAdvancedTokens(['add-url', 'file:///etc/passwd'], root).ok, false)
    assert.equal(planAdvancedTokens(['add-url', 'javascript:alert(1)'], root).ok, false)
  })

  it('plans provider actions with validation', () => {
    assert.deepEqual(planAdvancedTokens(['provider', 'list'], root).args, ['provider', 'list'])
    const show = planAdvancedTokens(['provider', 'show', 'my-provider'], root)
    assert.equal(show.ok, true)
    if (show.ok) assert.deepEqual(show.args, ['provider', 'show', 'my-provider'])

    const add = planAdvancedTokens(
      ['provider', 'add', 'my-provider', '--base-url', 'https://api.example.com/v1', '--default-model', 'model-x', '--env-key', 'MY_PROVIDER_API_KEY', '--pricing-input', '0.5', '--pricing-output', '1.5'],
      root
    )
    assert.equal(add.ok, true)
    if (add.ok) {
      assert.deepEqual(add.args, [
        'provider',
        'add',
        'my-provider',
        '--base-url',
        'https://api.example.com/v1',
        '--default-model',
        'model-x',
        '--env-key',
        'MY_PROVIDER_API_KEY',
        '--pricing-input',
        '0.5',
        '--pricing-output',
        '1.5',
      ])
    }
    const badEnv = planAdvanced(root, { action: 'provider-add', provider: 'x', baseUrl: 'https://api.example.com/v1', defaultModel: 'm', envKey: 'not an env key' })
    assert.equal(badEnv.ok, false)
    const badUrl = planAdvanced(root, { action: 'provider-add', provider: 'x', baseUrl: 'ftp://example.com', defaultModel: 'm', envKey: 'MY_KEY' })
    assert.equal(badUrl.ok, false)
    const badProvider = planAdvanced(root, { action: 'provider-add', provider: '../evil', baseUrl: 'https://api.example.com/v1', defaultModel: 'm', envKey: 'MY_KEY' })
    assert.equal(badProvider.ok, false)
    assert.equal(planAdvancedTokens(['provider', 'remove', 'my-provider'], root).ok, true)
  })

  it('plans tree/diagnose/prs/cycles/section/benchmark/check-update/hooks', () => {
    const tree = planAdvanced(root, { action: 'tree', out: 'graphify-out/custom-tree.html', maxChildren: 100, topKEdges: 5, label: 'Demo' })
    assert.equal(tree.ok, true)
    if (tree.ok) assert.deepEqual(tree.args, ['tree', '--output', path.join(root, 'graphify-out', 'custom-tree.html'), '--max-children', '100', '--top-k-edges', '5', '--label', 'Demo'])

    const diag = planAdvanced(root, { action: 'diagnose', json: true, maxExamples: 3 })
    assert.equal(diag.ok, true)
    if (diag.ok) assert.deepEqual(diag.args, ['diagnose', 'multigraph', '--json', '--max-examples', '3'])
    const diagTokens = planAdvancedTokens(['diagnose', 'multigraph', '--json', '--max-examples', '3'], root)
    assert.equal(diagTokens.ok, true)
    if (diagTokens.ok) assert.deepEqual(diagTokens.args, ['diagnose', 'multigraph', '--json', '--max-examples', '3'])
    const diagTokensNoSub = planAdvancedTokens(['diagnose', '--json'], root)
    assert.equal(diagTokensNoSub.ok, true)
    if (diagTokensNoSub.ok) assert.deepEqual(diagTokensNoSub.args, ['diagnose', 'multigraph', '--json'])
    const diagConflict = planAdvanced(root, { action: 'diagnose', directed: true, undirected: true })
    assert.equal(diagConflict.ok, false)

    const prs = planAdvanced(root, { action: 'prs', base: 'main', repo: 'owner/repo', triage: true, pr: 42 })
    assert.equal(prs.ok, true)
    if (prs.ok) assert.deepEqual(prs.args, ['prs', '--base', 'main', '--repo', 'owner/repo', '--triage', '42'])
    assert.equal(planAdvanced(root, { action: 'prs', repo: 'not a repo' }).ok, false)

    const cycles = planAdvanced(root, { action: 'cycles', maxLength: 4, top: 10, json: true })
    assert.equal(cycles.ok, true)
    if (cycles.ok) assert.deepEqual(cycles.args, ['cycles', '--max-length', '4', '--top', '10', '--json'])

    const section = planAdvanced(root, { action: 'section', section: 'Auth Flow', maxChars: 500 })
    assert.equal(section.ok, true)
    if (section.ok) assert.deepEqual(section.args, ['section', 'Auth Flow', '--max-chars', '500'])

    assert.deepEqual(planAdvancedTokens(['benchmark'], root).args, ['benchmark'])
    const benchmark = planAdvancedTokens(['benchmark', 'graphify-out/graph.json'], root)
    assert.equal(benchmark.ok, true)
    if (benchmark.ok) assert.deepEqual(benchmark.args, ['benchmark', path.join(root, 'graphify-out', 'graph.json')])

    const check = planAdvancedTokens(['check-update'], root)
    assert.equal(check.ok, true)
    if (check.ok) assert.deepEqual(check.args, ['check-update', root])

    for (const [sub, action] of [
      ['status', 'hook-status'],
      ['install', 'hook-install'],
      ['uninstall', 'hook-uninstall'],
    ] as const) {
      const hook = planAdvancedTokens(['hook', sub], root)
      assert.equal(hook.ok, true, sub)
      if (hook.ok) assert.deepEqual(hook.args, ['hook', sub])
      assert.equal(planAdvanced(root, { action }).ok, true)
    }
  })

  it('rejects unknown actions, unknown flags, stray positionals and extra option values', () => {
    const unknown = planAdvancedTokens(['not-an-action'], root)
    assert.equal(unknown.ok, false)
    if (!unknown.ok) assert.match(unknown.error, /Unknown advanced action/)
    assert.equal(planAdvanced(root, { action: 'not-an-action' }).ok, false)

    const unknownFlag = planAdvancedTokens(['tree', '--evil', 'x'], root)
    assert.equal(unknownFlag.ok, false)
    if (!unknownFlag.ok) assert.match(unknownFlag.error, /Unknown option "--evil"/)
    assert.equal(planAdvancedTokens(['global', 'list', 'extra'], root).ok, false)

    // Aliases map to the canonical actions.
    assert.equal(planAdvancedTokens(['cluster-only', '--no-viz'], root).ok, true)
    const clone = planAdvancedTokens(['clone', 'https://github.com/owner/repo'], root)
    assert.equal(clone.ok, true)
    if (clone.ok) assert.equal(clone.args[0], 'clone')
    const add = planAdvancedTokens(['add', 'https://example.com/a'], root)
    assert.equal(add.ok, true)
    if (add.ok) assert.equal(add.args[0], 'add')

    // Every action in the public enum is plannable with minimal required input.
    assert.ok(ADVANCED_ACTIONS.includes('save-result'))
    assert.ok(ADVANCED_ACTIONS.includes('provider-list'))
  })
})

describe('planAdvancedToolCall (structured graphify_advanced arguments)', () => {
  const root = path.resolve('C:/work/proj')

  it('maps snake_case fields and validates types', () => {
    const plan = planAdvancedToolCall(root, {
      action: 'save-result',
      question: 'Where is auth?',
      answer: 'In src/auth.ts.',
      type: 'query',
      outcome: 'useful',
      nodes: ['Auth', 'login'],
      memory_dir: 'graphify-out/memory',
    })
    assert.equal(plan.ok, true)
    if (plan.ok) {
      assert.ok(plan.args.includes('--question'))
      assert.ok(plan.args.includes('Where is auth?'))
      assert.ok(plan.args.includes('--nodes'))
      assert.ok(plan.args.includes('--memory-dir'))
      assert.ok(plan.args.includes(path.join(root, 'graphify-out', 'memory')))
    }

    const wrongType = planAdvancedToolCall(root, { action: 'save-result', question: 42, answer: 'A' })
    assert.equal(wrongType.ok, false)
    if (!wrongType.ok) assert.match(wrongType.error, /"question" must be a string/)
    const wrongBool = planAdvancedToolCall(root, { action: 'diagnose', json: 'yes' })
    assert.equal(wrongBool.ok, false)
    const wrongArray = planAdvancedToolCall(root, { action: 'save-result', nodes: 'A', question: 'Q', answer: 'A' })
    assert.equal(wrongArray.ok, false)
    if (!wrongArray.ok) assert.match(wrongArray.error, /array of strings/)

    const misplaced = planAdvancedToolCall(root, { action: 'tree', question: 'Q' })
    assert.equal(misplaced.ok, false)
    if (!misplaced.ok) assert.match(misplaced.error, /not valid for action "tree"/)

    const missingAction = planAdvancedToolCall(root, {})
    assert.equal(missingAction.ok, false)
    if (!missingAction.ok) assert.match(missingAction.error, /"action" is required/)
    assert.equal(planAdvancedToolCall(root, { action: 'bogus' }).ok, false)

    const merge = planAdvancedToolCall(root, { action: 'merge-graphs', graphs: ['graphify-out/a.json', 'graphify-out/b.json'], out: 'graphify-out/merged.json' })
    assert.equal(merge.ok, true)
    if (merge.ok) assert.equal(merge.args[0], 'merge-graphs')
    const mergeEscape = planAdvancedToolCall(root, { action: 'merge-graphs', graphs: ['graphify-out/a.json', '../../etc/passwd'] })
    assert.equal(mergeEscape.ok, false)
    if (!mergeEscape.ok) assert.match(mergeEscape.error, /inside the project root/)

    const clone = planAdvancedToolCall(root, { action: 'clone-repo', url: 'https://github.com/owner/repo' })
    assert.equal(clone.ok, true)
    if (clone.ok) assert.deepEqual(clone.args, ['clone', 'https://github.com/owner/repo'])
    const cloneEscape = planAdvancedToolCall(root, { action: 'clone-repo', url: 'https://github.com/owner/repo', out: '../elsewhere' })
    assert.equal(cloneEscape.ok, false)

    const providerAdd = planAdvancedToolCall(root, {
      action: 'provider-add',
      provider: 'custom-one',
      base_url: 'http://localhost:8080/v1',
      default_model: 'local-model',
      env_key: 'LOCAL_API_KEY',
      pricing_input: 0,
      pricing_output: 0,
    })
    assert.equal(providerAdd.ok, true)
    if (providerAdd.ok) assert.equal(providerAdd.args[0], 'provider')

    const globalAdd = planAdvancedToolCall(root, { action: 'global-add', graph: 'graphify-out/graph.json', tag: 'repo-a' })
    assert.equal(globalAdd.ok, true)
    if (globalAdd.ok) assert.deepEqual(globalAdd.args, ['global', 'add', path.join(root, 'graphify-out', 'graph.json'), '--as', 'repo-a'])

    const globalList = planAdvancedToolCall(root, { action: 'global-list' })
    assert.equal(globalList.ok, true)
    if (globalList.ok) assert.deepEqual(globalList.args, ['global', 'list'])
  })
})

describe('build and export flag allowlists', () => {
  it('normalizes build flags per mode and rejects everything else', () => {
    const code = normalizeBuildFlags('code', ['--force', '--no-cluster'])
    assert.equal(code.ok, true)
    if (code.ok) assert.deepEqual(code.tokens, ['--force', '--no-cluster'])
    const update = normalizeBuildFlags('update', [])
    assert.equal(update.ok, true)
    if (update.ok) assert.deepEqual(update.tokens, [])

    const full = normalizeBuildFlags('full', ['--mode=deep', '--backend=deepseek', '--model=deepseek-chat', '--max-workers=4', '--token-budget=20000', '--max-concurrency=2', '--api-timeout=120', '--code-only', '--force'])
    assert.equal(full.ok, true)
    if (full.ok) {
      assert.deepEqual(full.tokens, ['--mode', 'deep', '--backend', 'deepseek', '--model', 'deepseek-chat', '--max-workers', '4', '--token-budget', '20000', '--max-concurrency', '2', '--api-timeout', '120', '--code-only', '--force'])
    }

    for (const bad of [['--no-viz'], ['--code-only'], ['--backend=deepseek'], ['--out=/tmp/x']]) {
      assert.equal(normalizeBuildFlags('code', bad).ok, false, bad.join(' '))
    }
    assert.equal(normalizeBuildFlags('update', ['--force=1']).ok, false)
    assert.equal(normalizeBuildFlags('full', ['--no-viz']).ok, false)
    assert.equal(normalizeBuildFlags('full', ['--backend']).ok, false)
    assert.equal(normalizeBuildFlags('full', ['--backend=bad backend']).ok, false)
    assert.equal(normalizeBuildFlags('full', ['--mode=shallow']).ok, false)
    assert.equal(normalizeBuildFlags('full', ['--max-workers=0']).ok, false)
    assert.equal(normalizeBuildFlags('full', ['--max-workers=99999']).ok, false)
    assert.equal(normalizeBuildFlags('full', ['--out=/tmp/x']).ok, false)
    assert.equal(normalizeBuildFlags('full', ['--api-timeout=abc']).ok, false)
    assert.equal(normalizeBuildFlags('full', ['--global']).ok, false)
    assert.equal(normalizeBuildFlags('full', 'not-an-array' as unknown as string[]).ok, false)
    assert.equal(normalizeBuildFlags('nonsense' as never, []).ok, false)
  })

  it('plans export flags with containment and per-format allowlists', () => {
    const root = path.resolve('C:/work/proj')
    const html = planExportArgs(root, 'html', ['--no-viz', '--no-hulls', '--node-limit=100'])
    assert.equal(html.ok, true)
    if (html.ok) assert.deepEqual(html.args, ['export', 'html', '--no-viz', '--no-hulls', '--node-limit', '100'])

    const graph = planExportArgs(root, 'graphml', ['--graph=graphify-out/graph.json'])
    assert.equal(graph.ok, true)
    if (graph.ok) assert.deepEqual(graph.args, ['export', 'graphml', '--graph', path.join(root, 'graphify-out', 'graph.json')])

    const escape = planExportArgs(root, 'callflow-html', ['--output=../evil.html'])
    assert.equal(escape.ok, false)
    if (!escape.ok) assert.match(escape.error, /inside the project root/)

    const wrongFormat = planExportArgs(root, 'html', ['--output=graphify-out/x.html'])
    assert.equal(wrongFormat.ok, false)
    if (!wrongFormat.ok) assert.match(wrongFormat.error, /not allowed for graphify export html/)

    for (const flag of ['--push=bolt://x', '--user=neo4j', '--password=secret']) {
      const blocked = planExportArgs(root, 'neo4j', [flag])
      assert.equal(blocked.ok, false, flag)
      if (!blocked.ok) assert.match(blocked.error, /blocked/)
    }
    assert.equal(planExportArgs(root, 'neo4j', ['--push', 'bolt://x']).ok, false)
    assert.equal(planExportArgs(root, 'html', ['--no-viz=1']).ok, false)
    assert.equal(planExportArgs(root, 'html', ['--no-viz', '--no-viz']).ok, false)
    assert.equal(planExportArgs(root, 'html', ['--node-limit=abc']).ok, false)
    assert.equal(planExportArgs(root, 'callflow-html', ['--lang=../../x']).ok, false)
    assert.equal(planExportArgs(root, 'callflow-html', ['--lang=en']).ok, true)
    assert.equal(planExportArgs(root, 'obsidian', ['--dir=outside']).ok, true)
    assert.equal(planExportArgs(root, 'obsidian', ['--dir=../outside']).ok, false)
    assert.equal(planExportArgs(root, 'svg', ['positional']).ok, false)
    assert.equal(planExportArgs(root, 'pdf', []).ok, false)
    assert.equal(planExportArgs(root, 'html', 'not-an-array' as unknown as string[]).ok, false)
    assert.equal(planExportArgs(root, 'html', ['--no-viz; rm -rf /']).ok, false)
    assert.equal(planExportArgs(root, 'html', ['--no-viz\n--evil']).ok, false)
  })

  it('plans lookup strictly', () => {
    assert.deepEqual(planLookup('def', 'totalPrice'), { ok: true, args: ['def', 'totalPrice'] })
    assert.deepEqual(planLookup('chain', 'a', 'b'), { ok: true, args: ['chain', 'a', 'b'] })
    assert.deepEqual(planLookup('callers', 'x', undefined, 2), { ok: true, args: ['callers', 'x', '--depth', '2'] })

    assert.equal(planLookup('chain', 'a').ok, false)
    assert.equal(planLookup('def', 'a', 'b').ok, false)
    assert.equal(planLookup('def', 'a', undefined, 2).ok, false)
    assert.equal(planLookup('callers', 'a', undefined, 99).ok, false)
    assert.equal(planLookup('callers', 'a', undefined, 1.5).ok, false)
    assert.equal(planLookup('nope', 'a').ok, false)
    assert.equal(planLookup('def', '').ok, false)
    assert.equal(planLookup('def', '--graph=/etc/passwd').ok, false)
    assert.equal(planLookup('def', 'line1\nline2').ok, false)
  })
})

describe('resolveCliRuntime', () => {
  const exe = process.platform === 'win32' ? 'graphify.exe' : 'graphify'
  const uvExe = process.platform === 'win32' ? 'uv.exe' : 'uv'
  const platform = process.platform

  it('prefers configured cliCommand/cliArgs', () => {
    const dir = makeTempDir('gf-rt-custom-')
    const bin = makeTempDir('gf-rt-bin-')
    createFakeExecutable(bin, exe)
    const custom = createFakeExecutable(dir, process.platform === 'win32' ? 'graphify-custom.exe' : 'graphify-custom')
    const config = Config({ command: 'auto', cliCommand: custom, cliArgs: ['--pre'] })
    const runtime = resolveCliRuntime(config, { env: { PATH: bin }, platform, homeDir: makeTempDir('gf-rt-home-') })
    assert.equal(runtime.available, true)
    assert.equal(runtime.source, 'custom')
    assert.equal(runtime.command, custom)
    assert.deepEqual(runtime.args, ['--pre'])
  })

  it('reports a missing configured cliCommand with remediation', () => {
    const dir = makeTempDir('gf-rt-missing-')
    const missing = path.join(dir, 'does-not-exist-graphify.exe')
    const config = Config({ command: 'auto', cliCommand: missing })
    const runtime = resolveCliRuntime(config, { env: { PATH: '' }, platform, homeDir: makeTempDir('gf-rt-home-') })
    assert.equal(runtime.available, false)
    assert.match(runtime.reason ?? '', /does not exist/)
    assert.ok((runtime.remediation ?? '').includes(`uv tool install 'graphifyy[mcp]==${PINNED_GRAPHIFY_VERSION}'`))
    assert.match(runtime.remediation ?? '', /cliCommand/)
  })

  it('finds graphify on PATH', () => {
    const bin = makeTempDir('gf-rt-path-')
    const installed = createFakeExecutable(bin, exe)
    const config = Config({ command: 'auto' })
    const runtime = resolveCliRuntime(config, { env: { PATH: bin }, platform, homeDir: makeTempDir('gf-rt-home-') })
    assert.equal(runtime.available, true)
    assert.equal(runtime.source, 'installed')
    assert.equal(runtime.command, installed)
    assert.deepEqual(runtime.args, [])
  })

  it('finds graphify in ~/.local/bin even when it is not on PATH', () => {
    const home = makeTempDir('gf-rt-home-')
    const localBin = path.join(home, '.local', 'bin')
    const installed = createFakeExecutable(localBin, exe)
    const config = Config({ command: 'auto' })
    const runtime = resolveCliRuntime(config, { env: { PATH: '' }, platform, homeDir: home })
    assert.equal(runtime.available, true)
    assert.equal(runtime.source, 'installed')
    assert.equal(runtime.command, installed)
  })

  it('falls back to uv run --with graphifyy==<version> graphify', () => {
    const uvDir = makeTempDir('gf-rt-uv-')
    const uv = createFakeExecutable(uvDir, uvExe)
    const config = Config({ command: 'auto' })
    const runtime = resolveCliRuntime(config, { env: { PATH: uvDir }, platform, homeDir: makeTempDir('gf-rt-home-') })
    assert.equal(runtime.available, true)
    assert.equal(runtime.source, 'uv')
    assert.equal(runtime.command, uv)
    assert.deepEqual(runtime.args, ['run', '--with', `graphifyy==${PINNED_GRAPHIFY_VERSION}`, 'graphify'])

    const pinned = Config({ command: 'auto', graphifyVersion: '0.9.200' })
    const pinnedRuntime = resolveCliRuntime(pinned, { env: { PATH: uvDir }, platform, homeDir: makeTempDir('gf-rt-home-') })
    assert.equal(pinnedRuntime.available, true)
    assert.deepEqual(pinnedRuntime.args, ['run', '--with', 'graphifyy==0.9.200', 'graphify'])
  })

  it('returns actionable remediation when nothing is installed', () => {
    const config = Config({ command: 'auto' })
    const runtime = resolveCliRuntime(config, { env: { PATH: '' }, platform, homeDir: makeTempDir('gf-rt-home-') })
    assert.equal(runtime.available, false)
    assert.match(runtime.reason ?? '', /not installed/)
    assert.ok((runtime.remediation ?? '').includes(`uv tool install 'graphifyy[mcp]==${PINNED_GRAPHIFY_VERSION}'`))
    assert.equal(PINNED_GRAPHIFY_VERSION, '0.9.133')
  })
})

// ---------------------------------------------------------------------------
// Runtime execution (fake CLI via Node script; no real graphify calls)
// ---------------------------------------------------------------------------

describe('runGraphifyCli (fake CLI child process)', () => {
  it('spawns without a shell, forwards argv verbatim and returns stdout', async () => {
    const fake = installFakeCli({ stdout: 'hello-output' })
    const likeDir = makeTempDir('gf-proj-')
    const config = makeConfig(fake)
    const result = await runGraphifyCli(config, { operation: 'probe', args: ['alpha', 'beta gamma', 'semi;colon $(echo nope)'], cwd: likeDir })
    assert.equal(result.ok, true)
    assert.equal(result.exitCode, 0)
    assert.match(result.text, /hello-output/)
    const calls = starts(fake.logPath)
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].argv, ['alpha', 'beta gamma', 'semi;colon $(echo nope)'])
    assert.ok(samePath(calls[0].cwd, likeDir))
  })

  it('returns non-zero exits as structured failures without throwing', async () => {
    const fake = installFakeCli({ exitCode: 3, stdout: 'partial out', stderr: 'boom error' })
    const dir = makeTempDir('gf-proj-')
    const result = await runGraphifyCli(makeConfig(fake), { operation: 'probe', args: [], cwd: dir })
    assert.equal(result.ok, false)
    assert.equal(result.exitCode, 3)
    assert.match(result.text, /partial out/)
    assert.match(result.text, /boom error/)
    assert.match(result.text, /\[Graphify probe failed: exit code 3\]/)
  })

  it('kills a timed-out child and reports ok=false with exitCode null', async () => {
    const fake = installFakeCli({ delayMs: 6000 })
    const dir = makeTempDir('gf-proj-')
    const startedAt = Date.now()
    const result = await runGraphifyCli(makeConfig(fake), { operation: 'slow', args: [], cwd: dir, timeoutMs: 250 })
    const elapsed = Date.now() - startedAt
    assert.equal(result.ok, false)
    assert.equal(result.exitCode, null)
    assert.match(result.text, /timed out after 250 ms/)
    assert.ok(elapsed < 5000, `timed-out child should be killed promptly; took ${elapsed}ms`)
  })

  it('treats timeoutMs 0 as no timeout instead of falling back to the short config timeout', async () => {
    const fake = installFakeCli({ delayMs: 300 })
    const dir = makeTempDir('gf-proj-')
    const result = await runGraphifyCli(makeConfig(fake, { timeoutMs: 80 }), {
      operation: 'long-running-build',
      args: [],
      cwd: dir,
      timeoutMs: 0,
    })
    assert.equal(result.ok, true)
    assert.equal(result.exitCode, 0)
    assert.doesNotMatch(result.text, /timed out/)
    assert.equal(starts(fake.logPath).length, 1)
  })

  it('kills the child on abort and skips spawning for a pre-aborted signal', async () => {
    const fake = installFakeCli({ delayMs: 6000 })
    const dir = makeTempDir('gf-proj-')
    const controller = new AbortController()
    const pending = runGraphifyCli(makeConfig(fake), { operation: 'abort-me', args: [], cwd: dir, signal: controller.signal })
    await new Promise((resolve) => setTimeout(resolve, 200))
    controller.abort()
    const result = await pending
    assert.equal(result.ok, false)
    assert.equal(result.exitCode, null)
    assert.match(result.text, /cancelled/)

    const preAborted = new AbortController()
    preAborted.abort()
    const skipped = await runGraphifyCli(makeConfig(fake), { operation: 'pre-aborted', args: ['never'], cwd: dir, signal: preAborted.signal })
    assert.equal(skipped.ok, false)
    assert.match(skipped.text, /cancelled before starting/)
    const calls = starts(fake.logPath)
    assert.equal(calls.length, 1, 'pre-aborted call must not spawn a child')
    assert.deepEqual(calls[0].argv, [])
  })

  it('serializes concurrent runs for the same canonical project root', async () => {
    const fake = installFakeCli({ delayMs: 120 })
    const dir = makeTempDir('gf-proj-')
    const config = makeConfig(fake)
    const [first, second] = await Promise.all([
      runGraphifyCli(config, { operation: 'one', args: ['one'], cwd: dir }),
      runGraphifyCli(config, { operation: 'two', args: ['two'], cwd: dir }),
    ])
    assert.equal(first.ok, true)
    assert.equal(second.ok, true)
    const events = readCalls(fake.logPath).map((call) => `${call.event}:${call.argv[0]}`)
    assert.deepEqual(events, ['start:one', 'end:one', 'start:two', 'end:two'])
  })

  it('reports a missing project directory and missing runtime without throwing', async () => {
    const fake = installFakeCli()
    const missingDir = path.join(makeTempDir('gf-proj-'), 'nope')
    const missingCwd = await runGraphifyCli(makeConfig(fake), { operation: 'probe', args: [], cwd: missingDir })
    assert.equal(missingCwd.ok, false)
    assert.match(missingCwd.text, /project directory does not exist/)
    assert.equal(starts(fake.logPath).length, 0)

    const dir = makeTempDir('gf-proj-')
    const missingCliDir = makeTempDir('gf-missing-cli-')
    const missingRuntime = await runGraphifyCli(
      Config({ command: 'auto', cliCommand: path.join(missingCliDir, 'no-such-graphify.exe') }),
      { operation: 'probe', args: [], cwd: dir }
    )
    assert.equal(missingRuntime.ok, false)
    assert.equal(missingRuntime.exitCode, null)
    assert.match(missingRuntime.text, /does not exist/)
    assert.ok(missingRuntime.text.includes(`uv tool install 'graphifyy[mcp]==${PINNED_GRAPHIFY_VERSION}'`))
  })

  it('wraps spawn ENOENT for a bare missing command with remediation', async () => {
    const dir = makeTempDir('gf-proj-')
    const result = await runGraphifyCli(
      Config({ command: 'auto', cliCommand: 'graphify-definitely-not-installed-xyz-987' }),
      { operation: 'probe', args: [], cwd: dir }
    )
    assert.equal(result.ok, false)
    assert.equal(result.exitCode, null)
    assert.match(result.text, /failed to start/)
    assert.ok(result.text.includes(`uv tool install 'graphifyy[mcp]==${PINNED_GRAPHIFY_VERSION}'`))
  })

  it('rejects non-string or NUL arguments before spawning', async () => {
    const fake = installFakeCli()
    const dir = makeTempDir('gf-proj-')
    const config = makeConfig(fake)
    const bad = await runGraphifyCli(config, { operation: 'probe', args: ['ok', 42 as unknown as string], cwd: dir })
    assert.equal(bad.ok, false)
    const nul = await runGraphifyCli(config, { operation: 'probe', args: ['a\0b'], cwd: dir })
    assert.equal(nul.ok, false)
    assert.equal(starts(fake.logPath).length, 0)
  })
})

describe('runGraphifyBuild / runGraphifyExport / runGraphifyCliCommand (fake CLI)', () => {
  it('maps build modes to update/extract and forwards allowlisted flags', async () => {
    const fake = installFakeCli({ stdout: 'did-the-work' })
    const dir = makeTempDir('gf-proj-')
    const config = makeConfig(fake)

    const code = await runGraphifyBuild(config, { mode: 'code', projectRoot: dir, flags: ['--force', '--no-cluster'] })
    assert.equal(code.ok, true, code.text)
    assert.match(code.text, /did-the-work/)

    const update = await runGraphifyBuild(config, { mode: 'update', projectRoot: dir })
    assert.equal(update.ok, true)

    const full = await runGraphifyBuild(config, { mode: 'full', projectRoot: dir, flags: ['--backend=deepseek', '--max-workers=4', '--code-only'] })
    assert.equal(full.ok, true)

    const calls = starts(fake.logPath).map((call) => call.argv)
    assert.deepEqual(calls, [
      ['update', dir, '--force', '--no-cluster'],
      ['update', dir],
      ['extract', dir, '--backend', 'deepseek', '--max-workers', '4', '--code-only'],
    ])
    assert.ok(samePath(starts(fake.logPath)[0].cwd, dir))
  })

  it('rejects disallowed build flags without spawning', async () => {
    const fake = installFakeCli()
    const dir = makeTempDir('gf-proj-')
    const config = makeConfig(fake)
    const badCode = await runGraphifyBuild(config, { mode: 'code', projectRoot: dir, flags: ['--no-viz'] })
    assert.equal(badCode.ok, false)
    assert.match(badCode.text, /not allowed for graphify update/)
    const badFull = await runGraphifyBuild(config, { mode: 'full', projectRoot: dir, flags: ['--out=/tmp/escape'] })
    assert.equal(badFull.ok, false)
    assert.match(badFull.text, /not allowed for graphify extract/)
    assert.equal(starts(fake.logPath).length, 0)
    assert.equal((await runGraphifyBuild(config, { mode: 'nonsense' as never, projectRoot: dir })).ok, false)
  })

  it('appends the LLM-key guidance when full extraction fails without a backend key', async () => {
    const fake = installFakeCli({
      exitCode: 1,
      stderr: 'error: no LLM API key found (1 doc/paper/image file(s) need semantic extraction). Set GEMINI_API_KEY or GOOGLE_API_KEY (gemini), DEEPSEEK_API_KEY (deepseek).',
    })
    const dir = makeTempDir('gf-proj-')
    const config = makeConfig(fake)
    const result = await runGraphifyBuild(config, { mode: 'full', projectRoot: dir })
    assert.equal(result.ok, false)
    assert.equal(result.exitCode, 1)
    assert.match(result.text, /DEEPSEEK_API_KEY/)
    assert.match(result.text, /--backend=deepseek/)
    assert.match(result.text, /`graphify` skill/)
    assert.match(result.text, /subagents/i)
    assert.match(result.text, /mode "code"/)

    // The hint is specific to full extraction failures.
    const codeResult = await runGraphifyBuild(config, { mode: 'code', projectRoot: dir })
    assert.equal(codeResult.ok, false)
    assert.doesNotMatch(codeResult.text, /graphify skill/i)
  })

  it('plans export formats, resolves contained paths and blocks unsafe flags before spawn', async () => {
    const fake = installFakeCli({ stdout: 'exported' })
    const dir = makeTempDir('gf-proj-')
    const config = makeConfig(fake)

    const html = await runGraphifyExport(config, { format: 'html', projectRoot: dir, flags: ['--no-viz', '--node-limit=100'] })
    assert.equal(html.ok, true, html.text)
    const obsidian = await runGraphifyExport(config, { format: 'obsidian', projectRoot: dir, flags: ['--dir=graphify-out/vault'] })
    assert.equal(obsidian.ok, true)

    const escape = await runGraphifyExport(config, { format: 'callflow-html', projectRoot: dir, flags: ['--output=../escape.html'] })
    assert.equal(escape.ok, false)
    assert.match(escape.text, /inside the project root/)
    const blockedPush = await runGraphifyExport(config, { format: 'neo4j', projectRoot: dir, flags: ['--push=bolt://localhost:7687'] })
    assert.equal(blockedPush.ok, false)
    assert.match(blockedPush.text, /blocked/)
    const badFormat = await runGraphifyExport(config, { format: 'pdf', projectRoot: dir })
    assert.equal(badFormat.ok, false)
    assert.match(badFormat.text, /Unsupported export format/)

    const calls = starts(fake.logPath).map((call) => call.argv)
    assert.deepEqual(calls, [
      ['export', 'html', '--no-viz', '--node-limit', '100'],
      ['export', 'obsidian', '--dir', path.join(dir, 'graphify-out', 'vault')],
    ])
    assert.ok(samePath(starts(fake.logPath)[0].cwd, dir))
  })

  it('adds scipy remediation when SVG export fails on a missing optional dependency', async () => {
    const fake = installFakeCli({
      exitCode: 1,
      stderr: "ModuleNotFoundError: No module named 'scipy'",
    })
    const dir = makeTempDir('gf-proj-')
    const config = makeConfig(fake)
    const result = await runGraphifyExport(config, { format: 'svg', projectRoot: dir })
    assert.equal(result.ok, false)
    assert.equal(result.exitCode, 1)
    assert.match(result.text, /networkx/)
    assert.match(result.text, /--with scipy/)
    assert.match(result.text, /uv tool install/)
  })

  it('skips SVG export before spawning when the graph exceeds the layout limit', async () => {
    const fake = installFakeCli({ stdout: 'should-not-run' })
    const dir = makeTempDir('gf-proj-')
    fs.mkdirSync(path.join(dir, 'graphify-out'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'graphify-out', 'graph.json'),
      JSON.stringify({ nodes: Array.from({ length: 5001 }, (_, index) => ({ id: `n${index}` })), edges: [] }),
    )
    const result = await runGraphifyExport(makeConfig(fake), { format: 'svg', projectRoot: dir })
    assert.equal(result.ok, false)
    assert.equal(result.exitCode, null)
    assert.match(result.text, /5,001 nodes exceed the 5,000-node SVG layout limit/)
    assert.match(result.text, /HTML, Wiki, GraphML, or Obsidian/)
    assert.match(result.text, /节点数 5,001 超过 5,000/)
    assert.equal(starts(fake.logPath).length, 0, 'oversized SVG export must not spawn the CLI')
  })

  it('routes /graphify non-build subcommands and hints that build/update belong to the host command', async () => {
    const fake = installFakeCli({ stdout: 'cmd-output' })
    const dir = makeTempDir('gf-proj-')
    const config = makeConfig(fake)

    const query = await runGraphifyCliCommand(config, 'query "how does auth work" --dfs --depth 3 --budget 500', dir)
    assert.equal(query.ok, true, query.text)
    assert.match(query.text, /cmd-output/)

    const exportResult = await runGraphifyCliCommand(config, 'export obsidian --dir graphify-out/vault', dir)
    assert.equal(exportResult.ok, true)

    const adv = await runGraphifyCliCommand(config, 'adv global list', dir)
    assert.equal(adv.ok, true)

    const lookup = await runGraphifyCliCommand(config, 'lookup def totalPrice', dir)
    assert.equal(lookup.ok, true)

    const buildHint = await runGraphifyCliCommand(config, 'build --force', dir)
    assert.equal(buildHint.ok, false)
    assert.match(buildHint.text, /handled by the host command/)
    const extractHint = await runGraphifyCliCommand(config, 'extract .', dir)
    assert.equal(extractHint.ok, false)
    const unknown = await runGraphifyCliCommand(config, 'frobnicate', dir)
    assert.equal(unknown.ok, false)
    assert.match(unknown.text, /Unknown \/graphify subcommand/)
    const badAdv = await runGraphifyCliCommand(config, 'adv merge-graphs graphify-out/a.json ../outside/b.json', dir)
    assert.equal(badAdv.ok, false)
    assert.match(badAdv.text, /inside the project root/)

    const calls = starts(fake.logPath).map((call) => call.argv)
    assert.deepEqual(calls, [
      ['query', 'how does auth work', '--dfs', '--depth', '3', '--budget', '500'],
      ['export', 'obsidian', '--dir', path.join(dir, 'graphify-out', 'vault')],
      ['global', 'list'],
      ['def', 'totalPrice'],
    ])
  })
})
