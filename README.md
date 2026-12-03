# Kura

A public bookmark manager. Save links, organize them into collections, and share
those collections with anyone through a public page. It is similar to
[Raindrop.io](https://raindrop.io) and [Shiori](https://www.shiori.sh).

Visitors read public collections and tags. The owner manages bookmarks,
collections, and tags in `/admin`, behind Cloudflare Access: paste a URL and Kura
reads the page's title, description, and suggested tags into the form. The
owner's agent (Claude, Cursor, VS Code, ChatGPT) can do the same through the MCP
server at `/mcp`, after an OAuth sign-in through Cloudflare Access. Agents that do
not run JavaScript read the public pages as Markdown: start at `/llms.txt`. The
vocabulary and rules are in [CONTEXT.md](CONTEXT.md) and
[docs/domain.md](docs/domain.md).

The website and the API are separate apps. Alchemy composes them into one
deployment, with a service binding routing same-origin API requests to the
backend.

It also includes:

- An Effect RPC client that is already wired into the app.
- Sentry errors, traces, and profiles in the browser, and errors and traces in
  both Workers. Without a DSN the SDK stays off.
- A per-IP rate limit at the website Worker that fails open.
- A D1 store recipe, a platform adapter seam, and a manual deploy workflow.

## Apps and packages

- `apps/web` — Effect UI application, website Worker, and static assets.
- `apps/backend` — Effect RPC handlers, the MCP server, the Markdown pages, the API Worker entry, and the platform adapters.
- `packages/rpc` — the wire contract: RPC groups, schemas, declared errors, and the paths the API Worker serves.

## Get started

Requirements: Node.js 26 or newer and pnpm 12.

```sh
pnpm install
pnpm dev
```

The Alchemy stack creates the website and API Workers.

## Environment

Copy `.env.example` to `.env`. Sentry is optional: without a DSN the browser and
both Workers keep the SDK off. The source-map upload also needs
`SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, and `SENTRY_PROJECT`.

The rate limit is declared in `alchemy.run.ts`. Change its `namespaceId` to a
value that is unique in your Cloudflare account.

## Orbs

The repository ships two executable scripts for Amp orbs. `.agents/setup`
installs the pinned Node.js and pnpm versions if they are missing, copies
`.env.example` to `.env` without overwriting an existing file, installs the
workspace dependencies, and patches Oxlint with the Effect rules. `.agents/resume`
repairs the Git hooks, the Oxlint patch, and a missing `.env` after an orb wakes.
It does not reinstall dependencies.

## Verify a change

```sh
pnpm check
pnpm typecheck
pnpm test
pnpm build
```

`pnpm check` formats and lints through Vite+; the other scripts run through Turbo. Pre-commit runs `pnpm check`, and pre-push runs the typecheck and the tests.

## Deploy

`pnpm deploy` deploys the default stack to Cloudflare with the `prod` stage. Read
[Deploy](docs/deploy.md) for the token, state store, custom domain, and the CI
deploy job.

The API Worker has no `workers.dev` URL. The website reaches it through its service binding, so the RPC endpoint has one public origin. Remove `workersDev: false` in `alchemy.run.ts` when the API needs its own URL or custom domain.

## Design notes

- Read [Architecture](docs/architecture.md) for app, backend, and RPC boundaries.
- Read [Tooling](docs/tooling.md) for Vite+, Turbo, `tsrs`, and Oxfmt/Oxlint responsibilities.
- Read [Guardrails](docs/guardrails.md) for the rules and the checks that enforce them.
- Read [Adding a feature](docs/extending.md) for the path from contract to handler to UI.
- Read [Recipes](docs/recipes.md) for a D1-backed store and a new binding.
- Read [Production](docs/production.md) for headers, rate limits, error reporting, and launch checks.
- Read [Deploy](docs/deploy.md) for the first deploy and the CI deploy job.

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).
