import type { Context } from '@deepseek-ai/cordis'
import type { Config } from './config.ts'
import type { ProjectResolver } from './project-resolver.ts'

export interface CliToolsDeps {
  config: Config
  resolver: ProjectResolver
  logger?: { debug?(...args: unknown[]): void; info?(...args: unknown[]): void; warn?(...args: unknown[]): void }
}

/** PLACEHOLDER: feature-dev replaces this module with graphify_build/export/lookup/advanced tools. */
export function registerCliTools(_ctx: Context, _deps: CliToolsDeps): () => void {
  return () => {}
}
