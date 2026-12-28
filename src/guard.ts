import type { Context } from '@deepseek-ai/cordis'
import type { Config } from './config.ts'
import type { ProjectResolver } from './project-resolver.ts'

export interface GraphifyGuardDeps {
  config: Config
  resolver: ProjectResolver
  logger?: { debug?(...args: unknown[]): void; info?(...args: unknown[]): void; warn?(...args: unknown[]): void }
}

/** PLACEHOLDER: guard-dev replaces this module. */
export function registerGraphifyGuard(_ctx: Context, _deps: GraphifyGuardDeps): () => void {
  return () => {}
}
