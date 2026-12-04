import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Scope from 'effect/Scope'
import { Schema } from 'effect'
import { FetchHttpClient } from 'effect/http'
import * as HttpRouter from 'effect/http/HttpRouter'
import { Rpc, RpcClient, RpcClientError, RpcGroup, RpcSerialization, RpcServer } from 'effect/rpc'
import { expect, test } from 'vitest'
import {
  ADMIN_RPC_PATH,
  AdminRpc,
  ApiError,
  PUBLIC_RPC_PATH,
  PublicRpc,
  Unauthorized,
} from '@kura/rpc'
import { PageFetchError, type PageFetcher } from './contexts/bookmarks/store.ts'
import { PublishingStoreError, type PublishingStore } from './contexts/publishing/store.ts'
import { handlerFor } from './handler.ts'
import { d1BookmarkStore } from './platform/d1-bookmark-store.ts'
import { d1PublishingStore } from './platform/d1-publishing-store.ts'
import { testDatabase } from './platform/test-database.ts'

type WebHandler = Readonly<{
  handler: (request: Request) => Promise<Response>
}>

/**
 * Sends an RPC client's HTTP requests straight to a composed handler, so the
 * test covers request encoding, routing, the handler, and error mapping.
 */
const fetchThrough =
  (webHandler: WebHandler, headers: Record<string, string> = {}): typeof globalThis.fetch =>
  async (input, init) => {
    const request = new Request(input, init)
    for (const [name, value] of Object.entries(headers)) request.headers.set(name, value)
    return webHandler.handler(request)
  }

const run = <A, E>(
  webHandler: WebHandler,
  path: string,
  effect: Effect.Effect<A, E, RpcClient.Protocol | Scope.Scope>,
  headers?: Record<string, string>,
) =>
  Effect.runPromise(
    effect.pipe(
      Effect.provide(
        RpcClient.layerProtocolHttp({ url: `http://api.test${path}` }).pipe(
          Layer.provide(RpcSerialization.layerJson),
          Layer.provide(FetchHttpClient.layer),
        ),
      ),
      Effect.provideService(FetchHttpClient.Fetch, fetchThrough(webHandler, headers)),
      Effect.scoped,
    ),
  )

const emptyStore: PublishingStore['Service'] = {
  home: Effect.succeed({ collections: [], tags: [] }),
  bookmarks: Effect.succeed([]),
  collection: () => Effect.undefined,
  tag: () => Effect.undefined,
}

const ownerVerifier: Parameters<typeof handlerFor>[0]['verifier'] = (token) =>
  token === 'owner-token'
    ? Effect.succeed({ email: 'owner@kura.test' })
    : Effect.fail(new Unauthorized({ message: 'Sign in through Cloudflare Access.' }))

/** The MCP application's token has another audience, so the admin group refuses it. */
const mcpVerifier: Parameters<typeof handlerFor>[0]['verifier'] = (token) =>
  token === 'mcp-token'
    ? Effect.succeed({ email: 'owner@kura.test' })
    : Effect.fail(new Unauthorized({ message: 'The Access token is not valid.' }))

const noPages: PageFetcher['Service'] = () =>
  Effect.fail(new PageFetchError({ reason: 'failed', message: 'offline' }))

const handlerWith = (store: PublishingStore['Service'] = emptyStore) =>
  handlerFor({
    store,
    bookmarks: d1BookmarkStore(testDatabase().runner),
    fetcher: noPages,
    verifier: ownerVerifier,
    mcpVerifier: mcpVerifier,
  })

const callPublic = <A, E>(
  webHandler: WebHandler,
  call: (
    client: RpcClient.FromGroup<typeof PublicRpc, RpcClientError.RpcClientError>,
  ) => Effect.Effect<A, E>,
) =>
  run(
    webHandler,
    PUBLIC_RPC_PATH,
    Effect.gen(function* () {
      return yield* call(yield* RpcClient.make(PublicRpc))
    }),
  )

test('a visitor reads the home page without signing in', async () => {
  const home = {
    collections: [{ slug: 'effect', name: 'Effect', bookmarkCount: 2 }],
    tags: [{ name: 'effect-ui', bookmarkCount: 1 }],
  }
  const webHandler = handlerWith({ ...emptyStore, home: Effect.succeed(home) })

  const response = await callPublic(webHandler, (client) => client.publicHomeGet())

  expect(response).toEqual(home)
})

test('a missing collection or tag is NotFound, and a store fault is an ApiError', async () => {
  const missing = await callPublic(handlerWith(), (client) =>
    Effect.flip(client.publicCollectionGet({ slug: 'nope' })),
  )
  const missingTag = await callPublic(handlerWith(), (client) =>
    Effect.flip(client.publicTagGet({ tag: 'nope' })),
  )
  const broken = await callPublic(
    handlerWith({
      ...emptyStore,
      home: Effect.fail(new PublishingStoreError({ message: 'database is locked' })),
    }),
    (client) => Effect.flip(client.publicHomeGet()),
  )

  expect(missing).toMatchObject({ _tag: 'NotFound' })
  expect(missingTag).toMatchObject({ _tag: 'NotFound' })
  // The visitor never sees the store's own message.
  expect(broken).toMatchObject({ _tag: 'ApiError', message: 'The bookmarks are unavailable.' })
})

const callAdmin = (headers?: Record<string, string>) =>
  run(
    handlerWith(),
    ADMIN_RPC_PATH,
    Effect.gen(function* () {
      const client = yield* RpcClient.make(AdminRpc)
      return yield* client
        .adminSessionGet()
        .pipe(Effect.match({ onSuccess: (session) => session, onFailure: (error) => error }))
    }),
    headers,
  )

test('an admin call without a valid Access token is Unauthorized', async () => {
  const result = await callAdmin()
  const wrong = await callAdmin({ 'cf-access-jwt-assertion': 'forged' })
  const mcp = await callAdmin({ 'cf-access-jwt-assertion': 'mcp-token' })

  expect(result).toMatchObject({ _tag: 'Unauthorized' })
  expect(wrong).toMatchObject({ _tag: 'Unauthorized' })
  expect(mcp).toMatchObject({ _tag: 'Unauthorized' })
})

test('an admin call with a valid Access token sees the owner', async () => {
  const result = await callAdmin({ 'cf-access-jwt-assertion': 'owner-token' })

  expect(result).toEqual({ email: 'owner@kura.test' })
})

test('the API Worker rejects unknown paths', async () => {
  const response = await handlerWith().handler(
    new Request('http://api.test/unknown', { method: 'POST' }),
  )

  expect(response.status).toBe(404)
})

const failurePath = '/api/failure'

const FailureRpc = RpcGroup.make(
  Rpc.make('failure', {
    success: Schema.Void,
    error: ApiError,
  }),
)

const failureHandler = HttpRouter.toWebHandler(
  RpcServer.layerHttp({
    group: FailureRpc,
    path: failurePath,
    protocol: 'http',
  }).pipe(
    Layer.provide(
      FailureRpc.toLayer(
        Effect.succeed(
          FailureRpc.of({
            failure: () => Effect.fail(new ApiError({ message: 'Declared failure' })),
          }),
        ),
      ),
    ),
    Layer.provideMerge(RpcSerialization.layerJson),
  ),
)

test('a declared ApiError crosses the RPC transport', async () => {
  const failureProtocol = RpcClient.layerProtocolHttp({
    url: `http://api.test${failurePath}`,
  }).pipe(Layer.provide(RpcSerialization.layerJson), Layer.provide(FetchHttpClient.layer))

  const failure = await Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* RpcClient.make(FailureRpc)
      return yield* Effect.flip(client.failure())
    }).pipe(
      Effect.provide(failureProtocol),
      Effect.provideService(FetchHttpClient.Fetch, fetchThrough(failureHandler)),
      Effect.scoped,
    ),
  )

  expect(failure).toMatchObject({ _tag: 'ApiError', message: 'Declared failure' })
})

/** One database behind both RPC groups, as in the Worker, so an admin write shows on the public pages. */
const kura = (fetcher: PageFetcher['Service'] = noPages) => {
  const { runner } = testDatabase()
  let next = 0
  const webHandler = handlerFor({
    store: d1PublishingStore(runner),
    bookmarks: d1BookmarkStore(runner),
    fetcher,
    verifier: ownerVerifier,
    mcpVerifier: mcpVerifier,
    newId: () => `id-${++next}`,
  })
  const admin = <A, E>(
    call: (
      client: RpcClient.FromGroup<typeof AdminRpc, RpcClientError.RpcClientError>,
    ) => Effect.Effect<A, E>,
  ) =>
    run(
      webHandler,
      ADMIN_RPC_PATH,
      Effect.gen(function* () {
        return yield* call(yield* RpcClient.make(AdminRpc))
      }),
      { 'cf-access-jwt-assertion': 'owner-token' },
    )
  return { webHandler, admin }
}

const draft = {
  id: null,
  description: null,
  tags: [],
  collectionId: null,
} as const

test('the owner saves a bookmark: tags become kebab-case, and saving the URL again updates it', async () => {
  const { admin } = kura()

  const first = await admin((c) =>
    c.adminBookmarkSave({
      ...draft,
      url: 'https://effect.website/ui',
      title: '  Effect   UI ',
      tags: ['Effect UI', 'effect-ui', ' TypeScript '],
    }),
  )
  const again = await admin((c) =>
    c.adminBookmarkSave({ ...draft, url: 'https://effect.website/ui', title: 'Effect UI docs' }),
  )
  const library = await admin((c) => c.adminLibraryGet())

  expect(first).toMatchObject({ title: 'Effect UI', tags: ['effect-ui', 'typescript'] })
  expect(again.id).toBe(first.id)
  expect(library.bookmarks.map((b) => [b.title, b.tags])).toEqual([['Effect UI docs', []]])
})

test('a save breaking a rule is Invalid with a message the admin shows', async () => {
  const { admin } = kura()
  const a = await admin((c) =>
    c.adminBookmarkSave({ ...draft, url: 'https://a.example', title: 'A' }),
  )
  await admin((c) => c.adminBookmarkSave({ ...draft, url: 'https://b.example', title: 'B' }))

  const failures = await Promise.all([
    admin((c) =>
      Effect.flip(c.adminBookmarkSave({ ...draft, url: 'https://c.example', title: ' ' })),
    ),
    admin((c) =>
      Effect.flip(c.adminBookmarkSave({ ...draft, url: 'ftp://c.example', title: 'C' })),
    ),
    // Editing A onto B's URL would make two bookmarks share it.
    admin((c) =>
      Effect.flip(
        c.adminBookmarkSave({ ...draft, id: a.id, url: 'https://b.example/', title: 'A' }),
      ),
    ),
    admin((c) =>
      Effect.flip(
        c.adminBookmarkSave({
          ...draft,
          url: 'https://c.example',
          title: 'C',
          collectionId: 'gone',
        }),
      ),
    ),
  ])

  expect(failures.map((f) => [f._tag, f.message])).toEqual([
    ['Invalid', 'A bookmark needs a title.'],
    ['Invalid', 'Only http and https URLs can be saved.'],
    ['Invalid', 'Another bookmark already has this URL.'],
    ['Invalid', 'That collection no longer exists.'],
  ])
})

test('visibility, moves, and deleting a collection reach the public pages at once', async () => {
  const { webHandler, admin } = kura()
  const reading = await admin((c) =>
    c.adminCollectionCreate({ name: 'Reading List', slug: '', visibility: 'public' }),
  )
  const saved = await admin((c) =>
    c.adminBookmarkSave({ ...draft, url: 'https://a.example', title: 'A', tags: ['web'] }),
  )
  const publicHome = () => callPublic(webHandler, (c) => c.publicHomeGet())
  const publicSearch = () => callPublic(webHandler, (c) => c.publicBookmarksGet())

  // Unsorted is private.
  expect((await publicHome()).tags).toEqual([])
  expect(await publicSearch()).toEqual([])

  await admin((c) => c.adminBookmarkMove({ id: saved.id, collectionId: reading.id }))
  expect(reading.slug).toBe('reading-list')
  expect(await publicHome()).toEqual({
    collections: [{ slug: 'reading-list', name: 'Reading List', bookmarkCount: 1 }],
    tags: [{ name: 'web', bookmarkCount: 1 }],
  })
  expect(await publicSearch()).toEqual([
    {
      id: saved.id,
      url: 'https://a.example/',
      title: 'A',
      description: null,
      tags: ['web'],
      collection: { slug: 'reading-list', name: 'Reading List' },
    },
  ])

  await admin((c) =>
    c.adminCollectionUpdate({
      id: reading.id,
      name: 'Reading List',
      slug: 'reading-list',
      visibility: 'private',
    }),
  )
  expect(await publicHome()).toEqual({ collections: [], tags: [] })
  expect(await publicSearch()).toEqual([])

  await admin((c) => c.adminCollectionDelete({ id: reading.id }))
  const library = await admin((c) => c.adminLibraryGet())
  expect(library.collections).toEqual([])
  expect(library.bookmarks.map((b) => b.collectionId)).toEqual([null])
})

test('two collections cannot share a slug, and a missing record is NotFound', async () => {
  const { admin } = kura()
  await admin((c) =>
    c.adminCollectionCreate({ name: 'Effect', slug: 'effect', visibility: 'public' }),
  )

  const taken = await admin((c) =>
    Effect.flip(c.adminCollectionCreate({ name: 'Other', slug: 'Effect', visibility: 'public' })),
  )
  const missing = await admin((c) => Effect.flip(c.adminBookmarkDelete({ id: 'nope' })))
  const missingTag = await admin((c) => Effect.flip(c.adminTagDelete({ name: 'nope' })))

  expect(taken).toMatchObject({
    _tag: 'Invalid',
    message: 'Another collection already has this slug.',
  })
  expect(missing).toMatchObject({ _tag: 'NotFound' })
  expect(missingTag).toMatchObject({ _tag: 'NotFound' })
})

test('renaming a tag merges it into an existing one, and deleting it keeps the bookmarks', async () => {
  const { admin } = kura()
  await admin((c) =>
    c.adminBookmarkSave({
      ...draft,
      url: 'https://a.example',
      title: 'A',
      tags: ['ts', 'typescript'],
    }),
  )
  await admin((c) =>
    c.adminBookmarkSave({ ...draft, url: 'https://b.example', title: 'B', tags: ['ts'] }),
  )

  await admin((c) => c.adminTagRename({ from: 'ts', to: 'TypeScript' }))
  expect((await admin((c) => c.adminLibraryGet())).tags).toEqual([
    { name: 'typescript', bookmarkCount: 2 },
  ])

  await admin((c) => c.adminTagDelete({ name: 'typescript' }))
  const library = await admin((c) => c.adminLibraryGet())
  expect(library.tags).toEqual([])
  expect(library.bookmarks).toHaveLength(2)
})

test('a Preview reads the page, prefers its canonical URL, and says why when it reads nothing', async () => {
  const pages: PageFetcher['Service'] = (url) =>
    url.hostname === 'down.example'
      ? Effect.fail(new PageFetchError({ reason: 'failed', message: 'timeout' }))
      : url.hostname === 'image.example'
        ? Effect.succeed({ url: url.href, html: null })
        : url.hostname === 'bare.example'
          ? Effect.succeed({ url: url.href, html: '<p>hello</p>' })
          : Effect.succeed({
              url: url.href,
              html: `<title>Plain</title><meta property="og:title" content="From OG">
            <link rel="canonical" href="/post"><meta name="keywords" content="Effect UI, web">`,
            })
  const { admin } = kura(pages)

  const preview = await admin((c) => c.adminPreviewGet({ url: 'https://blog.example/post?utm=x' }))
  const down = await admin((c) => c.adminPreviewGet({ url: 'https://down.example' }))
  const image = await admin((c) => c.adminPreviewGet({ url: 'https://image.example/a.png' }))
  const bare = await admin((c) => c.adminPreviewGet({ url: 'https://bare.example/' }))
  const refused = await admin((c) =>
    Effect.flip(c.adminPreviewGet({ url: 'http://127.0.0.1/admin' })),
  )

  expect(preview).toEqual({
    url: 'https://blog.example/post',
    title: 'From OG',
    description: null,
    suggestedTags: ['effect-ui', 'web'],
    problem: null,
  })
  expect(down).toEqual({
    url: 'https://down.example/',
    title: null,
    description: null,
    suggestedTags: [],
    problem: 'timeout',
  })
  expect(image.problem).toBe('The link is not a web page Kura can read.')
  expect(bare).toMatchObject({ title: null, problem: 'The page has no title or description.' })
  expect(refused).toMatchObject({
    _tag: 'Invalid',
    message: 'Kura does not read private or internal addresses.',
  })
})
