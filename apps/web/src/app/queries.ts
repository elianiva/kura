import { Effect, Schema } from 'effect'
import { Query } from 'effect/ui'
import {
  AdminSession,
  ApiError,
  NotFound,
  PublicCollection,
  PublicHome,
  PublicTag,
  Unauthorized,
} from '@kura/rpc'
import { AdminRpc, PublicRpc } from '../platform/rpc.ts'

// A transport failure is an ApiError too, so a page matches on three tags only.
const toApiError = (error: { readonly message: string }) => new ApiError({ message: error.message })

const PublicError = Schema.Union([NotFound, ApiError])

export class GetHome extends Query.Service<GetHome>()('kura/GetHome', {
  success: PublicHome,
  error: ApiError,
  staleTime: '30 seconds',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* PublicRpc
      return () =>
        rpc
          .publicHomeGet()
          .pipe(Effect.catchTag('RpcClientError', (error) => Effect.fail(toApiError(error))))
    }),
  )
}

export class GetCollection extends Query.Service<GetCollection>()('kura/GetCollection', {
  args: { slug: Schema.String },
  success: PublicCollection,
  error: PublicError,
  staleTime: '30 seconds',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* PublicRpc
      return ({ slug }) =>
        rpc
          .publicCollectionGet({ slug })
          .pipe(Effect.catchTag('RpcClientError', (error) => Effect.fail(toApiError(error))))
    }),
  )
}

export class GetTag extends Query.Service<GetTag>()('kura/GetTag', {
  args: { tag: Schema.String },
  success: PublicTag,
  error: PublicError,
  staleTime: '30 seconds',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* PublicRpc
      return ({ tag }) =>
        rpc
          .publicTagGet({ tag })
          .pipe(Effect.catchTag('RpcClientError', (error) => Effect.fail(toApiError(error))))
    }),
  )
}

export class GetSession extends Query.Service<GetSession>()('kura/GetSession', {
  success: AdminSession,
  error: Schema.Union([Unauthorized, ApiError]),
  staleTime: '30 seconds',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* AdminRpc
      return () =>
        rpc
          .adminSessionGet()
          .pipe(Effect.catchTag('RpcClientError', (error) => Effect.fail(toApiError(error))))
    }),
  )
}
