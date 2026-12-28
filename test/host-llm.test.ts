import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHostLlmText } from '../src/host-llm.ts'
import { scopeAiFromConfig } from '../src/build-jobs.ts'
import { Config } from '../src/config.ts'
import { planWorkspaceScope, type ScopePlanOptions } from '../src/scope.ts'

function fakeStreamCtx(chunksFactory: (options: any) => any[]): any {
  const calls: any[] = []
  const ctx = {
    get(name: string) {
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash', reasoning: 'high' }) }
      }
      if (name === 'llm') {
        return {
          listProviders: () => [{ id: 'deepseek-account' }],
          listModels: async () => [{ id: 'deepseek-flash' }],
          stream(options: any) {
            calls.push(options)
            return (async function* () {
              for (const chunk of chunksFactory(options)) yield chunk
            })()
          },
        }
      }
      return undefined
    },
  }
  return { ctx, calls }
}

describe('DSH host LLM adapter', () => {
  it('streams through ctx.llm with the default selection and accumulates text-delta / block-end chunks', async () => {
    const { ctx, calls } = fakeStreamCtx(() => [
      { type: 'block-start', index: 0, block: { type: 'text' } },
      { type: 'text-delta', index: 0, text: '{"summary":"ok",' },
      { type: 'text-delta', index: 0, text: '"decisions":[]}' },
      { type: 'block-end', index: 0, block: { type: 'text', text: '{"summary":"ok","decisions":[]}' } },
      { type: 'finish', reason: { kind: 'completed' } },
    ])
    const generate = createHostLlmText(ctx, 'dsh-graphify-workbench')
    assert.ok(generate)
    assert.equal(generate?.label, 'deepseek-account/deepseek-flash')
    const text = await generate!({ system: 'SYSTEM PROMPT', user: 'USER PROMPT', maxTokens: 500 })
    assert.equal(text, '{"summary":"ok","decisions":[]}')
    assert.equal(calls.length, 1)
    assert.equal(calls[0].provider, 'deepseek-account')
    assert.equal(calls[0].model, 'deepseek-flash')
    assert.equal(calls[0].system, 'SYSTEM PROMPT')
    assert.equal(calls[0].maxTokens, 500)
    assert.equal(calls[0].reasoningEffort, 'low')
    assert.equal(calls[0].messages[0].role, 'user')
    assert.equal(calls[0].messages[0].content[0].text, 'USER PROMPT')
    assert.equal(calls[0].messages[0].source.kind, 'plugin')
    assert.equal(calls[0].messages[0].source.plugin, 'dsh-graphify-workbench')
  })

  it('omits the DeepSeek-only reasoning effort for other providers and gives reasoning-capable calls a visible-text budget', async () => {
    const other = fakeStreamCtx(() => [
      { type: 'text-delta', index: 0, text: '{"summary":"ok","decisions":[]}' },
      { type: 'finish', reason: { kind: 'completed' } },
    ])
    const originalGet = other.ctx.get as (name: string) => unknown
    other.ctx.get = (name: string) =>
      name === 'agentDefaultModel'
        ? { currentSelection: () => ({ provider: 'openai-account', model: 'gpt-4o-mini' }) }
        : originalGet(name)
    const generate = createHostLlmText(other.ctx)!
    await generate({ system: 's', user: 'u' })
    assert.equal(other.calls[0].provider, 'openai-account')
    assert.equal(other.calls[0].reasoningEffort, undefined)
    assert.equal(other.calls[0].maxTokens, 4096)
  })

  it('falls back to text-delta only or block-end only, and rejects error/aborted/empty streams', async () => {
    const deltas = fakeStreamCtx(() => [
      { type: 'text-delta', index: 0, text: '{"a":' },
      { type: 'text-delta', index: 0, text: '1}' },
      { type: 'finish', reason: { kind: 'completed' } },
    ])
    const g1 = createHostLlmText(deltas.ctx)!
    assert.equal(await g1({ system: 's', user: 'u' }), '{"a":1}')

    const err = fakeStreamCtx(() => [{ type: 'finish', reason: { kind: 'error', failure: { message: 'AUTH failed' } } }])
    await assert.rejects(createHostLlmText(err.ctx)!({ system: 's', user: 'u' }), /AUTH failed/)

    const aborted = fakeStreamCtx(() => [{ type: 'finish', reason: { kind: 'aborted', failure: {} } }])
    await assert.rejects(createHostLlmText(aborted.ctx)!({ system: 's', user: 'u' }), /aborted/)

    const empty = fakeStreamCtx(() => [{ type: 'finish', reason: { kind: 'completed' } }])
    await assert.rejects(createHostLlmText(empty.ctx)!({ system: 's', user: 'u' }), /empty response/)

    assert.equal(createHostLlmText({ get: () => undefined }), undefined, 'no llm service -> env-key fallback path')
    assert.equal(createHostLlmText(null), undefined)
  })

  it('resolves a fallback route from a live agent header when agentDefaultModel is unavailable', async () => {
    const calls: any[] = []
    const ctx: any = {
      get(name: string) {
        if (name === 'llm') {
          return {
            listProviders: () => ['first-provider'],
            listModels: async () => ['first-model'],
            stream(options: any) {
              calls.push(options)
              return (async function* () {
                yield { type: 'text-delta', index: 0, text: 'hello' }
                yield { type: 'finish', reason: { kind: 'completed' } }
              })()
            },
          }
        }
        if (name === 'agents') {
          return {
            list: () => [{ session: { requestHeader: () => ({ config: { provider: 'agent-provider', model: 'agent-model' } }) } }],
          }
        }
        return undefined
      },
    }
    const generate = createHostLlmText(ctx)
    assert.ok(generate)
    assert.equal(await generate!({ system: 's', user: 'u' }), 'hello')
    assert.equal(calls[0].provider, 'agent-provider')
    assert.equal(calls[0].model, 'agent-model')
  })

  it('scopeAiFromConfig prefers the host model when supplied and keeps env-key config otherwise', () => {
    const config = Config({ scope: { aiModel: 'deepseek-chat', aiTimeoutMs: 5000, aiApiKeyEnv: 'MY_KEY' } })
    const fakeHost = Object.assign(async () => 'ok', { label: 'deepseek-account/deepseek-flash' }) as any
    const withHost = scopeAiFromConfig(config, fakeHost)
    assert.equal(withHost.enabled, true)
    assert.equal(withHost.model, 'deepseek-account/deepseek-flash')
    assert.equal(typeof withHost.generate, 'function')
    const withoutHost = scopeAiFromConfig(config)
    assert.equal(withoutHost.model, 'deepseek-chat')
    assert.equal(withoutHost.generate, undefined)
    const disabled = scopeAiFromConfig(Config({ scope: { ai: false } }), fakeHost)
    assert.equal(disabled.enabled, false)
    assert.equal(disabled.generate, undefined)
  })

  it('AI scope review works through the generate callback without any API key', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gwb-host-ai-'))
    try {
      fs.mkdirSync(path.join(root, 'app'), { recursive: true })
      fs.mkdirSync(path.join(root, 'old-demo'), { recursive: true })
      fs.writeFileSync(path.join(root, 'app', 'a.py'), 'def a():\n    return 1\n')
      fs.writeFileSync(path.join(root, 'old-demo', 'b.py'), 'def b():\n    return 2\n')
      let promptSeen: { system: string; user: string } | null = null
      const options: ScopePlanOptions = {
        ai: {
          enabled: true,
          model: 'deepseek-account/deepseek-flash',
          generate: async (input) => {
            promptSeen = input
            return JSON.stringify({
              summary: 'Excluded old demo.',
              decisions: [{ path: 'old-demo', action: 'exclude', reason: 'old', detail: 'Old demo.' }],
            })
          },
        },
        env: {},
        force: true,
      }
      const plan = await planWorkspaceScope(root, options)
      assert.equal(plan.ai.used, true)
      assert.equal(plan.ai.model, 'deepseek-account/deepseek-flash')
      assert.equal(plan.excludes.includes('old-demo/'), true)
      assert.ok(promptSeen)
      const seen = promptSeen as { system: string; user: string }
      assert.ok(seen.user.includes('old-demo'))
      assert.equal(seen.user.includes(root), false)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})
