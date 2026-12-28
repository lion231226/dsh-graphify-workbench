import type { Context } from '@deepseek-ai/cordis'
import type { Config } from './config.ts'
import type { ProjectResolver } from './project-resolver.ts'

/** PLACEHOLDER: indexer-dev replaces this module. */
export function registerAutoIndex(
  _ctx: Context,
  _deps: {
    config: Config
    resolver: ProjectResolver
    logger?: { debug?(...args: unknown[]): void; info?(...args: unknown[]): void; warn?(...args: unknown[]): void }
  }
): () => void {
  return () => {}
}
