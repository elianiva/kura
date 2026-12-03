import * as Sentry from '@sentry/cloudflare'
import { handlerFor, type Env } from './handler.ts'
import { accessVerifier } from './platform/access.ts'
import { d1BookmarkStore } from './platform/d1-bookmark-store.ts'
import { d1PublishingStore } from './platform/d1-publishing-store.ts'
import { pageFetcher } from './platform/page-fetcher.ts'

export type { Env }

/** Built from the bindings once, then reused for every request the isolate serves. */
let built: Readonly<{ env: Env; handler: ReturnType<typeof handlerFor> }> | undefined

const handlerForEnv = (env: Env) => {
  if (built?.env !== env) {
    built = {
      env,
      handler: handlerFor({
        store: d1PublishingStore(env.DB),
        bookmarks: d1BookmarkStore(env.DB),
        fetcher: pageFetcher(),
        verifier: accessVerifier({
          teamDomain: env.ACCESS_TEAM_DOMAIN,
          aud: env.ACCESS_AUD,
          devEmail: env.ACCESS_DEV_EMAIL,
        }),
        mcpVerifier: accessVerifier({
          teamDomain: env.ACCESS_TEAM_DOMAIN,
          aud: env.ACCESS_MCP_AUD,
          devEmail: env.ACCESS_DEV_EMAIL,
        }),
        teamDomain: env.ACCESS_TEAM_DOMAIN,
      }),
    }
  }
  return built.handler
}

export default Sentry.withSentry(
  (env: Env) => ({
    dsn: env.SENTRY_DSN,
    release: env.SENTRY_RELEASE,
    // Sentry owns traces; Cloudflare Workers Observability keeps logs only (see `alchemy.run.ts`).
    // A request follows the browser's choice; one without a trace header is sampled on its own.
    tracesSampler: ({ parentSampled }) => parentSampled ?? 0.1,
    initialScope: { tags: { service: 'api-worker' } },
  }),
  {
    // The incoming request carries the browser's trace headers. The service binding passes the
    // same headers on, so one trace covers the browser, the website Worker, and the API Worker.
    fetch: (request: Request, env: Env) => handlerForEnv(env).handler(request),
  },
)
