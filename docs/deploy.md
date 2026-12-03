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

| Name                                                                   | Purpose                                                                                                                      |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`                                                 | Workers Scripts: Edit, D1: Edit, Access: Apps and Policies: Edit, Workers Routes and DNS: Edit for the zone.                 |
| `CLOUDFLARE_ACCOUNT_ID`                                                | The account ID.                                                                                                              |
| `OWNER_EMAIL`                                                          | The one address Cloudflare Access lets into `/admin`.                                                                        |
| `ACCESS_TEAM_DOMAIN`                                                   | The Zero Trust team hostname, such as `team.cloudflareaccess.com` (not your own domain). The deploy refuses any other shape. |
| `VITE_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | Optional. Without them Sentry stays off.                                                                                     |

Create an environment named `production` in the repository settings. Add a
required reviewer there if you want a human gate before each deploy.

The prod stage fails when `OWNER_EMAIL` or `ACCESS_TEAM_DOMAIN` is missing, so a
misconfigured deploy never ships an unprotected admin area.

## Custom domain

The `prod` stage attaches `kura.elianiva.com` to the website Worker through the
`DOMAIN` constant in `alchemy.run.ts`. The `elianiva.com` zone must already
exist in the Cloudflare account. The API Worker keeps `workersDev: false`.

## Cloudflare Access

Access protects `/admin` and `/api/admin` only. Public pages and `/api/rpc` stay
open. `alchemy.run.ts` declares one self-hosted Access application with a single
allow policy for `OWNER_EMAIL`. The API Worker also verifies the Access token on
every admin call, against `ACCESS_TEAM_DOMAIN` and the application's audience.
Under `alchemy dev`, Access is skipped and the owner is `owner@kura.local`.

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
