import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  DEFAULT_GUARD_SETTINGS,
  DEFAULT_GUARD_TOOLSET,
  GUARD_NUDGE_SUMMARY,
  GUARD_NUDGE_TEXT,
  GUARD_SOURCE_KIND,
  GUARD_STRICT_DENY_REASON,
  buildGuardNudgeText,
  buildStrictDenyReason,
  classifyGuardTrigger,
  createGuardNudgeMessage,
  extractSessionCwd,
  isConservativeReadOnlyShellCommand,
  isGraphifyGeneratedPath,
  isPathWithin,
  isTargetGuardTool,
  resolveGuardSettings,
  resolveGuardToolNames,
} from '../src/guard.ts'

const root = path.resolve(os.tmpdir(), 'dsh-graphify-guard-policy-fixture')
const graphDir = path.join(root, 'graphify-out')
const outsideDir = path.resolve(os.tmpdir(), 'dsh-graphify-guard-outside-dir')
const outsideFile = path.resolve(os.tmpdir(), 'dsh-graphify-guard-outside.txt')
const baseContext = { sessionCwd: root, projectRoot: root, graphDir }
const outsideAbsolute = path.resolve(path.parse(root).root, 'dsh-graphify-guard-outside-abs', 'secret.txt')

function classify(tool: string, args: unknown, context = baseContext, toolset = DEFAULT_GUARD_TOOLSET) {
  return classifyGuardTrigger(tool, args, context, toolset)
}

// ---------------------------------------------------------------------------------------------
// Settings / names / message helpers
// ---------------------------------------------------------------------------------------------

test('resolveGuardSettings applies documented defaults and clamps nudgeCap', () => {
  assert.deepEqual(resolveGuardSettings({}), DEFAULT_GUARD_SETTINGS)
  assert.deepEqual(resolveGuardSettings(undefined), { mode: 'soft', nudgeCap: 3 })
  assert.deepEqual(resolveGuardSettings({ guard: { mode: 'off', nudgeCap: 3 } }), { mode: 'off', nudgeCap: 3 })
  assert.deepEqual(resolveGuardSettings({ guard: { mode: 'strict', nudgeCap: 1 } }), { mode: 'strict', nudgeCap: 1 })
  assert.deepEqual(resolveGuardSettings({ guard: { mode: 'soft', nudgeCap: 0 } }), { mode: 'soft', nudgeCap: 0 })
  assert.equal(resolveGuardSettings({ guard: { mode: 'soft', nudgeCap: -4 } }).nudgeCap, 0)
  assert.equal(resolveGuardSettings({ guard: { mode: 'soft', nudgeCap: 2.9 } }).nudgeCap, 2)
  assert.equal(resolveGuardSettings({ guard: { mode: 'soft', nudgeCap: Number.NaN } }).nudgeCap, 3)
  assert.equal(resolveGuardSettings({ guard: { mode: 'soft', nudgeCap: Number.POSITIVE_INFINITY } }).nudgeCap, 3)
  assert.equal(resolveGuardSettings({ guard: { mode: 'soft', nudgeCap: '4' } }).nudgeCap, 3)
  assert.equal(resolveGuardSettings({ guard: null }).mode, 'soft')
  assert.equal(resolveGuardSettings({ guard: { mode: 'bogus' } }).mode, 'off')
  assert.equal(resolveGuardSettings(null).mode, 'soft')
})

test('resolveGuardToolNames follows toolPrefix with graphify_ as the omitted default', () => {
  const defaults = {
    query: 'graphify_query_graph',
    node: 'graphify_get_node',
    path: 'graphify_shortest_path',
    affected: 'graphify_affected',
    status: 'graphify_status',
  }
  assert.deepEqual(resolveGuardToolNames({}), defaults)
  assert.deepEqual(resolveGuardToolNames({ toolPrefix: 'graphify_' }), defaults)
  assert.deepEqual(resolveGuardToolNames(null), defaults)
  assert.deepEqual(resolveGuardToolNames({ toolPrefix: '' }), {
    query: 'query_graph',
    node: 'get_node',
    path: 'shortest_path',
    affected: 'affected',
    status: 'graphify_status',
  })
  assert.deepEqual(resolveGuardToolNames({ toolPrefix: 'g_' }), {
    query: 'g_query_graph',
    node: 'g_get_node',
    path: 'g_shortest_path',
    affected: 'g_affected',
    status: 'g_graphify_status',
  })
})

test('nudge and strict denial texts name the real Graphify tools', () => {
  for (const name of [
    'graphify_query_graph',
    'graphify_get_node',
    'graphify_shortest_path',
    'graphify_affected',
    'graphify_status',
  ]) {
    assert.ok(GUARD_NUDGE_TEXT.includes(name), `nudge text names ${name}`)
  }
  for (const name of [
    'graphify_query_graph',
    'graphify_get_node',
    'graphify_shortest_path',
    'graphify_affected',
  ]) {
    assert.ok(GUARD_STRICT_DENY_REASON.includes(name), `deny reason names ${name}`)
  }
  assert.match(GUARD_STRICT_DENY_REASON, /first direct source read\/search/i)
  assert.match(GUARD_STRICT_DENY_REASON, /Later source reads and searches in this session are allowed/)
  assert.equal(GUARD_NUDGE_TEXT, buildGuardNudgeText())
  assert.equal(GUARD_STRICT_DENY_REASON, buildStrictDenyReason())

  const customNames = { query: 'q_tool', node: 'n_tool', path: 'p_tool', affected: 'a_tool', status: 's_tool' }
  const customNudge = buildGuardNudgeText(customNames)
  const customDeny = buildStrictDenyReason('grep', customNames)
  for (const name of Object.values(customNames)) {
    assert.ok(customNudge.includes(name))
    assert.ok(customDeny.includes(name))
  }
  assert.ok(customDeny.includes('(grep)'))
})

test('createGuardNudgeMessage builds a notice-shaped user message with a fresh id', () => {
  const first = createGuardNudgeMessage()
  const second = createGuardNudgeMessage()
  assert.equal(first.role, 'user')
  assert.equal(typeof first.id, 'string')
  assert.ok(first.id.length > 0)
  assert.notEqual(first.id, second.id)
  assert.equal(first.content.length, 1)
  assert.equal(first.content[0]!.type, 'text')
  assert.ok(first.content[0]!.text.includes('<system-reminder>'))
  assert.ok(first.content[0]!.text.includes('graphify_query_graph'))
  assert.deepEqual(first.source, {
    kind: 'graphify-guard',
    form: 'notice',
    summary: GUARD_NUDGE_SUMMARY,
  })
  assert.equal(GUARD_SOURCE_KIND, 'graphify-guard')
  assert.ok(first.source.summary.length <= 120)

  const custom = createGuardNudgeMessage('custom text', 'fixed-id')
  assert.equal(custom.id, 'fixed-id')
  assert.ok(custom.content[0]!.text.includes('custom text'))
  assert.equal(custom.source.form, 'notice')
})

// ---------------------------------------------------------------------------------------------
// Path helpers
// ---------------------------------------------------------------------------------------------

test('isPathWithin distinguishes inside, root, siblings and traversal', () => {
  assert.equal(isPathWithin(root, root), true)
  assert.equal(isPathWithin(root, path.join(root, 'src', 'app.ts')), true)
  assert.equal(isPathWithin(root, path.join(root, 'src', '..', 'src', 'app.ts')), true)
  assert.equal(isPathWithin(root, path.join(root, '..', 'elsewhere')), false)
  assert.equal(isPathWithin(root, `${root}-sibling`), false)
  assert.equal(isPathWithin(path.join(root, 'src'), path.join(root, 'src2', 'app.ts')), false)
  assert.equal(isPathWithin(root, outsideDir), false)
})

test('isGraphifyGeneratedPath covers the graph dir and any graphify-out segment', () => {
  assert.equal(isGraphifyGeneratedPath(path.join(graphDir, 'graph.json'), root, graphDir), true)
  assert.equal(isGraphifyGeneratedPath(graphDir, root, graphDir), true)
  assert.equal(isGraphifyGeneratedPath(path.join(root, 'src', 'graphify-out', 'x.json'), root, graphDir), true)
  assert.equal(isGraphifyGeneratedPath(path.join(root, 'src', 'app.ts'), root, graphDir), false)
  assert.equal(isGraphifyGeneratedPath(path.join(outsideDir, 'graphify-out', 'x'), root, graphDir), false)
  assert.equal(
    isGraphifyGeneratedPath(path.join(root, '.graphify', 'graph.json'), root, path.join(root, '.graphify')),
    true,
  )
})

test('isTargetGuardTool uses the default DSH built-in tool names', () => {
  for (const name of ['read', 'grep', 'glob', 'bash', 'pwsh']) {
    assert.equal(isTargetGuardTool(name), true, `${name} is targeted`)
  }
  for (const name of ['write', 'edit', 'apply_patch', 'read_image', 'graphify_query_graph', '']) {
    assert.equal(isTargetGuardTool(name), false, `${name} is not targeted`)
  }
  assert.equal(isTargetGuardTool(undefined), false)
  assert.equal(isTargetGuardTool(42), false)
  assert.equal(
    isTargetGuardTool('read_file', { fileTools: new Set(['read_file']), shellTools: new Set(['sh']) }),
    true,
  )
})

test('extractSessionCwd reads agent.session.header.cwd defensively', () => {
  assert.equal(extractSessionCwd({ agent: { session: { header: { cwd: ' /proj ' } } } }), '/proj')
  assert.equal(extractSessionCwd({ agent: { session: { header: { cwd: '' } } } }), undefined)
  assert.equal(extractSessionCwd({ agent: { session: { header: {} } } }), undefined)
  assert.equal(extractSessionCwd({ agent: {} }), undefined)
  assert.equal(extractSessionCwd({}), undefined)
  assert.equal(extractSessionCwd(null), undefined)
  assert.equal(extractSessionCwd('read'), undefined)
  const hostile = {
    get agent(): never {
      throw new Error('agent getter exploded')
    },
  }
  assert.equal(extractSessionCwd(hostile), undefined)
})

// ---------------------------------------------------------------------------------------------
// File tool classification
// ---------------------------------------------------------------------------------------------

test('read triggers only for files inside the project and outside graphify-out', () => {
  const inside = path.join(root, 'src', 'app.ts')
  assert.deepEqual(classify('read', { file_path: inside }), {
    tool: 'read',
    kind: 'file',
    targetPath: inside,
  })
  const relative = classify('read', { file_path: 'src/app.ts' })
  assert.equal(relative?.kind, 'file')
  assert.equal(relative?.targetPath, inside)
  const nested = path.join(root, 'src', '..', 'src', 'app.ts')
  assert.equal(classify('read', { file_path: nested })?.targetPath, inside)
  // legacy `path` alias is tolerated
  assert.equal(classify('read', { path: inside })?.tool, 'read')

  assert.equal(classify('read', { file_path: path.join(graphDir, 'graph.json') }), null)
  assert.equal(classify('read', { file_path: path.join(graphDir, 'GRAPH_REPORT.md') }), null)
  assert.equal(classify('read', { file_path: outsideFile }), null)
  assert.equal(classify('read', { file_path: path.join(root, '..', 'outside.txt') }), null)
  assert.equal(classify('read', { file_path: outsideAbsolute }), null)
  assert.equal(classify('read', {}), null)
  assert.equal(classify('read', { file_path: '' }), null)
  assert.equal(classify('read', { file_path: 7 }), null)
  assert.equal(classify('read', null), null)
  assert.equal(classify('read', 'src/app.ts'), null)
})

test('grep and glob default an omitted path to the session workspace and reject outside targets', () => {
  assert.deepEqual(classify('grep', { pattern: 'answer' }), {
    tool: 'grep',
    kind: 'file',
    targetPath: root,
  })
  assert.equal(classify('grep', { pattern: 'answer', path: 'src' })?.targetPath, path.join(root, 'src'))
  assert.equal(classify('grep', { pattern: 'answer', path: outsideDir }), null)
  assert.equal(classify('grep', { pattern: 'answer', path: graphDir }), null)
  assert.equal(classify('grep', { pattern: 'answer', path: 5 }), null)
  assert.equal(classify('grep', null), null)

  assert.deepEqual(classify('glob', { pattern: 'src/**/*.ts' }), {
    tool: 'glob',
    kind: 'file',
    targetPath: root,
  })
  assert.equal(classify('glob', { pattern: 'src/**/*.ts', path: 'src' })?.targetPath, path.join(root, 'src'))
  assert.equal(classify('glob', { pattern: '**/*.ts', path: outsideDir }), null)
  assert.equal(classify('glob', { pattern: '**/*.ts', path: graphDir }), null)
  // a graphify-out glob under the default workspace target is not project source
  assert.equal(classify('glob', { pattern: 'graphify-out/**' }), null)
  assert.equal(classify('glob', { pattern: '**/graphify-out/**/*.json' }), null)
  assert.equal(classify('glob', { pattern: 'src/graphify-out/**' }), null)
  assert.equal(classify('glob', null), null)
  // path-only calls (the pattern is irrelevant to the target check) still classify by path
  assert.equal(classify('grep', { path: 'src' })?.tool, 'grep')
  assert.equal(classify('glob', { path: 'src' })?.tool, 'glob')
})

test('non-target tools never classify', () => {
  const expectedNone = [
    ['write', { file_path: path.join(root, 'src', 'app.ts'), content: 'x' }],
    ['edit', { file_path: path.join(root, 'src', 'app.ts') }],
    ['apply_patch', { patch: '*** Begin Patch' }],
    ['read_image', { file_path: path.join(root, 'src', 'logo.png') }],
    ['graphify_query_graph', { question: 'x' }],
    ['bash', 123],
    ['pwsh', null],
  ] as const
  for (const [tool, args] of expectedNone) {
    assert.equal(classify(tool, args), null, `${tool} must not classify`)
  }
})

test('malformed classifier contexts return null instead of throwing', () => {
  assert.equal(classifyGuardTrigger('read', { file_path: 'src/app.ts' }, {} as any), null)
  assert.equal(classifyGuardTrigger('read', { file_path: 'src/app.ts' }, { projectRoot: '   ' } as any), null)
  assert.equal(classifyGuardTrigger('read', { file_path: 'src/app.ts' }, null as any), null)
  assert.equal(classifyGuardTrigger('read', { file_path: 'src/app.ts' }, undefined as any), null)
  assert.equal(classifyGuardTrigger(undefined, { file_path: 'src/app.ts' }, baseContext), null)
})

test('session cwd under the project root scopes relative targets', () => {
  const nestedContext = { sessionCwd: path.join(root, 'src'), projectRoot: root, graphDir }
  assert.equal(classify('read', { file_path: 'app.ts' }, nestedContext)?.targetPath, path.join(root, 'src', 'app.ts'))
  assert.equal(classify('read', { file_path: '../graphify-out/graph.json' }, nestedContext), null)
  assert.equal(classify('read', { file_path: '../../outside.txt' }, nestedContext), null)
  assert.equal(classify('grep', { pattern: 'x' }, nestedContext)?.targetPath, path.join(root, 'src'))
})

test('a custom toolset extends file and shell tool names', () => {
  const toolset = {
    fileTools: new Set(['read_file']),
    shellTools: new Set(['sh']),
  }
  assert.equal(classify('read', { file_path: path.join(root, 'src', 'app.ts') }, baseContext, toolset), null)
  assert.equal(
    classify('read_file', { file_path: 'src/app.ts' }, baseContext, toolset)?.targetPath,
    path.join(root, 'src', 'app.ts'),
  )
  assert.equal(classify('read_file', { file_path: outsideFile }, baseContext, toolset), null)
  assert.equal(classify('sh', { command: 'cat src/app.ts' }, baseContext, toolset)?.kind, 'shell')
  assert.equal(classify('sh', { command: 'rm -rf src' }, baseContext, toolset), null)
})

// ---------------------------------------------------------------------------------------------
// Shell classification
// ---------------------------------------------------------------------------------------------

test('conservative shell reads trigger, including grep/rg/findstr/cat/type/Get-Content', () => {
  const triggers: Array<[string, unknown]> = [
    ['bash', { command: 'rg foo src' }],
    ['bash', { command: 'rg -n "foo" src/app.ts' }],
    ['bash', { command: 'grep -rn "pattern" src/' }],
    ['bash', { command: 'cat src/app.ts' }],
    ['bash', { command: 'cat ./src/app.ts' }],
    ['bash', { command: 'cat src/../src/app.ts' }],
    ['bash', { command: 'grep -rn foo' }],
    ['pwsh', { command: 'Get-Content src\\app.ts' }],
    ['pwsh', { command: 'Get-Content -Path .\\src\\app.ts -TotalCount 20' }],
    ['pwsh', { command: 'type src\\app.ts' }],
    ['pwsh', { command: 'Select-String -Path src\\app.ts -Pattern answer' }],
    ['pwsh', { command: 'findstr /s /n "foo" src\\*.ts' }],
    ['bash', { command: 'find src -name "*.ts"' }],
    ['bash', { command: 'head -n 20 src/app.ts' }],
    ['bash', { command: 'wc -l src/app.ts' }],
  ]
  for (const [tool, args] of triggers) {
    const result = classify(tool, args)
    assert.equal(result?.kind, 'shell', `expected trigger for ${JSON.stringify(args)}`)
    assert.equal(result?.command, (args as { command: string }).command)
  }
  // explicit workdir inside the project (relative or absolute)
  assert.equal(
    classify('bash', { command: 'cat app.ts', workdir: 'src' })?.targetPath,
    path.join(root, 'src'),
  )
  assert.equal(
    classify('pwsh', { command: 'Get-Content app.ts', workdir: path.join(root, 'src') })?.targetPath,
    path.join(root, 'src'),
  )
})

test('write, chain, redirect, substitution and non-read shell commands never trigger', () => {
  const nonTriggers: Array<[string, unknown]> = [
    ['bash', { command: 'rm -rf src' }],
    ['bash', { command: 'echo hi > src/app.ts' }],
    ['bash', { command: 'echo hi >> src/app.ts' }],
    ['bash', { command: 'git commit -m "x"' }],
    ['bash', { command: 'npm install' }],
    ['bash', { command: 'python -m http.server' }],
    ['bash', { command: 'node scripts/build.mjs' }],
    ['pwsh', { command: 'Set-Content -Path src\\app.ts -Value x' }],
    ['pwsh', { command: 'Out-File -FilePath src\\app.ts -InputObject x' }],
    ['pwsh', { command: 'Remove-Item src -Recurse' }],
    ['pwsh', { command: 'Get-Content src\\app.ts | Out-File out.txt' }],
    ['bash', { command: 'cat src/app.ts | head -n 5' }],
    ['bash', { command: 'cat src/app.ts && rm src/app.ts' }],
    ['bash', { command: 'cat src/app.ts; rm src/app.ts' }],
    ['bash', { command: 'cat src/app.ts || true' }],
    ['bash', { command: 'cat src/app.ts &' }],
    ['bash', { command: 'cat $(pwd)/src/app.ts' }],
    ['bash', { command: 'cat `pwd`/src/app.ts' }],
    ['bash', { command: 'cat src/app.ts\nrm src/app.ts' }],
    ['bash', { command: 'cat < src/app.ts' }],
    ['bash', { command: 'find . -name "*.ts" -delete' }],
    ['bash', { command: 'find . -name "*.ts" -exec rm {} +' }],
    ['bash', { command: 'rg --pre "rm -rf /" foo src' }],
    ['bash', { command: 'rg --output out.txt foo src' }],
    ['bash', { command: 'rg foo src # comment\nrm x' }],
    ['pwsh', { command: 'cat "unterminated src/app.ts' }],
    ['bash', { command: '' }],
    ['bash', { command: '   ' }],
    ['bash', { command: 123 }],
    ['bash', null],
    ['bash', { command: 'rm -rf src', workdir: 'src' }],
  ]
  for (const [tool, args] of nonTriggers) {
    assert.equal(classify(tool, args), null, `must not trigger: ${JSON.stringify(args)}`)
  }
})

test('shell reads crossing the project boundary or graphify-out never trigger', () => {
  const nonTriggers: Array<[string, unknown]> = [
    ['bash', { command: 'cat ../outside.txt' }],
    ['bash', { command: 'cat src/app.ts ../outside.txt' }],
    ['bash', { command: `cat ${outsideFile}` }],
    ['bash', { command: `cat ${outsideAbsolute}` }],
    ['bash', { command: 'grep -f ../outside.txt src/app.ts' }],
    ['bash', { command: 'cat graphify-out/GRAPH_REPORT.md' }],
    ['bash', { command: 'rg foo graphify-out' }],
    ['bash', { command: 'cat ./graphify-out/graph.json' }],
    ['bash', { command: 'cat ~/.ssh/id_rsa' }],
    ['bash', { command: 'cat $HOME/secret.txt' }],
    ['pwsh', { command: 'Get-Content $env:TEMP\\x.txt' }],
    ['pwsh', { command: `Get-Content -Path:${outsideFile}` }],
    ['pwsh', { command: 'Get-Content -Path:"C:\\Windows\\win.ini"' }],
    ['bash', { command: 'cat src/app.ts', workdir: outsideDir }],
    ['bash', { command: 'cat src/app.ts', workdir: '..' }],
    ['bash', { command: 'cat app.ts', workdir: path.join(root, 'graphify-out') }],
  ]
  for (const [tool, args] of nonTriggers) {
    assert.equal(classify(tool, args), null, `must not trigger: ${JSON.stringify(args)}`)
  }
})

test('isConservativeReadOnlyShellCommand checks the workdir too', () => {
  const shellContext = { workdir: root, projectRoot: root, graphDir }
  assert.equal(isConservativeReadOnlyShellCommand('rg foo', shellContext), true)
  assert.equal(isConservativeReadOnlyShellCommand('Get-Content src\\app.ts', shellContext), true)
  assert.equal(isConservativeReadOnlyShellCommand('rm -rf src', shellContext), false)
  assert.equal(isConservativeReadOnlyShellCommand('rg foo', { ...shellContext, workdir: graphDir }), false)
  assert.equal(isConservativeReadOnlyShellCommand('rg foo', { ...shellContext, workdir: outsideDir }), false)
  assert.equal(isConservativeReadOnlyShellCommand(undefined, shellContext), false)
})
