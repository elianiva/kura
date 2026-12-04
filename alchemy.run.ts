import * as Cloudflare from '@alchemy.run/cloudflare'
import { sentryRollupPlugin } from '@sentry/rollup-plugin'
import * as Alchemy from 'alchemy'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { Stage } from 'alchemy/Stage'
import { ADMIN_API_PREFIX, ADMIN_PAGE_PREFIX, API_WORKER_PATHS, MCP_PATH } from '@kura/rpc'

// The Sentry SDK in the API and website Workers needs AsyncLocalStorage. Since
// 2026-08-04, `nodejs_compat` is on by default, and workerd refuses the flag.
const compatibility = { date: '2026-10-08' }

/**
 * Sentry is optional. The browser inlines the DSN at build time; the Workers
 * get it as a plain-text binding. A stage without a DSN ships with Sentry off.
 * `VITE_SENTRY_RELEASE` (the commit) is the release all three report.
 */
const sentryDsn = process.env.VITE_SENTRY_DSN ?? ''
const sentryRelease = process.env.VITE_SENTRY_RELEASE ?? ''
const sentryEnv = {
  ...(sentryDsn && { SENTRY_DSN: sentryDsn }),
  ...(sentryRelease && { SENTRY_RELEASE: sentryRelease }),
}

/**
 * Source maps for the API Worker. The website build uploads its own through the
 * Sentry plugin in `apps/web/vite.config.ts`. Both need `SENTRY_AUTH_TOKEN`, and
 * read `SENTRY_ORG` and `SENTRY_PROJECT` from the environment. Without all three,
 * nothing uploads.
 */
const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN
const sentryUpload =
  sentryAuthToken !== undefined &&
  process.env.SENTRY_ORG !== undefined &&
  process.env.SENTRY_PROJECT !== undefined
const apiBuild = {
  build: {
    input: {
      plugins: sentryUpload
        ? [
            sentryRollupPlugin({
              authToken: sentryAuthToken,
              ...(sentryRelease ? { release: { name: sentryRelease } } : {}),
            }),
          ]
        : [],
    },
  },
}

/**
 * Per-IP limits at the website Worker, before a request reaches the API. A
 * single app rarely makes more than a handful of API calls a minute. Change the
 * namespace IDs to values that are unique in your Cloudflare account.
 */
const rateLimits = {
  RATE_LIMIT_API: Cloudflare.RateLimit('RateLimitApi', {
    namespaceId: 7401,
    simple: { limit: 60, period: 60 },
  }),
}

/**
 * Cloudflare Workers Observability, configured on the host resources only.
 * Sampling at 0.1 keeps one request in ten, enough for a starter and a launch
 * spike. Sentry owns traces, so Cloudflare's are off: they would record every
 * request a second time. Raise the log rate while you debug a specific request.
 */
const observability = {
  enabled: true,
  headSamplingRate: 0.1,
  logs: { enabled: true, invocationLogs: true, headSamplingRate: 0.1, persist: true },
  traces: { enabled: false },
}

/** The production hostname. Only the `prod` stage attaches it. */
const DOMAIN = 'kura.elianiva.com'

/**
 * Cloudflare Access protects the admin page and the admin API, and nothing else:
 * visitors read the public pages without signing in. `ACCESS_TEAM_DOMAIN` is the
 * Zero Trust team hostname (`<team>.cloudflareaccess.com`). `OWNER_EMAIL` is the
 * one address the policy lets in.
 */
/**
 * Redirect URIs an MCP client may register through dynamic client registration
 * on the MCP Access application. Any `localhost` and `127.0.0.1` URI is allowed
 * as well, which covers Claude Code, the MCP Inspector, and VS Code's loopback
 * flow. Add a client's callback here and deploy; custom schemes must match
 * exactly. See docs/deploy.md.
 */
const MCP_REDIRECT_URIS = [
  // Claude (web, desktop, and mobile custom connectors).
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
  // Cursor: the desktop app uses localhost:8787; older releases use the custom scheme.
  'https://cursor.com/agents/mcp/oauth/callback',
  'cursor://anysphere.cursor-mcp/oauth/callback',
  // VS Code, when it does not use its loopback flow.
  'https://vscode.dev/redirect',
  'https://insiders.vscode.dev/redirect',
  // ChatGPT connectors: a stable callback, or one per connection.
  'https://chatgpt.com/connector_platform_oauth_redirect',
  'https://chatgpt.com/connector/oauth/*',
  // Amp on the web (ampcode.com MCP server settings): a shared callback, or one per client.
  'https://ampcode.com/auth/mcp/callback',
  'https://ampcode.com/auth/mcp/callback/*',
  // Executor (executor.sh).
  'https://executor.sh/api/oauth/callback',
]

const requireEnv = (name: string) =>
  Effect.gen(function* () {
    const value = process.env[name]
    if (value) return value
    return yield* Effect.die(new Error(`${name} is required for the prod stage.`))
  })

const state = Layer.unwrap(
  Effect.gen(function* () {
    const dev = yield* Alchemy.ALCHEMY_DEV.pipe(Effect.orDie)
    return dev ? Alchemy.localState() : Cloudflare.state()
  }),
)

export default Alchemy.Stack(
  'kura',
  { providers: Cloudflare.providers(), state },
  Effect.gen(function* () {
    const stage = yield* Stage
    const dev = yield* Alchemy.ALCHEMY_DEV.pipe(Effect.orDie)
    const prod = stage === 'prod'

    const Database = yield* Cloudflare.D1.Database('Database', {
      migrations: './apps/backend/migrations',
    })

    // The API Worker verifies the Access token itself, so a mistake in the
    // Access application cannot expose the admin API. A stage without Access
    // refuses every admin call. Local dev skips Access and names a fake owner.
    const teamDomain = prod ? yield* requireEnv('ACCESS_TEAM_DOMAIN') : undefined
    // The token's issuer is `https://<team>.cloudflareaccess.com`. Any other value
    // makes the API Worker refuse every admin call, so fail the deploy instead.
    if (teamDomain !== undefined && !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(teamDomain))
      return yield* Effect.die(
        new Error('ACCESS_TEAM_DOMAIN must look like team.cloudflareaccess.com, without https://.'),
      )
    const ownerEmail = prod ? yield* requireEnv('OWNER_EMAIL') : undefined
    const access =
      teamDomain && ownerEmail
        ? yield* Cloudflare.Access.Application('Admin', {
            type: 'self_hosted',
            name: 'Kura admin',
            destinations: [
              { type: 'public', uri: `${DOMAIN}${ADMIN_PAGE_PREFIX}` },
              { type: 'public', uri: `${DOMAIN}${ADMIN_API_PREFIX}` },
            ],
            policies: [{ decision: 'allow', name: 'Owner', include: [{ email: ownerEmail }] }],
            sessionDuration: '24h',
          })
        : undefined
    // A second application for the MCP server, with its own audience: an admin
    // token is refused on /mcp and an MCP token is refused on the admin API.
    // Managed OAuth makes Access the authorization server for MCP clients.
    const mcpAccess =
      teamDomain && ownerEmail
        ? yield* Cloudflare.Access.Application('Mcp', {
            type: 'self_hosted',
            name: 'Kura MCP',
            destinations: [{ type: 'public', uri: `${DOMAIN}${MCP_PATH}` }],
            policies: [{ decision: 'allow', name: 'Owner', include: [{ email: ownerEmail }] }],
            sessionDuration: '24h',
            oauthConfiguration: {
              enabled: true,
              // Short access tokens; the client refreshes them for two weeks.
              grant: { accessTokenLifetime: '15m', sessionDuration: '336h' },
              dynamicClientRegistration: {
                enabled: true,
                allowAnyOnLocalhost: true,
                allowAnyOnLoopback: true,
                allowedUris: MCP_REDIRECT_URIS,
              },
            },
          })
        : undefined

    const ApiWorker = Cloudflare.Worker('Api', {
      main: './apps/backend/src/worker.ts',
      // A stable local URL for the service binding. The website takes 5173.
      dev: { port: 1337 },
      env: {
        DB: Database,
        ...(teamDomain &&
          access &&
          mcpAccess && {
            ACCESS_TEAM_DOMAIN: teamDomain,
            ACCESS_AUD: access.aud,
            ACCESS_MCP_AUD: mcpAccess.aud,
          }),
        ...(dev && { ACCESS_DEV_EMAIL: 'owner@kura.local' }),
        ...sentryEnv,
      },
      ...apiBuild,
      compatibility,
      observability,
      // The website reaches the API through its service binding only. Remove
      // this when the API needs its own public URL or custom domain.
      workersDev: false,
    })
    const Website = Cloudflare.Website.Vite('Website', {
      rootDir: 'apps/web',
      main: 'src/worker.ts',
      dev: { port: 5173 },
      env: { API: ApiWorker, ...sentryEnv, ...rateLimits },
      assets: {
        notFoundHandling: 'single-page-application',
        // The API, the MCP server, OAuth discovery, and the text views of the
        // public pages go to the website Worker, which hands them to the API.
        runWorkerFirst: [...API_WORKER_PATHS, '/assets/*'],
      },
      ...(prod && { domain: { name: DOMAIN } }),
      compatibility,
      observability,
    })

    yield* ApiWorker
    const website = yield* Website
    return { url: website.url }
  }),
)
