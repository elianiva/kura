# Deploy

Alchemy deploys the website Worker and the API Worker as one stack. The website
Worker reaches the API through a service binding, so the API has no public URL.
This page covers the first deploy and the manual CI workflow.

## Prerequisites

- Node.js 26 or newer and pnpm 12.
- A Cloudflare account and an API token. The token needs Workers Scripts: Edit
  for the default stack. Add D1: Edit when you add the database, and the
  permissions for R2 or Durable Objects when you add those resources.
- A zone in the same account if you attach a custom domain.
- The account ID. Find it in the Cloudflare dashboard.

For a local deploy, authenticate Alchemy with its login flow or export the two
variables the CLI reads:

```sh
export CLOUDFLARE_API_TOKEN=...
export CLOUDFLARE_ACCOUNT_ID=...
```

Do not commit either value.

## First deploy

```sh
pnpm deploy
```

`pnpm deploy` runs `alchemy deploy --stage prod`. The first run creates the
state store, then the Workers. Alchemy may ask before it updates the state store.
In CI, `--yes` accepts that prompt:

```sh
pnpm exec alchemy deploy --stage prod --yes
```

The first deploy prints the `workers.dev` URL of the website. Open it, then call
the API from the app. The API Worker stays private because
`alchemy.run.ts` sets `workersDev: false`.

## State

`Cloudflare.state()` keeps the stack state in a state-store Worker in the same
Cloudflare account. The first deploy bootstraps it. Later deploys and CI read it
through the same account credentials.

Do not delete the state store while the stack exists. A lost state store makes
Alchemy treat every resource as new. If you need to move state, follow the
Alchemy state documentation instead of removing the resource by hand.

## Deploy from CI

The `deploy` job in `.github/workflows/ci.yml` runs on every push to `main`,
after `check`, `typecheck`, `test`, and `build` pass. A pull request never
deploys. Run the `CI` workflow by hand on `main` to redeploy the current commit.

Add these repository secrets (or variables, where the workflow allows) before
the first push to `main`:

| Name                                                                   | Purpose                                                                                                                                                                              |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CLOUDFLARE_API_TOKEN`                                                 | Workers Scripts: Edit, D1: Edit, Access: Apps and Policies: Edit, Workers Routes and DNS: Edit for the zone. The Access permission also covers managed OAuth on the MCP application. |
| `CLOUDFLARE_ACCOUNT_ID`                                                | The account ID.                                                                                                                                                                      |
| `OWNER_EMAIL`                                                          | The one address Cloudflare Access lets into `/admin` and `/mcp`.                                                                                                                     |
| `ACCESS_TEAM_DOMAIN`                                                   | The Zero Trust team hostname, such as `team.cloudflareaccess.com` (not your own domain). The deploy refuses any other shape.                                                         |
| `VITE_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | Optional. Without them Sentry stays off.                                                                                                                                             |

Create an environment named `production` in the repository settings. Add a
required reviewer there if you want a human gate before each deploy.

The prod stage fails when `OWNER_EMAIL` or `ACCESS_TEAM_DOMAIN` is missing, so a
misconfigured deploy never ships an unprotected admin area.

## Custom domain

The `prod` stage attaches `kura.elianiva.com` to the website Worker through the
`DOMAIN` constant in `alchemy.run.ts`. The `elianiva.com` zone must already
exist in the Cloudflare account. The API Worker keeps `workersDev: false`.

## Cloudflare Access

Access protects `/admin`, `/api/admin`, and `/mcp`. Public pages, their Markdown
pages, `/api/rpc`, and the OAuth discovery paths stay open. `alchemy.run.ts`
declares two self-hosted Access applications, each with a single allow policy for
`OWNER_EMAIL`:

- **Kura admin** covers `/admin` and `/api/admin`. Its audience is `ACCESS_AUD`.
- **Kura MCP** covers `/mcp` and has managed OAuth on. Its audience is
  `ACCESS_MCP_AUD`. Access tokens last 15 minutes; the client refreshes them for
  two weeks before the owner signs in again.

The API Worker verifies the Access token on every admin call and every `/mcp`
request, each against its own application's audience, so a token for one is
refused by the other. Under `alchemy dev`, Access is skipped for both and the
owner is `owner@kura.local`.

### MCP clients and redirect URIs

With managed OAuth, Access is the authorization server: it serves discovery,
dynamic client registration, PKCE, and refresh. Kura stores no token. A client
may register only these redirect URIs:

- Any `localhost` or `127.0.0.1` URI, on any port. This covers Claude Code,
  Cursor's desktop app (`localhost:8787`), VS Code (`127.0.0.1:33418`), and the
  MCP Inspector.
- The list in `MCP_REDIRECT_URIS` in `alchemy.run.ts`: Claude
  (`claude.ai` and `claude.com`), Cursor's web callback and its older
  `cursor://` scheme, `vscode.dev`, ChatGPT, Amp on the web
  (`https://ampcode.com/auth/mcp/callback` and `.../callback/*`), and Executor
  (`https://executor.sh/api/oauth/callback`).

Access refuses any other URI when the client registers, with
`redirect_uri is not allowed by the account configuration`. The client shows its
own error, such as Amp's "Kura does not accept sign-in from Amp on the web".

To allow another client:

1. Find the `redirect_uri` it registers. Look in the client's docs or its
   published client metadata, or in the address bar of the failed sign-in.
2. Check that Access refuses it now. Replace `<uri>` and run:

   ```sh
   curl -s -X POST https://elianiva.cloudflareaccess.com/cdn-cgi/access/oauth/registration \
     -H 'content-type: application/json' \
     -d '{"client_name":"probe","redirect_uris":["<uri>"],"token_endpoint_auth_method":"none"}'
   ```

3. Add it to `MCP_REDIRECT_URIS`, push to `main`, and wait for the deploy.
4. Run the same command again. It now answers `201` with a `client_id`.

An `https` URI may end in `/*`; a custom scheme must match exactly.

### Connect an agent

Use `https://kura.elianiva.com/mcp` as the server URL. The client opens a
browser for the Access sign-in, then lists the tools.

- **Claude** (web, desktop, mobile): Settings > Connectors > Add custom
  connector, and paste the URL.
- **Claude Code**: `claude mcp add --transport http kura https://kura.elianiva.com/mcp`.
- **Cursor**: add `{ "mcpServers": { "kura": { "url": "https://kura.elianiva.com/mcp" } } }`
  to `~/.cursor/mcp.json`.
- **VS Code**: run **MCP: Add Server**, choose HTTP, and paste the URL.
- **Amp**: in [MCP server settings](https://ampcode.com/settings/mcp-servers),
  click **Add MCP Server** and paste the URL.

### Check OAuth after a deploy

Managed OAuth discovery and registration happen at the Cloudflare edge, so only a
deployed stack can prove them:

```sh
# Access, not the Worker, should answer 401 with a WWW-Authenticate header.
curl -si -X POST https://kura.elianiva.com/mcp | sed -n '1,/^\r$/p'
# Discovery must be reachable without a token. A `kura-metadata: fallback`
# header means the Worker answered instead of Access.
curl -si https://kura.elianiva.com/.well-known/oauth-authorization-server
curl -si https://kura.elianiva.com/.well-known/oauth-protected-resource/mcp
# The admin token must not open /mcp: with a browser cookie for /admin, a
# request to /mcp still answers 401.
```

Then connect with the MCP Inspector (`npx @modelcontextprotocol/inspector`) or
Claude Code and call `get_library`.

## Secrets and environment variables

Read secrets in `alchemy.run.ts` with `process.env`, then pass them to the Worker
`env` or to the build. A `VITE_` variable is inlined at build time, so it is
public. Do not put a secret behind a `VITE_` prefix.

Fail a production deploy when a required value is missing:

```ts
if (stage === 'prod' && process.env.SOME_KEY === undefined)
  return yield * Effect.die(new Error('SOME_KEY is required for the prod stage.'))
```

Add the variable to the deploy workflow's `env` block, or to the `production`
environment secrets.

## Rollback

Redeploy the commit that worked. The manual workflow checks out the selected
commit, and Alchemy applies the previous stack state. Do not run
`alchemy destroy` against production without a backup plan.

After a deploy, check the website URL, the Workers logs, and the RPC call from
the app. [Production](production.md) lists the settings to review before real
traffic.
