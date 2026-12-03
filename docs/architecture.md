# Architecture

## Runtime boundaries

`apps/web` and `apps/backend` are separate deployable applications. The browser sends requests to the website origin. The website Worker forwards `/api/*`, `/mcp`, the OAuth discovery paths, and the text views of the public pages to the API Worker through an Alchemy-managed service binding. Alchemy deploys both Workers in one stack.

```text
Browser / Effect UI
       │ same-origin /api/rpc
       ▼
Website Worker ── service binding ──► API Worker
                                           │
                                           ▼
                                      Effect RPC
                                           │
                                           ▼
                                      packages/rpc
```

The service binding is a deployment concern. Business handlers must not depend on Cloudflare types or bindings. The root `alchemy.run.ts` owns all resource declarations. Each app exposes a plain `src/worker.ts` runtime entry module; these modules do not import Alchemy or declare infrastructure.

## Request routing

`packages/rpc/src/paths.ts` owns every path the API Worker serves: `API_PREFIX`, the RPC paths, `MCP_PATH`, the Markdown suffix, and `API_WORKER_PATHS`, the list of `runWorkerFirst` rules. `alchemy.run.ts` passes that list to the website, so the paths the API serves and the paths the deployment routes cannot drift apart. `apps/web/src/worker.test.ts` checks which paths match.

| Path                                                                                   | Served by                                     |
| -------------------------------------------------------------------------------------- | --------------------------------------------- |
| `/api/rpc`, `/api/admin/rpc`                                                           | Effect RPC (`handler.ts`)                     |
| `/mcp`                                                                                 | MCP server (`mcp.ts`), after the Access check |
| `/.well-known/oauth-protected-resource/mcp`, `/.well-known/oauth-authorization-server` | OAuth discovery fallback (`mcp.ts`)           |
| `/index.md`, `/c/:slug.md`, `/t/:tag.md`, `/llms.txt`, `/sitemap.xml`, `/robots.txt`   | Text views (`site.ts`)                        |
| `/assets/*`                                                                            | Static assets, through the website Worker     |
| Everything else                                                                        | Static assets and the SPA fallback            |

The website Worker receives only those paths. It applies the per-IP limit to everything it forwards, then hands the request to the API Worker. The SPA routes `/c/:slug` and `/t/:tag` stay static: only the `.md` suffix reaches the API.

The API Worker sets `workersDev: false`. The website origin is its only public surface, so a caller cannot skip the website Worker by addressing the API directly.

## MCP server and agents

`apps/backend/src/mcp.ts` serves `/mcp` with Effect's `McpServer.layerHttpRequestScoped`: each POST runs its own server and leaves nothing behind, which fits a Worker. It speaks MCP `2026-07-28`, which has no sessions. A small adapter in the same file answers the 2025 `initialize` handshake without a session and rewrites later 2025 requests into the 2026 form, so clients that have not moved to 2026 still connect.

Each tool calls `BookmarkOperations` in the bookmarks context, the same service the admin RPC handlers call. No rule lives in the MCP layer; it only names collections by slug and formats results as text for a model.

Before the router sees a request to `/mcp`, the API Worker verifies the `Cf-Access-Jwt-Assertion` header against the MCP Access application's audience. A missing or wrong token gets `401` with `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp"`, so a client can start OAuth even when Access did not answer first.

## Text views

`apps/backend/src/site.ts` serves the Markdown pages, `/llms.txt`, `/sitemap.xml`, and `/robots.txt`. The renderers in `contexts/publishing/text.ts` take only what `PublishingStore` returns, so they cannot show a private collection or an unsorted bookmark. Responses are not cached, so a visibility change shows at once.

## Backend composition

`apps/backend/src/handler.ts` owns the composition of the RPC groups, the MCP
server, the OAuth discovery routes, and the text views. `handlerFor` takes the
stores, the page fetcher, and one Access verifier per application, and returns a
web handler. The default input is the
real set. A test passes a fake layer and never starts the Worker.

A context defines the store interface it needs. `apps/backend/src/platform`
implements it with D1, R2, a Durable Object, or another binding. `handler.ts`
supplies the implementation. `apps/backend/src/worker.ts` stays a thin runtime
entry that builds the handler from its bindings and exports `fetch`.

`apps/backend/src/boundaries.test.ts` enforces three directions: contexts do not
import host adapters, the browser does not import backend code, and the wire
contract does not import either app.

## Rate limits

The website Worker applies a per-IP limit before it reaches the service binding. `RATE_LIMIT_API` is declared in `alchemy.run.ts` and bound to the `Website` env. The worker keys the bucket on `CF-Connecting-IP`, fails open when the binding is missing or throws, and answers a refused request with `429` and `Retry-After`. Change `namespaceId` to a value that is unique in your Cloudflare account.

## Telemetry

Sentry records errors, traces, and profiles. The browser starts it in `apps/web/src/platform/sentry.ts`; both Workers wrap their entries with `Sentry.withSentry`. The Workers need `AsyncLocalStorage`, which the compatibility date in `alchemy.run.ts` turns on. `apps/backend/src/handler.ts` provides the Effect error reporter, tracer, and logger, so a span from a context becomes a Sentry span. `ApiError` is a declared answer and stays out of the issue stream.

Cloudflare Workers Observability keeps logs only, sampled at 0.1. Traces are off so a request is traced once. Set `VITE_SENTRY_DSN` and `VITE_SENTRY_RELEASE` to turn Sentry on; without a DSN the browser and both Workers run with the SDK off. `SENTRY_AUTH_TOKEN` uploads hidden source maps from the build.

The browser sends trace headers to `/api/` only. The website Worker passes them through the service binding, so one trace covers the browser, both Workers, and the API handler.

## Code ownership

- `apps/web/src/app` owns the Effect UI application. Remote data belongs in Effect UI queries, which components declare and the runtime caches. `apps/web/src/platform` owns the RPC client and the browser Sentry setup.
- `apps/backend/src/contexts` is the home for server-side bounded contexts as product vocabulary is discovered. Do not pre-invent product domains in the scaffold.
- `apps/backend/src/platform` owns host adapters: D1 queries, Durable Objects, R2 reads, and the structural types they expose.
- `apps/backend/src/handler.ts` owns RPC composition and the Sentry Effect layers. `apps/backend/src/worker.ts` is the runtime entry that wraps the handler with Sentry.
- `packages/rpc` owns the public wire contract only: Effect RPC groups, request/response schemas, declared errors, and the API path prefix.

## Dependency direction

```text
apps/web ─────────► packages/rpc
apps/backend ─────► packages/rpc
```

The web app must not import backend implementation modules. The RPC package must not import either app. A backend context must not import `apps/backend/src/platform`; it depends on its own store interface. Share the wire contract and the store interface, not internal models.

## Cloudflare scope

The initial stack provisions only the website Worker and API Worker. Add D1, R2, Access, Durable Objects, or other Cloudflare services only when a product feature requires them. The example API returns a small static status response and does not imply a persistence choice. [Recipes](recipes.md) shows the D1 path end to end.
