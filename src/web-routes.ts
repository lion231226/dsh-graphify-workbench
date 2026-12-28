import type { Context } from '@deepseek-ai/cordis'
import type { Config } from './config.ts'
import type { ProjectResolver } from './project-resolver.ts'

export interface WebRoutesDeps {
  config: Config
  resolver: ProjectResolver
  logger?: { debug?(...args: unknown[]): void; info?(...args: unknown[]): void; warn?(...args: unknown[]): void }
}

/** PLACEHOLDER: ui-dev replaces this module. */
export function registerGraphifyWebRoutes(_ctx: Context, _deps: WebRoutesDeps): () => void {
  return () => {}
}
