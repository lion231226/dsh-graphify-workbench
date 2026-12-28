import type { Config } from './config.ts'

export interface CliOpRequest {
  operation: string
  args: string[]
  cwd: string
  signal?: AbortSignal
  timeoutMs?: number
  env?: Record<string, string>
}

export interface CliOpResult {
  ok: boolean
  text: string
  exitCode: number | null
}

export interface BuildRequest {
  mode: 'code' | 'update' | 'full'
  projectRoot: string
  flags?: string[]
  signal?: AbortSignal
}

/** PLACEHOLDER: feature-dev replaces this module. */
export async function runGraphifyCli(_config: Config, _request: CliOpRequest): Promise<CliOpResult> {
  return { ok: false, text: 'graphify CLI operations are not wired in this build.', exitCode: null }
}

export async function runGraphifyBuild(_config: Config, _request: BuildRequest): Promise<CliOpResult> {
  return { ok: false, text: 'graphify build operations are not wired in this build.', exitCode: null }
}

export async function runGraphifyExport(
  _config: Config,
  _request: { format: string; projectRoot: string; flags?: string[]; signal?: AbortSignal }
): Promise<CliOpResult> {
  return { ok: false, text: 'graphify export operations are not wired in this build.', exitCode: null }
}

export async function runGraphifyCliCommand(
  _config: Config,
  _input: string,
  _projectRoot: string,
  _signal?: AbortSignal
): Promise<CliOpResult> {
  return { ok: false, text: 'graphify command routing is not wired in this build.', exitCode: null }
}
