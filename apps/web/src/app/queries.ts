import { Effect, Schema } from 'effect'
import { Query } from 'effect/ui'
import {
  AdminSession,
  ApiError,
  Library,
  NotFound,
  PublicBookmark,
  PublicCollection,
  PublicHome,
  PublicTag,
  Unauthorized,
} from '@kura/rpc'
import { AdminRpc, PublicRpc } from '../platform/rpc.ts'

// A transport failure is an ApiError too, so a page matches on three tags only.
const toApiError = (error: { readonly message: string }) => new ApiError({ message: error.message })

const PublicError = Schema.Union([NotFound, ApiError])
const AdminError = Schema.Union([Unauthorized, ApiError])

/** Every admin write invalidates both: the owner's library and the pages visitors read. */
export const LibraryTag = Query.Tag('library')
export const PublicPagesTag = Query.Tag('public-pages')

export class GetHome extends Query.Service<GetHome>()('kura/GetHome', {
  success: PublicHome,
  error: ApiError,
  staleTime: '30 seconds',
  tags: [PublicPagesTag],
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

/** Every public bookmark, for the home page's search. Loaded on the first search only. */
export class GetBookmarks extends Query.Service<GetBookmarks>()('kura/GetBookmarks', {
  success: Schema.Array(PublicBookmark),
  error: ApiError,
  staleTime: '30 seconds',
  tags: [PublicPagesTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* PublicRpc
      return () =>
        rpc
          .publicBookmarksGet()
          .pipe(Effect.catchTag('RpcClientError', (error) => Effect.fail(toApiError(error))))
    }),
  )
}

export class GetCollection extends Query.Service<GetCollection>()('kura/GetCollection', {
  args: { slug: Schema.String },
  success: PublicCollection,
  error: PublicError,
  staleTime: '30 seconds',
  tags: [PublicPagesTag],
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
  tags: [PublicPagesTag],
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
  error: AdminError,
  staleTime: '5 minutes',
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

/** Everything the owner manages, in one read. The admin panels share this one cache entry. */
export class GetLibrary extends Query.Service<GetLibrary>()('kura/GetLibrary', {
  success: Library,
  error: AdminError,
  staleTime: '30 seconds',
  tags: [LibraryTag],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* AdminRpc
      return () =>
        rpc
          .adminLibraryGet()
          .pipe(Effect.catchTag('RpcClientError', (error) => Effect.fail(toApiError(error))))
    }),
  )
}
