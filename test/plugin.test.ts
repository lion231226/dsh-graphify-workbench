import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import * as GraphifyPlugin from '../src/index.ts'
import type { ToolDefinition, PromptSection } from '../src/types.ts'
import type { CommandDefinition } from '../src/commands.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const fixtureDir = path.join(__dirname, 'fixtures', 'sample-project')
const serverPath = path.join(__dirname, 'fixtures', 'fake-mcp-server.mjs')

describe('Graphify Plugin Integration', () => {
  it('mounts plugin, registers all tools, prompt section, and slash command', async () => {
    const ctx = new Context()

    const registeredTools = new Map<string, ToolDefinition>()
    const registeredSections = new Map<string, PromptSection>()
    const registeredCommands = new Map<string, CommandDefinition>()

    ctx.provide('tools')
    ctx.tools = {
      register(def: ToolDefinition) {
        registeredTools.set(def.name, def)
        return () => {
          registeredTools.delete(def.name)
        }
      },
    }

    ctx.provide('systemPrompt')
    ctx.systemPrompt = {
      section(sec: PromptSection) {
        registeredSections.set(sec.name, sec)
        return () => {
          registeredSections.delete(sec.name)
        }
      },
    }

    ctx.provide('commands')
    ctx.commands = {
      register(cmd: CommandDefinition) {
        registeredCommands.set(cmd.name, cmd)
        return () => {
          registeredCommands.delete(cmd.name)
        }
      },
    }

    // Mount Graphify plugin and await fiber activation
    const fiber = await ctx.plugin(GraphifyPlugin, {
      cwd: fixtureDir,
      command: process.execPath,
      args: [serverPath],
      autoDetect: true,
      enablePromptSection: true,
    })

    try {
      // 1. Verify prompt section registration
      assert.ok(registeredSections.has('graphify:guidance'))
      const promptSec = registeredSections.get('graphify:guidance')!
      assert.equal(promptSec.order, 250)
      const promptText =
        typeof promptSec.text === 'function'
          ? promptSec.text({ session: { header: { cwd: fixtureDir } } })
          : promptSec.text
      assert.ok(promptText.includes('Graphify Knowledge Graph'))
      assert.ok(promptText.includes('graphify_query_graph'))
      assert.ok(promptText.includes('graphify_affected'))
      assert.ok(promptText.includes('graphify_build'))
      assert.ok(promptText.includes('graphify_export'))
      assert.ok(promptText.includes('graphify_lookup'))
      assert.ok(promptText.includes('graphify_advanced'))
      // Graph-gated: no graph at this project -> nothing injected. Use an OS temp
      // directory outside the repository so a graph built in the repo itself
      // (graphify-out/ at the checkout root) cannot leak in through ancestors.
      const noGraphDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gwb-prompt-nograph-'))
      try {
        const noGraphContext = { session: { header: { cwd: noGraphDir } } }
        assert.equal(typeof promptSec.text === 'function' ? promptSec.text(noGraphContext) : promptSec.text, '')
      } finally {
        fs.rmSync(noGraphDir, { recursive: true, force: true })
      }

      // 2. Verify 13 MCP-backed tools + plugin-owned surfaces + 4 CLI-backed tools
      assert.equal(registeredTools.size, 22)
      const expectedTools = [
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
        'graphify_status',
        'graphify_capabilities',
        'graphify_call',
        'graphify_resource',
        'graphify_project_resource',
        'graphify_build',
        'graphify_export',
        'graphify_lookup',
        'graphify_advanced',
      ]
      for (const name of expectedTools) {
        assert.ok(registeredTools.has(name), `Missing tool: ${name}`)
      }

      // 3. Verify /graphify slash command registration
      assert.ok(registeredCommands.has('graphify'))
      const cmd = registeredCommands.get('graphify')!
      assert.equal(cmd.name, 'graphify')

      // 4. Test executing graph_stats tool
      const statsTool = registeredTools.get('graphify_graph_stats')!
      const statsExecResult = (await statsTool.execute({}, { signal: new AbortController().signal })) as {
        text: string
        isError?: boolean
      }
      assert.equal(statsExecResult.isError, false)
      assert.ok(statsExecResult.text.includes('graph_stats'))
      const renderedBlocks = statsTool.output.render({}, statsExecResult)
      assert.ok(renderedBlocks.length > 0)
      assert.equal(renderedBlocks[0].type, 'text')

      // 5. Test executing god_nodes tool
      const godTool = registeredTools.get('graphify_god_nodes')!
      assert.ok('exclude_hubs_percentile' in (godTool.parameters.properties as Record<string, unknown>))
      const godResult = (await godTool.execute(
        { top_n: 5, exclude_hubs_percentile: 95 },
        { signal: new AbortController().signal }
      )) as {
        text: string
        isError?: boolean
      }
      assert.equal(godResult.isError, false)
      assert.ok(godResult.text.includes('god_nodes'))
      assert.match(godResult.text, /exclude_hubs_percentile/)

      // 6. Test executing shortest_path tool
      const pathTool = registeredTools.get('graphify_shortest_path')!
      const pathResult = (await pathTool.execute(
        { source: 'Events', target: 'Context' },
        { signal: new AbortController().signal }
      )) as { text: string; isError?: boolean }
      assert.equal(pathResult.isError, false)
      assert.ok(pathResult.text.length > 0)

      // 7. Test executing query_graph tool
      const queryTool = registeredTools.get('graphify_query_graph')!
      const queryResult = (await queryTool.execute(
        { question: 'What is Cordis?' },
        {
          signal: new AbortController().signal,
          agent: { session: { header: { cwd: '/agent-project-root' } } },
        }
      )) as { text: string; isError?: boolean }
      assert.equal(queryResult.isError, false)
      assert.ok(queryResult.text.length > 0)
      assert.match(queryResult.text, /agent-project-root/)

      // 8. Test executing get_node tool
      const nodeTool = registeredTools.get('graphify_get_node')!
      const nodeResult = (await nodeTool.execute(
        { label: 'Context' },
        { signal: new AbortController().signal }
      )) as { text: string; isError?: boolean }
      assert.equal(nodeResult.isError, false)
      assert.ok(nodeResult.text.length > 0)

      // 9. Test executing get_neighbors tool
      const neighborsTool = registeredTools.get('graphify_get_neighbors')!
      const neighborsResult = (await neighborsTool.execute(
        { label: 'Context' },
        { signal: new AbortController().signal }
      )) as { text: string; isError?: boolean }
      assert.equal(neighborsResult.isError, false)
      assert.ok(neighborsResult.text.length > 0)

      // 10. Test executing get_community tool
      const commTool = registeredTools.get('graphify_get_community')!
      const commResult = (await commTool.execute(
        { community_id: 0 },
        { signal: new AbortController().signal }
      )) as { text: string; isError?: boolean }
      assert.equal(commResult.isError, false)
      assert.ok(commResult.text.length > 0)

      // 10b. Test executing graphify_status tool
      const statusTool = registeredTools.get('graphify_status')!
      const statusExecResult = (await statusTool.execute({}, { signal: new AbortController().signal })) as {
        text: string
        isError?: boolean
      }
      assert.equal(statusExecResult.isError, false)
      assert.ok(statusExecResult.text.includes('Graphify Status:'))
      assert.ok(statusExecResult.text.includes('Knowledge Graph:'))

      // 11. Future Graphify capabilities and resources remain reachable.
      const capabilities = registeredTools.get('graphify_capabilities')!
      const capabilitiesResult = (await capabilities.execute({}, { signal: new AbortController().signal })) as { text: string }
      assert.match(capabilitiesResult.text, /future_tool/)
      const resource = registeredTools.get('graphify_resource')!
      const resourceResult = (await resource.execute(
        { uri: 'graphify://report' },
        { signal: new AbortController().signal }
      )) as { text: string }
      assert.equal(resourceResult.text, '# Graph Report')
    } finally {
      // 12. Test graceful disposal and unregistration
      await fiber.dispose()
      assert.equal(registeredTools.size, 0, 'All tools should be unregistered upon plugin disposal')
      assert.equal(registeredSections.size, 0, 'Prompt section should be unregistered upon plugin disposal')
      assert.equal(registeredCommands.size, 0, 'Slash command should be unregistered upon plugin disposal')
    }
  })

  it('supports toolPrefix and disabled prompt section', async () => {
    const ctx = new Context()
    const registeredTools = new Map<string, ToolDefinition>()
    const registeredSections = new Map<string, PromptSection>()

    ctx.provide('tools')
    ctx.tools = {
      register(def: ToolDefinition) {
        registeredTools.set(def.name, def)
        return () => registeredTools.delete(def.name)
      },
    }

    ctx.provide('systemPrompt')
    ctx.systemPrompt = {
      section(sec: PromptSection) {
        registeredSections.set(sec.name, sec)
        return () => registeredSections.delete(sec.name)
      },
    }

    const fiber = await ctx.plugin(GraphifyPlugin, {
      cwd: fixtureDir,
      command: process.execPath,
      args: [serverPath],
      toolPrefix: 'kg_',
      enablePromptSection: false,
    })

    try {
      assert.equal(registeredSections.size, 0)
      assert.ok(registeredTools.has('kg_query_graph'))
      assert.ok(registeredTools.has('kg_graph_stats'))
    } finally {
      await fiber.dispose()
    }
  })
})
