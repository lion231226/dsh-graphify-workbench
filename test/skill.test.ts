import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  parseSkillFrontmatter,
  registerGraphifySkill,
  splitSkillFrontmatter,
} from '../src/skill-provider.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')
const skillsRoot = path.join(repoRoot, 'skills')
const skillDir = path.join(skillsRoot, 'graphify')
const skillFile = path.join(skillDir, 'SKILL.md')
const referencesDir = path.join(skillDir, 'references')
const skillText = fs.readFileSync(skillFile, 'utf8')
const skill = parseSkillFrontmatter(skillText)

const UPSTREAM_REFERENCES = [
  'add-watch.md',
  'exports.md',
  'extraction-spec.md',
  'github-and-merge.md',
  'hooks.md',
  'query.md',
  'transcribe.md',
  'update.md',
]

/** Every real model-facing tool name the plugin registers or documents. */
const REAL_TOOL_NAMES = [
  'graphify_status',
  'graphify_build',
  'graphify_query_graph',
  'graphify_get_node',
  'graphify_shortest_path',
  'graphify_affected',
  'graphify_get_neighbors',
  'graphify_get_section',
  'graphify_get_community',
  'graphify_god_nodes',
  'graphify_graph_stats',
  'graphify_import_cycles',
  'graphify_list_prs',
  'graphify_get_pr_impact',
  'graphify_triage_prs',
  'graphify_lookup',
  'graphify_export',
  'graphify_advanced',
  'graphify_project_resource',
  'graphify_resource',
  'graphify_call',
  'graphify_capabilities',
]

const SLASH_SUBCOMMANDS = [
  '/graphify status',
  '/graphify build',
  '/graphify update',
  '/graphify export',
  '/graphify query',
  '/graphify explain',
  '/graphify path',
  '/graphify affected',
  '/graphify lookup',
  '/graphify adv',
]

/**
 * Minimal stand-in for the DSH 0.4.0-rc.1 `skills` service. It mirrors the
 * parts registerGraphifySkill relies on: synchronous register, kebab-case
 * name + non-empty description validation, first-wins duplicate runtime
 * registrations (duplicate gets a no-op disposer), and a disposer that
 * unregisters only its own contribution.
 */
function createFakeSkills(options = {}) {
  const runtime = new Map()
  const registerCalls = []
  const disposeCalls = []
  return {
    runtime,
    registerCalls,
    disposeCalls,
    register(skillRegistration) {
      registerCalls.push(skillRegistration)
      if (options.reject) throw new Error(options.reject)
      if (options.returnValue !== undefined) return options.returnValue
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillRegistration.name)) {
        throw new Error(`invalid skill name "${skillRegistration.name}"`)
      }
      if (typeof skillRegistration.description !== 'string' || skillRegistration.description.length === 0) {
        throw new Error(`skill "${skillRegistration.name}" requires a description`)
      }
      if (runtime.has(skillRegistration.name)) {
        return () => {}
      }
      runtime.set(skillRegistration.name, skillRegistration)
      let removed = false
      return () => {
        if (removed) return
        removed = true
        disposeCalls.push(skillRegistration.name)
        runtime.delete(skillRegistration.name)
      }
    },
  }
}

function createCtx(skills, extra = {}) {
  const warnings = []
  return {
    skills,
    warnings,
    logger: () => ({ warn: (message) => warnings.push(String(message)) }),
    ...extra,
  }
}

function withTempSkill(markdown, fn) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'graphify-skill-test-'))
  try {
    const dir = path.join(tmp, 'graphify')
    fs.mkdirSync(dir, { recursive: true })
    if (markdown !== null) fs.writeFileSync(path.join(dir, 'SKILL.md'), markdown, 'utf8')
    return fn(tmp)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

describe('skills/graphify/SKILL.md (DSH-native runbook)', () => {
  it('parses as frontmatter with name graphify, rich description and whenToUse', () => {
    assert.ok(skill, 'SKILL.md must parse')
    assert.equal(skill.name, 'graphify')
    assert.ok(skill.description.length >= 200, `description too short: ${skill.description.length}`)
    for (const needle of [
      'graphify-out',
      'graphify_status',
      'graphify_build',
      'graphify_query_graph',
      'subagent',
      '/graphify',
      'docs/PDF/images',
    ]) {
      assert.ok(skill.description.includes(needle), `description should mention ${needle}`)
    }
    assert.ok(skill.whenToUse && skill.whenToUse.includes('DEEPSEEK_API_KEY'))
    // Raw-frontmatter assertions for consumers that parse with a simple regex.
    assert.match(skillText, /^---\r?\n/)
    assert.match(skillText, /^name:\s*graphify\s*$/m)
    assert.match(skillText, /^description:\s*".+"\s*$/m)
    assert.match(skillText, /^whenToUse:\s*".+"\s*$/m)
    assert.ok(skill.body.startsWith('# Graphify in DeepSeek Harness'))
    assert.ok(!skill.body.startsWith('---'))
  })

  it('keeps the SKILL.md body within the 25 KB budget', () => {
    assert.ok(Buffer.byteLength(skill.body, 'utf8') <= 25 * 1024, `body is ${Buffer.byteLength(skill.body, 'utf8')} bytes`)
    assert.ok(Buffer.byteLength(skillText, 'utf8') <= 26 * 1024, `file is ${Buffer.byteLength(skillText, 'utf8')} bytes`)
  })

  it('covers the real registered tool names', () => {
    for (const name of REAL_TOOL_NAMES) {
      assert.ok(skill.body.includes(name), `SKILL.md should mention the real tool ${name}`)
    }
  })

  it('does not invent graphify_query / graphify_explain / graphify_path tool names', () => {
    const standalone = /(?<![A-Za-z0-9_-])graphify_(?:query|explain|path)(?![A-Za-z0-9_-])/g
    const matches = [...skillText.matchAll(standalone)].map((m) => m[0])
    assert.deepEqual(matches, [], `standalone non-existent tool names found: ${matches.join(', ')}`)
    assert.ok(!skillText.includes('graphify_explain'))
    assert.ok(!skillText.includes('graphify_path'))
  })

  it('covers the /graphify command surface and core artifacts', () => {
    for (const command of SLASH_SUBCOMMANDS) {
      assert.ok(skill.body.includes(command), `SKILL.md should mention ${command}`)
    }
    for (const artifact of [
      'graphify-out/graph.json',
      'graphify-out/GRAPH_REPORT.md',
      'graphify-out/graph.html',
    ]) {
      assert.ok(skill.body.includes(artifact), `SKILL.md should mention ${artifact}`)
    }
  })

  it('covers build modes, the no-key subagent pipeline and its honesty guards', () => {
    for (const needle of [
      '{mode:"code"}',
      '{mode:"update"}',
      '{mode:"full"}',
      'DEEPSEEK_API_KEY',
      'subagent',
      'read_image',
      '.graphify_chunk_',
      '.graphify_python',
      'references/dsh-no-key-pipeline.md',
      'references/extraction-spec.md',
      'build_from_json',
      'to_json',
      'save_manifest',
      'empty-graph guard',
      'shrink guard',
      'coverage gate',
      'Never fabricate token counts',
      'Never invent an edge or a node',
      'upload',
      'graphify-out/',
    ]) {
      assert.ok(skill.body.includes(needle), `SKILL.md should mention ${needle}`)
    }
    // Preferred full path names a backend key; fallback names the DSH subagent path.
    assert.match(skill.body, /graphify_build \{mode:"full"\}.*graphify extract/s)
    assert.ok(skill.body.includes('one DSH `subagent` per chunk'))
    assert.ok(skill.body.includes('more than half'))
    assert.ok(skill.body.includes('--force'))
  })

  it('contains no Claude-Code-only invocation assumptions', () => {
    assert.ok(!skillText.includes('subagent_type'))
    assert.ok(!skillText.includes('general-purpose'))
    assert.ok(!/\bAgent tool\b/.test(skillText))
    assert.ok(!/\bTask tool\b/.test(skillText))
    assert.ok(!/Claude Code/i.test(skillText))
    assert.ok(!/ANTHROPIC_API_KEY/.test(skillText))
    // /graphify is used only as a DSH command, never as a Claude-only slash flow.
    assert.ok(!skillText.includes('/graphify --'))
  })

  it('cites every reference file that ships beside it', () => {
    const refs = fs.readdirSync(referencesDir).filter((name) => name.endsWith('.md'))
    assert.ok(refs.length >= 10, `expected >= 10 references, got ${refs.length}`)
    for (const name of refs) {
      assert.ok(skill.body.includes(`references/${name}`), `SKILL.md should cite references/${name}`)
    }
    for (const name of [...UPSTREAM_REFERENCES, 'dsh-no-key-pipeline.md', 'ATTRIBUTION.md']) {
      assert.ok(fs.existsSync(path.join(referencesDir, name)), `missing reference ${name}`)
      assert.ok(skill.body.includes(`references/${name}`), `SKILL.md should cite references/${name}`)
    }
    // Relative references resolve under the skill resource base.
    assert.ok(fs.existsSync(path.join(skillDir, 'references', 'query.md')))
    assert.ok(fs.existsSync(path.join(skillDir, 'references', 'extraction-spec.md')))
  })
})

describe('references attribution and DSH adaptation', () => {
  it('keeps Apache-2.0 attribution on every upstream reference', () => {
    for (const name of UPSTREAM_REFERENCES) {
      const text = fs.readFileSync(path.join(referencesDir, name), 'utf8')
      const head = text.slice(0, 700)
      assert.ok(head.includes('Apache-2.0'), `${name} header should name Apache-2.0`)
      assert.ok(head.includes('Graphify-Labs/graphify'), `${name} header should name upstream repo`)
      assert.ok(head.includes('0.9.133'), `${name} header should record upstream version`)
      assert.ok(head.includes('Copyright 2026 Safi Shamsi'), `${name} header should keep copyright`)
      assert.ok(text.includes('> **DSH note'), `${name} should carry a DSH adaptation note`)
      assert.ok(text.includes('ATTRIBUTION.md'), `${name} should point at ATTRIBUTION.md`)
    }
    const attribution = fs.readFileSync(path.join(referencesDir, 'ATTRIBUTION.md'), 'utf8')
    assert.ok(attribution.includes('Apache-2.0'))
    assert.ok(attribution.includes('https://github.com/Graphify-Labs/graphify'))
    assert.ok(attribution.includes('0.9.133'))
    assert.ok(attribution.includes('Safi Shamsi'))
    assert.ok(attribution.includes('dsh-no-key-pipeline.md'))
    assert.ok(attribution.includes('extraction-spec.md'))
  })

  it('adapts extraction-spec.md to DSH tools with no Claude-only leftovers', () => {
    const spec = fs.readFileSync(path.join(referencesDir, 'extraction-spec.md'), 'utf8')
    assert.ok(spec.includes('DSH `read` tool'))
    assert.ok(spec.includes('DSH `write` tool'))
    assert.ok(spec.includes('DSH `read_image` tool'))
    assert.ok(spec.includes('wrote CHUNK_PATH'))
    assert.ok(spec.includes('CHUNK_PATH'))
    assert.ok(spec.includes('CHUNK_NUM'))
    assert.ok(spec.includes('TOTAL_CHUNKS'))
    assert.ok(spec.includes('DEEP_MODE'))
    assert.ok(spec.includes('FILE_LIST'))
    assert.ok(spec.includes('coverage'))
    assert.ok(!spec.includes('subagent_type'))
    assert.ok(!spec.includes('general-purpose'))
    assert.ok(!spec.includes('Read tool'))
    assert.ok(!spec.includes('Write tool'))
    // One fenced prompt block, which the pipeline extracts for each chunk.
    const blocks = spec.match(/^```[^\n]*\n[\s\S]*?^```[ \t]*$/gm) ?? []
    assert.equal(blocks.length, 1, 'extraction-spec.md should contain exactly one fenced prompt block')
  })

  it('ships a PowerShell-friendly DSH pipeline with the key guards', () => {
    const pipeline = fs.readFileSync(path.join(referencesDir, 'dsh-no-key-pipeline.md'), 'utf8')
    for (const needle of [
      "'@ | & $py -",
      'GRAPHIFY_SPEC',
      'check_semantic_cache',
      '.graphify_chunks_plan.json',
      '.graphify_prompt_',
      '.graphify_chunk_',
      'subagent',
      'coverage',
      'drop_unreported_chunk_sources',
      'save_semantic_cache',
      '_stamped_manifest_files',
      'build_from_json',
      'to_json',
      'GRAPH HEALTH WARNING',
      'shrink',
      'Graph is empty',
      'MORE_THAN_HALF_FAILED',
      'Test-Path',
      'uv tool install',
      'DEEPSEEK_API_KEY',
    ]) {
      assert.ok(pipeline.includes(needle), `pipeline should contain ${needle}`)
    }
    assert.ok(!pipeline.includes('subagent_type'))
    assert.ok(!pipeline.includes('general-purpose'))
    // Read-only through the skill: never deletes source, only graphify-out temp files.
    assert.ok(pipeline.includes('Remove-Item -Force -ErrorAction SilentlyContinue'))
  })

  it('contains no Claude-only subagent flags anywhere under skills/graphify', () => {
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) walk(full)
        else if (entry.name.endsWith('.md')) {
          const text = fs.readFileSync(full, 'utf8')
          assert.ok(!text.includes('subagent_type'), `${path.relative(skillDir, full)} contains subagent_type`)
          assert.ok(!text.includes('general-purpose'), `${path.relative(skillDir, full)} contains general-purpose`)
        }
      }
    }
    walk(skillDir)
  })
})

describe('parseSkillFrontmatter', () => {
  it('parses quoted, folded, literal, CRLF and BOM frontmatter', () => {
    const raw = [
      '\uFEFF---',
      'name: graphify',
      'description: "A quoted: description with a colon"',
      'whenToUse: >-',
      '  First folded line',
      '  second folded line',
      'extra: |',
      '  literal one',
      '  literal two',
      "single: 'it''s fine'",
      '---',
      '',
      '',
      '# Body heading',
      '',
      'Body text',
    ].join('\r\n')
    const parsed = parseSkillFrontmatter(raw)
    assert.ok(parsed)
    assert.equal(parsed.name, 'graphify')
    assert.equal(parsed.description, 'A quoted: description with a colon')
    assert.equal(parsed.whenToUse, 'First folded line second folded line')
    assert.equal(parsed.metadata.extra, 'literal one\nliteral two')
    assert.equal(parsed.metadata.single, "it's fine")
    assert.equal(parsed.body, '# Body heading\n\nBody text')
  })

  it('omits whenToUse when absent and returns null for malformed input', () => {
    const noWhen = parseSkillFrontmatter('---\nname: graphify\ndescription: "d"\n---\n# Body\n')
    assert.ok(noWhen)
    assert.equal(noWhen.whenToUse, undefined)
    assert.equal('whenToUse' in noWhen, false)

    assert.equal(parseSkillFrontmatter('# no frontmatter\n'), null)
    assert.equal(parseSkillFrontmatter('---\nname: graphify\ndescription: d\n'), null)
    assert.equal(parseSkillFrontmatter('---\nname: graphify\n---\n# body\n'), null)
    assert.equal(parseSkillFrontmatter('---\ndescription: d\n---\n# body\n'), null)
    assert.equal(parseSkillFrontmatter('---\nname: graphify\ndescription: d\n---\n\n'), null)
    assert.equal(splitSkillFrontmatter('---\nname: graphify\ndescription: d\n---\nbody').body, 'body')
    assert.equal(splitSkillFrontmatter('no frontmatter'), null)
  })
})

describe('registerGraphifySkill', () => {
  it('registers runtime skill "graphify" with DSH 0.4.0-rc.1 registration fields', () => {
    const fake = createFakeSkills()
    const ctx = createCtx(fake)
    const dispose = registerGraphifySkill(ctx, { skillDir: skillsRoot })
    assert.equal(typeof dispose, 'function')
    assert.equal(fake.registerCalls.length, 1)
    assert.equal(fake.runtime.size, 1)
    assert.deepEqual(ctx.warnings, [])

    const reg = fake.runtime.get('graphify')
    assert.ok(reg, 'runtime skill graphify must be registered')
    assert.equal(reg.name, 'graphify')
    assert.equal(reg.description, skill.description)
    assert.equal(reg.whenToUse, skill.whenToUse)
    assert.equal(reg.source, 'runtime')
    assert.equal(reg.content, skill.body)
    assert.equal(reg.path, skillFile)
    assert.deepEqual(reg.resourceBase, { kind: 'directory', path: skillDir })
    // Omitted invocation/provider let DSH supply its defaults (both invocable, runtime provider).
    assert.equal('invocation' in reg, false)
    assert.equal('provider' in reg, false)
    // DSH validation-relevant shapes (from @deepseek-ai/dsh-skill validateRuntimeSkill).
    assert.match(reg.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    assert.ok(reg.description.length > 0)
    assert.equal(typeof reg.content, 'string')
    assert.equal(reg.resourceBase.kind, 'directory')
    assert.ok(fs.existsSync(path.join(reg.resourceBase.path, 'references', 'query.md')))
  })

  it('registers the markdown body without frontmatter', () => {
    const fake = createFakeSkills()
    registerGraphifySkill(createCtx(fake), { skillDir: skillsRoot })
    const reg = fake.runtime.get('graphify')
    assert.ok(!reg.content.startsWith('---'))
    assert.ok(!reg.content.includes('description: "Query the graph'))
    assert.ok(reg.content.startsWith('# Graphify in DeepSeek Harness (DSH)'))
    assert.equal(reg.content, skill.body)
  })

  it('disposer removes the registration and is idempotent', () => {
    const fake = createFakeSkills()
    const dispose = registerGraphifySkill(createCtx(fake), { skillDir: skillsRoot })
    assert.equal(fake.runtime.size, 1)
    dispose()
    assert.equal(fake.runtime.size, 0)
    assert.equal(fake.runtime.has('graphify'), false)
    dispose()
    dispose()
    assert.equal(fake.disposeCalls.length, 1, 'underlying disposer must run once')
  })

  it('resolves skills through ctx.get when ctx.skills is absent', () => {
    const fake = createFakeSkills()
    const warnings = []
    const ctx = {
      get: (name) => (name === 'skills' ? fake : undefined),
      logger: () => ({ warn: (message) => warnings.push(String(message)) }),
    }
    const dispose = registerGraphifySkill(ctx, { skillDir: skillsRoot })
    assert.equal(fake.runtime.size, 1)
    dispose()
    assert.equal(fake.runtime.size, 0)
    assert.deepEqual(warnings, [])
  })

  it('is a safe no-op when the skills service is missing or unusable', () => {
    assert.doesNotThrow(() => {
      const dispose = registerGraphifySkill({}, { skillDir: skillsRoot })
      assert.equal(typeof dispose, 'function')
      dispose()
    })
    assert.doesNotThrow(() => {
      const dispose = registerGraphifySkill({ skills: null, get: () => undefined }, { skillDir: skillsRoot })
      assert.equal(typeof dispose, 'function')
      dispose()
    })
    assert.doesNotThrow(() => {
      const dispose = registerGraphifySkill(
        { get: () => { throw new Error('skills not mounted') } },
        { skillDir: skillsRoot }
      )
      assert.equal(typeof dispose, 'function')
      dispose()
    })
    assert.doesNotThrow(() => {
      const dispose = registerGraphifySkill({ skills: {} }, { skillDir: skillsRoot })
      assert.equal(typeof dispose, 'function')
      dispose()
    })
  })

  it('fails soft with a warning when the skill file is missing or invalid', () => {
    const fake = createFakeSkills()
    const missing = createCtx(fake)
    const d1 = registerGraphifySkill(missing, { skillDir: path.join(os.tmpdir(), 'graphify-no-such-skills-dir') })
    assert.equal(typeof d1, 'function')
    d1()
    assert.equal(fake.registerCalls.length, 0)
    assert.equal(missing.warnings.length, 1)
    assert.match(missing.warnings[0], /cannot read skill file/)

    const noFrontmatter = createCtx(fake)
    const d2 = withTempSkill('# just markdown\n', (tmp) => registerGraphifySkill(noFrontmatter, { skillDir: tmp }))
    assert.equal(typeof d2, 'function')
    d2()
    assert.equal(fake.registerCalls.length, 0)
    assert.equal(noFrontmatter.warnings.length, 1)

    const noDescription = createCtx(createFakeSkills())
    const d3 = withTempSkill('---\nname: graphify\n---\n# Body\n', (tmp) =>
      registerGraphifySkill(noDescription, { skillDir: tmp })
    )
    assert.equal(typeof d3, 'function')
    d3()
    assert.equal(noDescription.warnings.length, 1)

    const emptyDir = createCtx(createFakeSkills())
    const d4 = withTempSkill(null, (tmp) => registerGraphifySkill(emptyDir, { skillDir: tmp }))
    assert.equal(typeof d4, 'function')
    d4()
    assert.equal(emptyDir.warnings.length, 1)
  })

  it('fails soft when the registry rejects or returns no disposer', () => {
    const rejecting = createFakeSkills({ reject: 'runtime skill "graphify" ignored' })
    const ctx1 = createCtx(rejecting)
    const d1 = registerGraphifySkill(ctx1, { skillDir: skillsRoot })
    assert.equal(typeof d1, 'function')
    d1()
    assert.equal(ctx1.warnings.length, 1)
    assert.match(ctx1.warnings[0], /skill registry rejected "graphify"/)
    assert.equal(rejecting.runtime.size, 0)

    const noDisposer = createFakeSkills({ returnValue: null })
    const ctx2 = createCtx(noDisposer)
    const d2 = registerGraphifySkill(ctx2, { skillDir: skillsRoot })
    assert.equal(typeof d2, 'function')
    d2()
    assert.equal(ctx2.warnings.length, 1)
    assert.match(ctx2.warnings[0], /did not return a disposer/)
  })

  it('honors DSH first-wins duplicate semantics without removing the winner', () => {
    const fake = createFakeSkills()
    const ctx = createCtx(fake)
    const first = registerGraphifySkill(ctx, { skillDir: skillsRoot })
    const second = registerGraphifySkill(ctx, { skillDir: skillsRoot })
    assert.equal(fake.registerCalls.length, 2)
    assert.equal(fake.runtime.size, 1)
    const winner = fake.runtime.get('graphify')
    // Duplicate's disposer is a registry no-op: it must not remove the winner.
    second()
    assert.equal(fake.runtime.size, 1)
    assert.equal(fake.runtime.get('graphify'), winner)
    first()
    assert.equal(fake.runtime.size, 0)
  })

  it('parses a custom skill directory with folded scalars and passes whenToUse through', () => {
    const markdown = [
      '---',
      'name: graphify',
      'description: >-',
      '  Folded description line one',
      '  and line two.',
      'whenToUse: >-',
      '  Use when testing folded frontmatter.',
      '---',
      '',
      '# Custom body',
      '',
      'See references/query.md.',
      '',
    ].join('\n')
    withTempSkill(markdown, (tmp) => {
      const fake = createFakeSkills()
      registerGraphifySkill(createCtx(fake), { skillDir: tmp })
      const reg = fake.runtime.get('graphify')
      assert.ok(reg)
      assert.equal(reg.description, 'Folded description line one and line two.')
      assert.equal(reg.whenToUse, 'Use when testing folded frontmatter.')
      assert.equal(reg.content, '# Custom body\n\nSee references/query.md.\n')
      assert.equal(reg.resourceBase.path, path.join(tmp, 'graphify'))
    })
  })

  it('warns on an empty skillDir and does not call the registry', () => {
    const fake = createFakeSkills()
    const ctx = createCtx(fake)
    const dispose = registerGraphifySkill(ctx, { skillDir: '   ' })
    assert.equal(typeof dispose, 'function')
    dispose()
    assert.equal(fake.registerCalls.length, 0)
    assert.equal(ctx.warnings.length, 1)
    assert.match(ctx.warnings[0], /without skillDir/)
  })
})
