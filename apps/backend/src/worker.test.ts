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
import { PublishingStoreError, type PublishingStore } from './contexts/publishing/store.ts'
import { handlerFor } from './handler.ts'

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
  collection: () => Effect.undefined,
  tag: () => Effect.undefined,
}

const handlerWith = (
  store: PublishingStore['Service'] = emptyStore,
  verifier: Parameters<typeof handlerFor>[0]['verifier'] = (token) =>
    token === 'owner-token'
      ? Effect.succeed({ email: 'owner@kura.test' })
      : Effect.fail(new Unauthorized({ message: 'Sign in through Cloudflare Access.' })),
) => handlerFor({ store, verifier })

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

  expect(result).toMatchObject({ _tag: 'Unauthorized' })
  expect(wrong).toMatchObject({ _tag: 'Unauthorized' })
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
