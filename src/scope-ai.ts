import type { ScopeAiOptions, ScopeDirStats, ScopeLogger } from './scope.ts'

/** One validated AI decision for a rule-included top-level directory. */
export interface ScopeAiDecision {
  path: string
  action: 'include' | 'exclude'
  detail?: string
}

export type ScopeAiSkippedReason = 'disabled' | 'no-api-key' | 'no-candidates'

/** Result of the optional AI scope review. Never thrown; always returned as data. */
export interface ScopeAiReview {
  status: 'ok' | 'skipped' | 'error'
  skippedReason?: ScopeAiSkippedReason
  decisions?: ScopeAiDecision[]
  rationale?: string
  model?: string
  durationMs?: number
  error?: string
}

export interface ScopeAiReviewInput {
  /** Workspace base name only (never an absolute path). */
  workspaceName: string
  /** Top-level directories that passed the deterministic rules. */
  candidates: ScopeDirStats[]
  /** Names of top-level directories the rules already excluded (metadata only). */
  skippedNames: string[]
  options?: ScopeAiOptions
  env?: NodeJS.ProcessEnv
  logger?: ScopeLogger
}

const DEFAULT_BASE_URL = 'https://api.deepseek.com'
const DEFAULT_MODEL = 'deepseek-chat'
const DEFAULT_API_KEY_ENV = 'DEEPSEEK_API_KEY'
const DEFAULT_TIMEOUT_MS = 20000
const MAX_TOKENS = 1200
const MAX_SUMMARY_CHARS = 500
const MAX_REASON_CHARS = 80
const MAX_DETAIL_CHARS = 300
const MAX_COMBINED_DETAIL_CHARS = 360
const MAX_ERROR_CHARS = 300
const MAX_BODY_SNIPPET_CHARS = 160

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return typeof error === 'string' ? error : 'unknown error'
}

/** Collapses whitespace and bounds length so model text stays single-line in logs and plans. */
function boundText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const collapsed = value.replace(/\s+/g, ' ').trim()
  if (collapsed.length <= max) return collapsed
  return `${collapsed.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}

function formatCount(value: number): string {
  if (!Number.isFinite(value)) return '0'
  return Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  if (unit === 0) return `${Math.round(value)} B`
  let digits = value >= 100 ? 0 : value >= 10 ? 1 : 2
  if (digits === 0 && Math.round(value) >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
    digits = 2
  }
  let text = value.toFixed(digits)
  if (text.includes('.')) text = text.replace(/\.?0+$/, '')
  return `${text} ${units[unit]}`
}

function formatPercent(part: number, whole: number): string {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || part <= 0 || whole <= 0) return '0%'
  const pct = (part / whole) * 100
  if (pct >= 10) return `${Math.round(pct)}%`
  const text = (Math.round(pct * 10) / 10).toFixed(1).replace(/\.0$/, '')
  return `${text}%`
}

function buildMessages(input: ScopeAiReviewInput): Array<{ role: 'system' | 'user'; content: string }> {
  const { workspaceName, candidates, skippedNames } = input
  const system = [
    'You plan the scan scope of ONE cross-project code knowledge graph for a workspace.',
    'You only receive directory metadata (names, counts, sizes, markers, sample relative file names); you never see file contents.',
    'Decide which candidate top-level directories belong in the graph. Respond with strict JSON only.',
  ].join(' ')

  const lines: string[] = []
  lines.push(`Workspace name: ${workspaceName}`)
  lines.push('')
  if (skippedNames.length > 0) {
    lines.push(
      `RULE-SKIPPED DIRECTORIES (${skippedNames.length}) — already excluded by deterministic rules; you cannot override them and must not return them as decisions:`
    )
    for (const name of skippedNames) lines.push(`- ${name}`)
  } else {
    lines.push('RULE-SKIPPED DIRECTORIES (0) — none.')
  }
  lines.push('')
  lines.push(`CANDIDATE DIRECTORIES (${candidates.length}) — each may be included (kept in the graph) or excluded (skipped):`)
  for (let index = 0; index < candidates.length; index += 1) {
    const stats = candidates[index]
    const total = stats.bytes
    lines.push(`${index + 1}. path: ${JSON.stringify(stats.path)}`)
    lines.push(
      `   files: ${formatCount(stats.files)} / ${formatSize(stats.bytes)}; code: ${formatCount(stats.codeFiles)} files / ${formatSize(stats.codeBytes)} (${formatPercent(stats.codeBytes, total)} of bytes); docs: ${formatCount(stats.docFiles)} files / ${formatSize(stats.docBytes)}; images: ${formatCount(stats.imageFiles)} files / ${formatSize(stats.imageBytes)}; binary: ${formatSize(stats.binaryBytes)} (${formatPercent(stats.binaryBytes, total)})`
    )
    if (stats.markers.length > 0) lines.push(`   markers: ${stats.markers.join(', ')}`)
    if (stats.samples.length > 0) lines.push(`   sample files: ${stats.samples.join(', ')}`)
  }
  lines.push('')
  lines.push('Decision guidance:')
  lines.push('- Keep real, active project repositories: source code, configuration and meaningful documentation.')
  lines.push('- Exclude old demos, generated or asset dumps, tool or vendor installs, datasets and models, temporary scratch directories, and duplicate or archived projects.')
  lines.push('- Do not exclude a directory just because it is medium-sized. Prefer "include" when unsure.')
  lines.push('- A directory omitted from "decisions" is included by default.')
  lines.push('')
  lines.push('Return strict JSON only (no markdown fences, no commentary) with this exact shape:')
  lines.push(
    '{"summary":"one or two concise English sentences","decisions":[{"path":"<exact candidate directory name>","action":"include" or "exclude","reason":"short label","detail":"one concise English sentence"}]}'
  )
  lines.push(
    'Rules: "path" must be exactly one of the candidate directory names above (never a rule-skipped name); "action" must be "include" or "exclude". Return at most one decision per candidate.'
  )

  return [
    { role: 'system', content: system },
    { role: 'user', content: lines.join('\n') },
  ]
}

function extractMessageContent(envelope: unknown): string | undefined {
  if (!envelope || typeof envelope !== 'object') return undefined
  const choices = (envelope as { choices?: unknown }).choices
  if (!Array.isArray(choices) || choices.length === 0) return undefined
  const first = choices[0]
  if (!first || typeof first !== 'object') return undefined
  const message = (first as { message?: unknown }).message
  if (!message || typeof message !== 'object') return undefined
  const content = (message as { content?: unknown }).content
  if (typeof content === 'string') return content
  if (content && typeof content === 'object') return JSON.stringify(content)
  return undefined
}

function parseModelJson(content: string): unknown {
  let text = content.trim()
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text)
  if (fence) text = fence[1].trim()
  try {
    return JSON.parse(text)
  } catch {
    // Fall through to the brace-extraction fallback below.
  }
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(text.slice(start, end + 1))
    } catch {
      // Fall through to the validation error below.
    }
  }
  throw new Error('AI response content is not valid JSON')
}

function validatePayload(
  payload: unknown,
  candidates: ScopeDirStats[]
): { summary: string; decisions: ScopeAiDecision[] } {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('AI response must be a JSON object')
  }
  const record = payload as Record<string, unknown>
  const rawDecisions = record.decisions
  if (!Array.isArray(rawDecisions)) {
    throw new Error('AI response "decisions" must be an array')
  }
  const candidateNames = new Set(candidates.map((candidate) => candidate.path))
  const seen = new Set<string>()
  const decisions: ScopeAiDecision[] = []
  for (const raw of rawDecisions) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const item = raw as Record<string, unknown>
    if (typeof item.path !== 'string') continue
    const name = item.path.trim()
    // Unknown, duplicate, and non-candidate paths (including hard-skipped dirs) are ignored.
    if (!name || seen.has(name) || !candidateNames.has(name)) continue
    const action = item.action
    if (action !== 'include' && action !== 'exclude') continue
    seen.add(name)
    const reason = boundText(item.reason, MAX_REASON_CHARS).replace(/[:\s]+$/, '')
    const detailText = boundText(item.detail, MAX_DETAIL_CHARS)
    const combined = boundText([reason, detailText].filter(Boolean).join(': '), MAX_COMBINED_DETAIL_CHARS)
    const decision: ScopeAiDecision = { path: name, action }
    if (combined) decision.detail = combined
    decisions.push(decision)
  }
  return { summary: boundText(record.summary, MAX_SUMMARY_CHARS), decisions }
}

/**
 * Runs the optional AI scope review.
 *
 * Sends exactly ONE OpenAI-compatible chat-completions request carrying directory
 * metadata only (never file contents and never absolute paths). All failures are
 * reported as `{ status: 'error' }`; this function never throws and never retries.
 */
export async function runAiScopeReview(input: ScopeAiReviewInput): Promise<ScopeAiReview> {
  const options = input.options ?? {}
  const env = input.env ?? process.env
  const usingHostModel = typeof options.generate === 'function'
  const model =
    typeof options.model === 'string' && options.model.trim()
      ? options.model.trim()
      : usingHostModel
        ? 'dsh-host'
        : DEFAULT_MODEL

  if (options.enabled === false) {
    return { status: 'skipped', skippedReason: 'disabled' }
  }
  if (input.candidates.length === 0) {
    return { status: 'skipped', skippedReason: 'no-candidates' }
  }

  const messages = buildMessages(input)
  const startedAt = Date.now()
  const finishFromContent = (content: string): ScopeAiReview => {
    try {
      const payload = parseModelJson(content)
      const parsed = validatePayload(payload, input.candidates)
      return {
        status: 'ok',
        model,
        decisions: parsed.decisions,
        ...(parsed.summary ? { rationale: parsed.summary } : {}),
        durationMs: Math.max(0, Date.now() - startedAt),
      }
    } catch (error) {
      return {
        status: 'error',
        model,
        error: boundText(`AI response rejected: ${errorMessage(error)}`, MAX_ERROR_CHARS) || 'AI review failed',
        durationMs: Math.max(0, Date.now() - startedAt),
      }
    }
  }

  // Prefer the DSH host's own configured model when available: no separate key needed.
  if (usingHostModel) {
    try {
      const content = await options.generate!({ system: messages[0].content, user: messages[1].content })
      return finishFromContent(content)
    } catch (error) {
      return {
        status: 'error',
        model,
        error: boundText(`AI request failed: ${errorMessage(error)}`, MAX_ERROR_CHARS) || 'AI review failed',
        durationMs: Math.max(0, Date.now() - startedAt),
      }
    }
  }

  const keyEnvName =
    typeof options.apiKeyEnv === 'string' && options.apiKeyEnv.trim()
      ? options.apiKeyEnv.trim()
      : DEFAULT_API_KEY_ENV
  const rawKey = env[keyEnvName]
  const apiKey = typeof rawKey === 'string' ? rawKey.trim() : ''
  if (!apiKey) {
    return { status: 'skipped', skippedReason: 'no-api-key' }
  }

  const injectedFetch = options.fetchImpl
  const fetchImpl: typeof fetch | undefined =
    typeof injectedFetch === 'function' ? injectedFetch : globalThis.fetch
  if (typeof fetchImpl !== 'function') {
    return { status: 'error', model, error: 'fetch is not available in this runtime' }
  }

  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.floor(options.timeoutMs)
      : DEFAULT_TIMEOUT_MS
  const envBaseUrl = typeof env.DEEPSEEK_BASE_URL === 'string' ? env.DEEPSEEK_BASE_URL.trim() : ''
  const baseUrl =
    (typeof options.baseUrl === 'string' && options.baseUrl.trim()) || envBaseUrl || DEFAULT_BASE_URL
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`

  const body = {
    model,
    messages,
    temperature: 0,
    max_tokens: MAX_TOKENS,
    response_format: { type: 'json_object' },
    stream: false,
  }

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  const fail = (message: string): ScopeAiReview => ({
    status: 'error',
    model,
    error: boundText(message, MAX_ERROR_CHARS) || 'AI review failed',
    durationMs: Math.max(0, Date.now() - startedAt),
  })

  try {
    let response: Response
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
    } catch (error) {
      if (timedOut || controller.signal.aborted) return fail(`AI request timed out after ${timeoutMs} ms`)
      return fail(`AI request failed: ${errorMessage(error)}`)
    }

    let responseText = ''
    try {
      responseText = await response.text()
    } catch (error) {
      if (timedOut || controller.signal.aborted) return fail(`AI request timed out after ${timeoutMs} ms`)
      return fail(`AI response could not be read: ${errorMessage(error)}`)
    }

    if (!response.ok) {
      const snippet = boundText(responseText, MAX_BODY_SNIPPET_CHARS)
      return fail(`AI endpoint returned HTTP ${response.status}${snippet ? `: ${snippet}` : ''}`)
    }

    let envelope: unknown
    try {
      envelope = JSON.parse(responseText)
    } catch {
      return fail('AI endpoint returned a non-JSON response')
    }

    const content = extractMessageContent(envelope)
    if (content === undefined) return fail('AI response is missing choices[0].message.content')

    return finishFromContent(content)
  } finally {
    clearTimeout(timer)
  }
}
