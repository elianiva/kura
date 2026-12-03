import { Schema } from 'effect'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import { McpProtocol, McpServer, Tool, Toolkit } from 'effect/ai'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as HttpServerRequest from 'effect/http/HttpServerRequest'
import * as HttpServerResponse from 'effect/http/HttpServerResponse'
import {
  ApiError,
  Invalid,
  MCP_PATH,
  MCP_RESOURCE_METADATA_PATH,
  NotFound,
  Visibility,
} from '@kura/rpc'
import { TOKEN_HEADER, type AccessVerifier } from './contexts/admin/auth.ts'
import {
  BookmarkOperations,
  BookmarkOperationsLive,
  type BookmarkPatch,
} from './contexts/bookmarks/operations.ts'
import type { Bookmark, Collection, Library } from './contexts/bookmarks/store.ts'

// ---------------------------------------------------------------------------
// Tools. Each one calls `BookmarkOperations`, so every rule in docs/domain.md
// applies exactly as it does in /admin. Results are plain text for a model.
// ---------------------------------------------------------------------------

const Failure = Schema.Union([Invalid, NotFound, ApiError])

const Id = Schema.String.annotate({
  description: 'The bookmark id, as listed by search_bookmarks.',
})
const Slug = Schema.String.annotate({
  description: 'The collection slug, as listed by get_library.',
})
const TargetCollection = Schema.NullOr(Schema.String).annotate({
  description: 'A collection slug, or null for unsorted. Unsorted bookmarks are always private.',
})
const Tags = Schema.Array(Schema.String).annotate({
  description: 'Tag names. Kura turns each into kebab-case: "Effect UI" becomes "effect-ui".',
})

const tool = <const Name extends string, P extends Schema.Struct.Fields>(
  name: Name,
  description: string,
  parameters: P,
) =>
  Tool.make(name, {
    description,
    parameters: Schema.Struct(parameters),
    success: Schema.String,
    failure: Failure,
  }).annotate(Tool.OpenWorld, false)

const GetLibrary = Tool.make('get_library', {
  description:
    'Lists every collection (slug, name, visibility, bookmark count), every tag with its count, and the number of unsorted bookmarks. Call it first to learn the collection slugs.',
  parameters: Tool.EmptyParams,
  success: Schema.String,
  failure: Failure,
})
  .annotate(Tool.OpenWorld, false)
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Idempotent, true)

const SearchBookmarks = tool(
  'search_bookmarks',
  'Finds bookmarks, newest first. Every given filter must match. Without filters, lists all bookmarks.',
  {
    query: Schema.optionalKey(Schema.String).annotate({
      description: 'Words that must all appear in the title, description, URL, or tags.',
    }),
    tag: Schema.optionalKey(Schema.String).annotate({
      description: 'Only bookmarks with this tag.',
    }),
    collection: Schema.optionalKey(Schema.NullOr(Schema.String)).annotate({
      description: 'Only bookmarks in this collection slug, or null for unsorted bookmarks.',
    }),
    limit: Schema.optionalKey(Schema.Int).annotate({
      description: 'At most this many results. Default 50.',
    }),
  },
)
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Idempotent, true)

const GetBookmark = tool(
  'get_bookmark',
  'Reads one bookmark by its id or by its URL. Give exactly one.',
  {
    id: Schema.optionalKey(Id),
    url: Schema.optionalKey(Schema.String).annotate({ description: 'The saved URL.' }),
  },
)
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Idempotent, true)

const SaveBookmark = tool(
  'save_bookmark',
  'Saves a URL. A URL is unique: if it is already saved, this updates that bookmark and keeps every field you leave out. A new bookmark without a collection is unsorted. Call preview_url first to get the canonical URL, a title, and suggested tags.',
  {
    url: Schema.String.annotate({ description: 'An absolute http or https URL.' }),
    title: Schema.String.annotate({ description: 'Required, not empty.' }),
    description: Schema.optionalKey(Schema.NullOr(Schema.String)),
    tags: Schema.optionalKey(Tags),
    collection: Schema.optionalKey(TargetCollection),
  },
)

const UpdateBookmark = tool(
  'update_bookmark',
  'Changes the given fields of a saved bookmark and keeps the others. Tags replace the current tags.',
  {
    id: Id,
    url: Schema.optionalKey(Schema.String),
    title: Schema.optionalKey(Schema.String),
    description: Schema.optionalKey(Schema.NullOr(Schema.String)),
    tags: Schema.optionalKey(Tags),
    collection: Schema.optionalKey(TargetCollection),
  },
)

const MoveBookmark = tool('move_bookmark', 'Moves a bookmark to a collection, or to unsorted.', {
  id: Id,
  collection: TargetCollection,
}).annotate(Tool.Idempotent, true)

const DeleteBookmark = tool('delete_bookmark', 'Deletes a bookmark. It cannot be undone.', {
  id: Id,
}).annotate(Tool.Idempotent, true)

const CreateCollection = tool(
  'create_collection',
  'Creates a collection. Only bookmarks in a public collection appear on the public site.',
  {
    name: Schema.String,
    slug: Schema.optionalKey(Schema.String).annotate({
      description: 'The URL name. Default: the name in kebab-case.',
    }),
    visibility: Schema.optionalKey(Visibility).annotate({ description: 'Default: private.' }),
  },
).annotate(Tool.Destructive, false)

const UpdateCollection = tool(
  'update_collection',
  'Renames a collection, changes its slug, or sets its visibility. Making it private removes it and its bookmarks from the public site at once.',
  {
    slug: Slug,
    name: Schema.optionalKey(Schema.String),
    newSlug: Schema.optionalKey(Schema.String),
    visibility: Schema.optionalKey(Visibility),
  },
).annotate(Tool.Idempotent, true)

const DeleteCollection = tool(
  'delete_collection',
  'Deletes a collection. Its bookmarks become unsorted; none are deleted.',
  { slug: Slug },
).annotate(Tool.Idempotent, true)

const RenameTag = tool(
  'rename_tag',
  'Renames a tag on every bookmark. If the new name exists, the two tags merge.',
  { from: Schema.String, to: Schema.String },
)

const DeleteTag = tool('delete_tag', 'Removes a tag from every bookmark. The bookmarks stay.', {
  name: Schema.String,
}).annotate(Tool.Idempotent, true)

const PreviewUrl = tool(
  'preview_url',
  'Reads a web page and returns its canonical URL, title, description, and suggested tags. Saves nothing: pass the result to save_bookmark. Private and internal addresses are refused.',
  { url: Schema.String },
)
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, true)

export const KuraTools = Toolkit.make(
  GetLibrary,
  SearchBookmarks,
  GetBookmark,
  SaveBookmark,
  UpdateBookmark,
  MoveBookmark,
  DeleteBookmark,
  CreateCollection,
  UpdateCollection,
  DeleteCollection,
  RenameTag,
  DeleteTag,
  PreviewUrl,
)

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

const where = (bookmark: Bookmark, collections: ReadonlyArray<Collection>) => {
  const c = collections.find((c) => c.id === bookmark.collectionId)
  return c === undefined ? 'unsorted (private)' : `${c.slug} (${c.visibility})`
}

const line = (b: Bookmark, collections: ReadonlyArray<Collection>) =>
  `- id: ${b.id} | ${b.title} | ${b.url} | collection: ${where(b, collections)} | tags: ${b.tags.join(', ') || 'none'}`

const card = (b: Bookmark, collections: ReadonlyArray<Collection>) =>
  [
    `id: ${b.id}`,
    `url: ${b.url}`,
    `title: ${b.title}`,
    `description: ${b.description ?? 'none'}`,
    `tags: ${b.tags.join(', ') || 'none'}`,
    `collection: ${where(b, collections)}`,
    `saved: ${b.createdAt}`,
  ].join('\n')

const overview = (library: Library) =>
  [
    `Collections (${library.collections.length}):`,
    ...library.collections.map(
      (c) =>
        `- slug: ${c.slug} | name: ${c.name} | ${c.visibility} | ${plural(c.bookmarkCount, 'bookmark')}`,
    ),
    `Tags (${library.tags.length}): ${library.tags.map((t) => `${t.name} (${t.bookmarkCount})`).join(', ') || 'none'}`,
    `Unsorted: ${plural(library.bookmarks.filter((b) => b.collectionId === null).length, 'bookmark')}`,
    `Total: ${plural(library.bookmarks.length, 'bookmark')}`,
  ].join('\n')

const KuraToolsLive = KuraTools.toLayer(
  Effect.gen(function* () {
    const ops = yield* BookmarkOperations

    const collectionId = (slug: string | null) =>
      slug === null ? Effect.succeed(null) : Effect.map(ops.collectionBySlug(slug), (c) => c.id)

    /** Answers with the bookmark as saved, read back with the collections that name it. */
    const described = (verb: string, b: Bookmark) =>
      Effect.map(ops.library, ({ collections }) => `${verb}.\n${card(b, collections)}`)

    const patchFrom = (input: {
      readonly url?: string
      readonly title?: string
      readonly description?: string | null
      readonly tags?: ReadonlyArray<string>
      readonly collection?: string | null
    }) =>
      Effect.map(
        input.collection === undefined ? Effect.undefined : collectionId(input.collection),
        (id): BookmarkPatch => ({
          url: input.url,
          title: input.title,
          description: input.description,
          tags: input.tags,
          collectionId: id,
        }),
      )

    return KuraTools.of({
      get_library: () => Effect.map(ops.library, overview),

      search_bookmarks: (input) =>
        Effect.gen(function* () {
          const target =
            input.collection === undefined ? undefined : yield* collectionId(input.collection)
          const found = yield* ops.search({
            query: input.query,
            tag: input.tag,
            collectionId: target,
          })
          const limit = Math.max(1, input.limit ?? 50)
          const { collections } = yield* ops.library
          if (found.length === 0) return 'No bookmark matches.'
          return [
            `${plural(found.length, 'bookmark')} match${found.length === 1 ? 'es' : ''}${found.length > limit ? `; showing the first ${limit}` : ''}.`,
            ...found.slice(0, limit).map((b) => line(b, collections)),
          ].join('\n')
        }),

      get_bookmark: ({ id, url }) =>
        Effect.gen(function* () {
          if ((id === undefined) === (url === undefined))
            return yield* new Invalid({ message: 'Give either id or url, not both.' })
          const b = id === undefined ? yield* ops.bookmarkByUrl(url ?? '') : yield* ops.bookmark(id)
          return card(b, (yield* ops.library).collections)
        }),

      save_bookmark: (input) =>
        Effect.gen(function* () {
          const patch = yield* patchFrom(input)
          const existing = yield* ops
            .bookmarkByUrl(input.url)
            .pipe(Effect.catchTag('NotFound', () => Effect.undefined))
          if (existing !== undefined)
            return yield* described(
              'Updated the bookmark that already had this URL',
              yield* ops.updateBookmark(existing.id, patch),
            )
          const saved = yield* ops.saveBookmark({
            id: null,
            url: input.url,
            title: input.title,
            description: input.description ?? null,
            tags: input.tags ?? [],
            collectionId: patch.collectionId ?? null,
          })
          return yield* described('Saved', saved)
        }),

      update_bookmark: ({ id, ...input }) =>
        Effect.gen(function* () {
          const updated = yield* ops.updateBookmark(id, yield* patchFrom(input))
          return yield* described('Updated', updated)
        }),

      move_bookmark: ({ id, collection }) =>
        Effect.gen(function* () {
          yield* ops.moveBookmark(id, yield* collectionId(collection))
          return collection === null
            ? 'Moved to unsorted. It is private now.'
            : `Moved to ${collection}.`
        }),

      delete_bookmark: ({ id }) => Effect.as(ops.deleteBookmark(id), 'Deleted.'),

      create_collection: ({ name, slug, visibility }) =>
        Effect.map(
          ops.createCollection({ name, slug: slug ?? '', visibility: visibility ?? 'private' }),
          (c) => `Created collection ${c.slug} (${c.visibility}).`,
        ),

      update_collection: ({ slug, name, newSlug, visibility }) =>
        Effect.gen(function* () {
          const current = yield* ops.collectionBySlug(slug)
          const c = yield* ops.updateCollection(current.id, {
            name: name ?? current.name,
            slug: newSlug ?? current.slug,
            visibility: visibility ?? current.visibility,
          })
          return `Collection ${c.slug}: name "${c.name}", ${c.visibility}, ${plural(c.bookmarkCount, 'bookmark')}.`
        }),

      delete_collection: ({ slug }) =>
        Effect.gen(function* () {
          const c = yield* ops.collectionBySlug(slug)
          yield* ops.deleteCollection(c.id)
          return `Deleted collection ${c.slug}. ${plural(c.bookmarkCount, 'bookmark')} moved to unsorted.`
        }),

      rename_tag: ({ from, to }) =>
        Effect.gen(function* () {
          yield* ops.renameTag(from, to)
          const { tags } = yield* ops.library
          return `Renamed. Tags now: ${tags.map((t) => `${t.name} (${t.bookmarkCount})`).join(', ') || 'none'}.`
        }),

      delete_tag: ({ name }) =>
        Effect.as(ops.deleteTag(name), 'Deleted the tag. The bookmarks stay.'),

      preview_url: ({ url }) =>
        Effect.map(ops.preview(url), (p) =>
          [
            `url: ${p.url}`,
            `title: ${p.title ?? 'none'}`,
            `description: ${p.description ?? 'none'}`,
            `suggested tags: ${p.suggestedTags.join(', ') || 'none'}`,
            ...(p.problem === null ? [] : [`problem: ${p.problem}`]),
            'Nothing is saved yet. To save, call save_bookmark with this url and a title.',
          ].join('\n'),
        ),
    })
  }),
).pipe(Layer.provide(BookmarkOperationsLive))

const INSTRUCTIONS = `Kura is the owner's bookmark manager. A bookmark has a unique URL, a title, an optional description, kebab-case tags, and at most one collection. A bookmark without a collection is unsorted and always private. A collection is public or private; the public site shows only bookmarks in public collections. Name collections by slug and bookmarks by id. Call get_library first.`

/**
 * The MCP server, stateless: each POST runs its own server and leaves nothing
 * behind, which is what a Worker needs. It speaks MCP 2026-07-28; `legacy`
 * below lets clients that still use the 2025 handshake in.
 */
export const McpLive = McpServer.layerHttpRequestScoped({
  name: 'Kura',
  version: '1.0.0',
  instructions: INSTRUCTIONS,
  path: MCP_PATH,
  protocols: [McpProtocol.v2026_07_28],
  registrations: McpServer.toolkit(KuraTools).pipe(Layer.provide(KuraToolsLive)),
})

// ---------------------------------------------------------------------------
// OAuth discovery. Cloudflare Access is the authorization server. When Access
// answers these paths itself, these routes never run.
// ---------------------------------------------------------------------------

const metadata = (body: object) =>
  HttpServerResponse.text(JSON.stringify(body), {
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' },
  })

const origin = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  return new URL(request.originalUrl).origin
})

const protectedResource = Effect.map(origin, (origin) =>
  metadata({
    resource: `${origin}${MCP_PATH}`,
    authorization_servers: [origin],
    bearer_methods_supported: ['header'],
    resource_name: 'Kura',
  }),
)

/**
 * `teamDomain` is the Access team hostname. Without it (local dev), there is no
 * authorization server and the authorization-server route answers 404.
 */
export const mcpDiscoveryRoutes = (teamDomain: string | undefined) =>
  Layer.mergeAll(
    HttpRouter.add('GET', MCP_RESOURCE_METADATA_PATH, protectedResource),
    HttpRouter.add('GET', '/.well-known/oauth-protected-resource', protectedResource),
    HttpRouter.add(
      'GET',
      `/.well-known/cloudflare-access-protected-resource${MCP_PATH}`,
      protectedResource,
    ),
    HttpRouter.add(
      'GET',
      '/.well-known/oauth-authorization-server',
      teamDomain === undefined
        ? Effect.succeed(HttpServerResponse.empty({ status: 404 }))
        : Effect.map(origin, (origin) => {
            const endpoint = (name: string) => `https://${teamDomain}/cdn-cgi/access/oauth/${name}`
            return HttpServerResponse.setHeader(
              metadata({
                issuer: origin,
                authorization_endpoint: endpoint('authorization'),
                token_endpoint: endpoint('token'),
                registration_endpoint: endpoint('registration'),
                revocation_endpoint: endpoint('revoke'),
                response_types_supported: ['code'],
                grant_types_supported: ['authorization_code', 'refresh_token'],
                code_challenge_methods_supported: ['S256'],
                token_endpoint_auth_methods_supported: ['none'],
              }),
              // Says, after a deploy, whether Access or this Worker answered.
              'kura-metadata',
              'fallback',
            )
          }),
    ),
  )

// ---------------------------------------------------------------------------
// The endpoint: verify the MCP application's Access token, then serve.
// ---------------------------------------------------------------------------

const unauthorized = (request: Request, sentToken: boolean, message: string) =>
  Response.json(
    { error: sentToken ? 'invalid_token' : 'unauthorized', error_description: message },
    {
      status: 401,
      headers: {
        'www-authenticate': `Bearer realm="kura", resource_metadata="${new URL(request.url).origin}${MCP_RESOURCE_METADATA_PATH}"${sentToken ? ', error="invalid_token"' : ''}`,
      },
    },
  )

const MODERN = '2026-07-28'
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26']
const VERSION_KEY = 'io.modelcontextprotocol/protocolVersion'

type JsonRpc = Readonly<{
  jsonrpc?: unknown
  id?: unknown
  method?: unknown
  params?: Readonly<Record<string, unknown>> & { _meta?: Record<string, unknown> }
}>

/**
 * Lets a client that speaks MCP 2025 (`initialize`, then requests without
 * per-request metadata) use the stateless server. The 2025 revisions allow a
 * server without sessions, so this answers `initialize` from `server/discover`,
 * sends no `Mcp-Session-Id`, and rewrites each later request into its 2026
 * form. Modern requests pass through untouched.
 */
const legacy =
  (handle: (request: Request) => Promise<Response>) =>
  async (request: Request): Promise<Response> => {
    if (request.method !== 'POST' || request.headers.get('mcp-protocol-version') === MODERN)
      return handle(request)
    let message: JsonRpc
    try {
      message = (await request.clone().json()) as JsonRpc
    } catch {
      return handle(request)
    }
    if (typeof message !== 'object' || message === null || Array.isArray(message))
      return handle(request)
    if (message.params?._meta?.[VERSION_KEY] !== undefined || typeof message.method !== 'string')
      return handle(request)

    // A notification, such as `notifications/initialized`, needs no answer.
    if (message.id === undefined) return new Response(null, { status: 202 })
    const reply = (result: unknown) => Response.json({ jsonrpc: '2.0', id: message.id, result })
    if (message.method === 'ping') return reply({})

    const modern = (method: string, params: Readonly<Record<string, unknown>> = {}) => {
      const headers = new Headers(request.headers)
      headers.set('mcp-protocol-version', MODERN)
      headers.set('mcp-method', method)
      const name = params.name ?? params.uri
      if (typeof name === 'string') headers.set('mcp-name', name)
      return handle(
        new Request(request.url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: message.id,
            method,
            params: {
              ...params,
              _meta: {
                ...(params._meta as object | undefined),
                [VERSION_KEY]: MODERN,
                'io.modelcontextprotocol/clientCapabilities': {},
              },
            },
          }),
        }),
      )
    }

    if (message.method === 'initialize') {
      const discovered = await modern('server/discover')
      const body = (await discovered.json()) as {
        result?: {
          capabilities?: object
          instructions?: string
          _meta?: Record<string, unknown>
        }
      }
      if (body.result === undefined) return Response.json(body, { status: discovered.status })
      const offered = message.params?.protocolVersion
      return reply({
        protocolVersion:
          typeof offered === 'string' && LEGACY.includes(offered) ? offered : LEGACY[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: body.result._meta?.['io.modelcontextprotocol/serverInfo'],
        instructions: body.result.instructions,
      })
    }
    return modern(message.method, message.params)
  }

/**
 * Serves `MCP_PATH`: refuses a request without a valid token for the MCP
 * Access application with `401` and a `WWW-Authenticate` header that names the
 * protected-resource metadata, so a client can start OAuth itself.
 */
export const mcpEndpoint = (
  verify: AccessVerifier['Service'],
  handle: (request: Request) => Promise<Response>,
) => {
  const serve = legacy(handle)
  return async (request: Request): Promise<Response> => {
    const token = request.headers.get(TOKEN_HEADER) ?? undefined
    const exit = await Effect.runPromiseExit(verify(token))
    if (Exit.isFailure(exit)) {
      const error = exit.cause.reasons.find((r) => r._tag === 'Fail')
      return unauthorized(
        request,
        token !== undefined,
        error?._tag === 'Fail' && error.error instanceof Error ? error.error.message : 'Sign in.',
      )
    }
    return serve(request)
  }
}
