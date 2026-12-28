/**
 * Adapter that lets the workbench's optional AI scope review use the DSH host's
 * own configured model service (`ctx.llm`) instead of requiring a separate API
 * key. This is metadata-only planning through the same provider/account the
 * user already uses for chat; provider wire details stay in the host adapters.
 */

export interface HostLlmTextRequest {
  system: string
  user: string
  maxTokens?: number
  temperature?: number
  timeoutMs?: number
}

export interface HostLlmText {
  (request: HostLlmTextRequest): Promise<string>
  /** Best-effort provider/model label for logs and the scope card. */
  label?: string
}

interface LlmServiceLike {
  stream?: (options: Record<string, unknown>) => AsyncIterable<Record<string, unknown>> | Promise<AsyncIterable<Record<string, unknown>>>
  listProviders?: () => unknown[]
  listModels?: (provider: string) => Promise<unknown[]>
}

function getService<T>(ctx: unknown, name: string): T | undefined {
  if (ctx === null || typeof ctx !== 'object') return undefined
  try {
    const getter = (ctx as { get?: (key: string, strict?: boolean) => unknown }).get
    if (typeof getter === 'function') {
      const value = getter.call(ctx, name)
      if (value !== undefined && value !== null) return value as T
    }
  } catch {
    // Optional service lookup must never fail plugin mount.
  }
  try {
    const direct = (ctx as Record<string, unknown>)[name]
    if (direct !== undefined && direct !== null) return direct as T
  } catch {
    // Ignore.
  }
  return undefined
}

function routeFromValue(value: unknown): { provider: string; model: string } | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  const provider = typeof record.provider === 'string' ? record.provider.trim() : ''
  const model = typeof record.model === 'string' ? record.model.trim() : ''
  return provider && model ? { provider, model } : undefined
}

async function resolveRoute(ctx: unknown, llm: LlmServiceLike): Promise<{ provider: string; model: string } | undefined> {
  const defaultModel = getService<{ currentSelection?: () => unknown }>(ctx, 'agentDefaultModel')
  if (defaultModel && typeof defaultModel.currentSelection === 'function') {
    try {
      const route = routeFromValue(defaultModel.currentSelection())
      if (route) return route
    } catch {
      // Fall through to live agents / provider catalog.
    }
  }
  const agents = getService<{ list?: () => unknown[] }>(ctx, 'agents')
  if (agents && typeof agents.list === 'function') {
    try {
      for (const agent of agents.list()) {
        if (agent === null || typeof agent !== 'object') continue
        const record = agent as Record<string, any>
        let header: unknown
        try {
          header = record.session?.requestHeader?.()?.config
        } catch {
          header = undefined
        }
        const fromHeader = routeFromValue(header)
        if (fromHeader) return fromHeader
        const fromOptions = routeFromValue(record.options)
        if (fromOptions) return fromOptions
      }
    } catch {
      // Fall through to provider catalog.
    }
  }
  if (typeof llm.listProviders === 'function') {
    let providers: unknown[] = []
    try {
      providers = llm.listProviders() ?? []
    } catch {
      providers = []
    }
    for (const entry of providers) {
      const provider =
        typeof entry === 'string'
          ? entry
          : entry !== null && typeof entry === 'object' && typeof (entry as { id?: unknown }).id === 'string'
            ? (entry as { id: string }).id
            : ''
      if (!provider) continue
      if (typeof llm.listModels !== 'function') continue
      try {
        const models = (await llm.listModels(provider)) ?? []
        for (const modelEntry of models) {
          const model =
            typeof modelEntry === 'string'
              ? modelEntry
              : modelEntry !== null && typeof modelEntry === 'object' && typeof (modelEntry as { id?: unknown }).id === 'string'
                ? (modelEntry as { id: string }).id
                : ''
          if (model) return { provider, model }
        }
      } catch {
        // Try the next provider.
      }
    }
  }
  return undefined
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs)
    timer.unref?.()
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

function collectText(stream: AsyncIterable<Record<string, unknown>>): { promise: Promise<string>; cancel: () => void } {
  let cancelled = false
  const iterator = stream[Symbol.asyncIterator]()
  const promise = (async () => {
    const deltas = new Map<number, string>()
    const blocks = new Map<number, string>()
    let fallback = ''
    while (true) {
      if (cancelled) break
      const next = await iterator.next()
      if (next.done) break
      const chunk = next.value
      if (chunk === null || typeof chunk !== 'object') continue
      if (chunk.type === 'finish') {
        const reason = chunk.reason !== null && typeof chunk.reason === 'object' ? (chunk.reason as Record<string, any>) : undefined
        const kind = typeof reason?.kind === 'string' ? reason.kind : ''
        if (kind === 'error' || kind === 'aborted') {
          const message = typeof reason?.failure?.message === 'string' ? reason.failure.message : ''
          throw new Error(message || kind)
        }
        continue
      }
      const index = typeof chunk.index === 'number' ? chunk.index : 0
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
        deltas.set(index, (deltas.get(index) ?? '') + chunk.text)
      } else if (chunk.type === 'block-end' && chunk.block !== null && typeof chunk.block === 'object') {
        const block = chunk.block as Record<string, unknown>
        if (block.type === 'text' && typeof block.text === 'string') blocks.set(index, block.text)
      } else if (typeof chunk.delta === 'string') {
        fallback += chunk.delta
      } else if (typeof chunk.text === 'string' && chunk.type !== 'reasoning-delta') {
        fallback += chunk.text
      }
    }
    const fromBlocks = [...blocks.entries()].sort((a, b) => a[0] - b[0]).map((entry) => entry[1]).join('')
    const fromDeltas = [...deltas.entries()].sort((a, b) => a[0] - b[0]).map((entry) => entry[1]).join('')
    return (fromBlocks || fromDeltas || fallback).trim()
  })()
  return {
    promise,
    cancel: () => {
      cancelled = true
      try {
        void iterator.return?.()
      } catch {
        // Ignore stream cancellation failures.
      }
    },
  }
}

/**
 * Create a text-generation adapter over the DSH host's `ctx.llm` service.
 * Returns undefined when the host exposes no usable LLM service, so callers can
 * fall back to their own API-key path or to deterministic rules.
 */
export function createHostLlmText(ctx: unknown, plugin = 'dsh-graphify-workbench'): HostLlmText | undefined {
  let llm = getService<LlmServiceLike>(ctx, 'llm')
  if (!llm || typeof llm.stream !== 'function') return undefined

  // Best-effort label from the current default selection (may be unavailable).
  let label = 'DSH model'
  try {
    const selection = routeFromValue(getService<{ currentSelection?: () => unknown }>(ctx, 'agentDefaultModel')?.currentSelection?.())
    if (selection) label = `${selection.provider}/${selection.model}`
  } catch {
    // Keep the generic label.
  }

  const generate = (async (request: HostLlmTextRequest): Promise<string> => {
    llm = getService<LlmServiceLike>(ctx, 'llm') ?? llm
    if (!llm || typeof llm.stream !== 'function') throw new Error('DSH model service is not available')
    const route = await resolveRoute(ctx, llm)
    if (!route) throw new Error('no DSH model is configured')
    const timeoutMs =
      typeof request.timeoutMs === 'number' && Number.isFinite(request.timeoutMs) && request.timeoutMs > 0
        ? Math.floor(request.timeoutMs)
        : 30000
    const raw = llm.stream({
      provider: route.provider,
      model: route.model,
      system: request.system,
      messages: [
        {
          id: `${plugin}-scope-${Date.now()}`,
          role: 'user',
          content: [{ type: 'text', text: request.user }],
          source: { kind: 'plugin', plugin },
        },
      ],
      // Reasoning-capable models spend part of this budget on hidden
      // reasoning before any visible text; leave enough room for both.
      maxTokens: request.maxTokens ?? 4096,
      temperature: request.temperature ?? 0,
      // DeepSeek routes expose reasoning efforts off/low/high/max. Scope
      // review is a bounded classification task, so ask for low effort to
      // keep it quick and avoid burning the whole budget on reasoning.
      ...(/deepseek/i.test(route.provider) ? { reasoningEffort: 'low' } : {}),
    })
    const stream = (await raw) as AsyncIterable<Record<string, unknown>>
    const collector = collectText(stream)
    try {
      const text = await withTimeout(collector.promise, timeoutMs, `DSH model call timed out after ${timeoutMs} ms`)
      if (!text) throw new Error('DSH model returned an empty response')
      return text
    } catch (error) {
      collector.cancel()
      throw error
    }
  }) as HostLlmText
  generate.label = label
  return generate
}
