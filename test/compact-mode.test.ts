import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { Config } from '../src/config.ts'
import { GraphifyMcpClient } from '../src/client.ts'
import { createGraphifyToolDefinitions, getPrefixedToolName } from '../src/tools.ts'
import { createGraphifyPromptSection } from '../src/prompt.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const fixtureDir = path.join(__dirname, 'fixtures', 'sample-project')
const serverPath = path.join(__dirname, 'fixtures', 'fake-mcp-server.mjs')

const PLUGIN_OWNED = [
  'graphify_status',
  'graphify_capabilities',
  'graphify_call',
  'graphify_resource',
  'graphify_project_resource',
]

describe('Compact Tool Mode and Dynamic Prefixing', () => {
  it('registers six focused MCP tools plus the plugin-owned surfaces in compact mode', () => {
    const config = Config({
      command: process.execPath,
      args: [serverPath],
      toolMode: 'compact',
    })
    const client = new GraphifyMcpClient({
      command: process.execPath,
      args: [serverPath],
      cwd: fixtureDir,
    })

    const tools = createGraphifyToolDefinitions(client, config)
    assert.equal(tools.length, 11)

    const names = tools.map((t) => t.name)
    assert.deepEqual(names.sort(), [
      'graphify_affected',
      'graphify_get_neighbors',
      'graphify_get_node',
      'graphify_get_section',
      'graphify_query_graph',
      'graphify_shortest_path',
      ...PLUGIN_OWNED,
    ].sort())
  })

  it('registers the full 13 MCP tools plus plugin-owned surfaces in full mode', () => {
    const config = Config({
      command: process.execPath,
      args: [serverPath],
      toolMode: 'full',
    })
    const client = new GraphifyMcpClient({
      command: process.execPath,
      args: [serverPath],
      cwd: fixtureDir,
    })

    const tools = createGraphifyToolDefinitions(client, config)
    assert.equal(tools.length, 18)
    const names = tools.map((t) => t.name)

    // 13 MCP-backed tools, all prefixed with graphify_ by default
    for (const expected of [
      'graphify_query_graph',
      'graphify_affected',
      'graphify_get_node',
      'graphify_get_section',
      'graphify_get_neighbors',
      'graphify_get_community',
      'graphify_god_nodes',
      'graphify_graph_stats',
      'graphify_shortest_path',
      'graphify_import_cycles',
      'graphify_list_prs',
      'graphify_get_pr_impact',
      'graphify_triage_prs',
    ]) {
      assert.ok(names.includes(expected), `Missing full-mode tool: ${expected}`)
    }
    for (const owned of PLUGIN_OWNED) {
      assert.ok(names.includes(owned), `Missing plugin-owned tool: ${owned}`)
      assert.ok(!names.includes(`graphify_${owned}`), `Plugin-owned tool must not be double-prefixed: ${owned}`)
    }
  })

  it('handles toolPrefix consistently without double-prefixing', () => {
    // Empty prefix
    assert.equal(getPrefixedToolName('query_graph', ''), 'query_graph')
    assert.equal(getPrefixedToolName('graphify_status', ''), 'graphify_status')

    // Default plugin prefix
    assert.equal(getPrefixedToolName('query_graph', 'graphify_'), 'graphify_query_graph')
    assert.equal(getPrefixedToolName('affected', 'graphify_'), 'graphify_affected')
    assert.equal(getPrefixedToolName('get_section', 'graphify_'), 'graphify_get_section')
    assert.equal(getPrefixedToolName('import_cycles', 'graphify_'), 'graphify_import_cycles')
    assert.equal(getPrefixedToolName('graphify_status', 'graphify_'), 'graphify_status')
    assert.equal(getPrefixedToolName('graphify_resource', 'graphify_'), 'graphify_resource')

    // Custom multi-character prefix
    assert.equal(getPrefixedToolName('query_graph', 'kg_'), 'kg_query_graph')
    assert.equal(getPrefixedToolName('graphify_status', 'kg_'), 'kg_graphify_status')

    // Arbitrary single-letter prefix
    assert.equal(getPrefixedToolName('query_graph', 'g'), 'gquery_graph')
    assert.equal(getPrefixedToolName('get_node', 'g'), 'gget_node')
    assert.equal(getPrefixedToolName('graphify_status', 'g'), 'ggraphify_status')

    const config = Config({
      toolPrefix: 'graphify_',
      toolMode: 'compact',
    })
    const client = new GraphifyMcpClient({
      command: process.execPath,
      args: [serverPath],
      cwd: fixtureDir,
    })
    const tools = createGraphifyToolDefinitions(client, config)
    const names = tools.map((t) => t.name)

    assert.ok(names.includes('graphify_query_graph'))
    assert.ok(names.includes('graphify_get_node'))
    assert.ok(names.includes('graphify_status'))
    assert.ok(!names.includes('graphify_graphify_status'))
    assert.deepEqual(names.sort(), [
      'graphify_affected',
      'graphify_get_neighbors',
      'graphify_get_node',
      'graphify_get_section',
      'graphify_query_graph',
      'graphify_shortest_path',
      ...PLUGIN_OWNED,
    ].sort())
  })

  it('generates a graph-gated prompt decision policy reflecting prefixed names and compact mode', () => {
    const config = Config({
      toolPrefix: 'graphify_',
      toolMode: 'compact',
    })
    const section = createGraphifyPromptSection(null, config)
    const text = section.text({ session: { header: { cwd: fixtureDir } } }) as string

    assert.ok(text.includes('graphify_query_graph'))
    assert.ok(text.includes('graphify_get_node'))
    assert.ok(text.includes('graphify_shortest_path'))
    assert.ok(text.includes('graphify_affected'))
    assert.ok(text.includes('graphify_build'))
    assert.ok(text.includes('graphify_status'))
    assert.ok(text.includes('Decision Policy: When to use Graphify'))
    assert.ok(text.includes('Authoritative Source Principle'))
    // In compact mode, specialist MCP tools and CLI tools are omitted from the prompt
    assert.ok(!text.includes('god_nodes'))
    assert.ok(!text.includes('list_prs'))
    assert.ok(!text.includes('graphify_export'))
    assert.ok(!text.includes('graphify_lookup'))
    assert.ok(!text.includes('graphify_advanced'))
  })

  it('injects nothing when the session project has no graph', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-prompt-nograph-'))
    try {
      const config = Config({ toolPrefix: 'graphify_', toolMode: 'full' })
      const section = createGraphifyPromptSection(null, config)
      assert.equal(section.text({ session: { header: { cwd: tempDir } } }), '')
      // A graph in a different project does not leak into this session's prompt.
      assert.ok((section.text({ session: { header: { cwd: fixtureDir } } }) as string).includes('Graphify Knowledge Graph'))
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true })
    }
  })
})
