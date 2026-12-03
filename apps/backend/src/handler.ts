import * as Sentry from '@sentry/cloudflare'
import { layerLogger, layerTracer } from '@sentry/effect'
import { Cause, ErrorReporter, Schema } from 'effect'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as Layer from 'effect/Layer'
import { RpcSerialization, RpcServer } from 'effect/rpc'
import { AdminRpc, ApiError, ADMIN_RPC_PATH, MCP_PATH, PUBLIC_RPC_PATH, PublicRpc } from '@kura/rpc'
import { AccessVerifier, AdminAuthLive } from './contexts/admin/auth.ts'
import { BookmarkHandlers } from './contexts/bookmarks/handlers.ts'
import { BookmarkStore, NewId, PageFetcher } from './contexts/bookmarks/store.ts'
import { PublishingHandlers } from './contexts/publishing/handlers.ts'
import { PublishingStore } from './contexts/publishing/store.ts'
import { McpLive, mcpDiscoveryRoutes, mcpEndpoint } from './mcp.ts'
import type { SqlRunner } from './platform/sql.ts'
import { SiteRoutes } from './site.ts'

/**
 * The bindings the stack gives the API Worker. Sentry is optional: without a DSN
 * the SDK stays off and the Worker still serves the contract.
 */
export type Env = Readonly<{
  DB: SqlRunner
  /**
   * The Access team hostname and the audience tags of the two Access
   * applications: the admin area and the MCP server. Set on the prod stage.
   */
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUD?: string
  ACCESS_MCP_AUD?: string
  /** Set by `alchemy dev` only: skips Access for both applications and names the owner. */
  ACCESS_DEV_EMAIL?: string
  SENTRY_DSN?: string
  SENTRY_RELEASE?: string
}>

/**
 * Sentry gets every failure Effect reports except `ApiError`: it is the declared
 * answer to a bad request, not a fault, so it stays out of the issue list. The
 * reporter hands a pretty-printed copy to its callback, so the decision reads the
 * original cause instead.
 */
const declaredAnswer = (cause: Cause.Cause<unknown>): boolean =>
  cause.reasons.every(
    (reason) =>
      Cause.isInterruptReason(reason) ||
      (Cause.isFailReason(reason) && Schema.is(ApiError)(reason.error)),
  )

const SentryErrors = ErrorReporter.layer(
  [
    ErrorReporter.make(({ cause, error }) => {
      if (declaredAnswer(cause)) return
      Sentry.captureException(error)
    }),
  ],
  { mergeWithExisting: true },
)

/** Effect spans become Sentry spans, and Effect logs reach Sentry next to the console. */
const SentryLive = Layer.mergeAll(SentryErrors, layerTracer, layerLogger)

/**
 * The dependencies the API needs: a store for visitors' reads, the owner's
 * bookmark store and page fetcher, and one verifier per Access application:
 * `verifier` accepts only the admin application's token, `mcpVerifier` only the
 * MCP application's. `teamDomain` names the Access team for OAuth discovery.
 * The Worker supplies the real ones from its bindings. A test passes fakes and
 * never starts the Worker.
 */
export type HandlerInput = Readonly<{
  store: PublishingStore['Service']
  bookmarks: BookmarkStore['Service']
  fetcher: PageFetcher['Service']
  verifier: AccessVerifier['Service']
  mcpVerifier: AccessVerifier['Service']
  teamDomain?: string | undefined
  newId?: NewId['Service']
}>

export const handlerFor = (input: HandlerInput) => {
  const publicApi = RpcServer.layerHttp({
    group: PublicRpc,
    path: PUBLIC_RPC_PATH,
    protocol: 'http',
  }).pipe(
    Layer.provide(PublishingHandlers),
    Layer.provide(Layer.succeed(PublishingStore, input.store)),
  )

  const owner = Layer.mergeAll(
    Layer.succeed(BookmarkStore, input.bookmarks),
    Layer.succeed(PageFetcher, input.fetcher),
    Layer.succeed(NewId, input.newId ?? (() => crypto.randomUUID())),
  )

  const adminApi = RpcServer.layerHttp({
    group: AdminRpc,
    path: ADMIN_RPC_PATH,
    protocol: 'http',
  }).pipe(
    Layer.provide(BookmarkHandlers),
    Layer.provide(AdminAuthLive),
    Layer.provide(Layer.mergeAll(Layer.succeed(AccessVerifier, input.verifier), owner)),
  )

  const site = SiteRoutes.pipe(
    HttpRouter.provideRequest(Layer.succeed(PublishingStore, input.store)),
  )

  const app = HttpRouter.toWebHandler(
    Layer.mergeAll(
      publicApi,
      adminApi,
      site,
      McpLive.pipe(Layer.provide(owner)),
      mcpDiscoveryRoutes(input.teamDomain),
    ).pipe(Layer.provideMerge(RpcSerialization.layerJson), Layer.provide(SentryLive)),
  )

  // The MCP endpoint checks its own Access token before the router sees the request.
  const mcp = mcpEndpoint(input.mcpVerifier, (request) => app.handler(request))

  return {
    handler: (request: Request): Promise<Response> =>
      new URL(request.url).pathname === MCP_PATH ? mcp(request) : app.handler(request),
  }
}
