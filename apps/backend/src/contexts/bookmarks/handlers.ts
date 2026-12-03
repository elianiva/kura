import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { AdminRpc, Owner } from '@kura/rpc'
import { BookmarkOperations, BookmarkOperationsLive } from './operations.ts'

/** The admin RPC group: each call maps to one bookmark operation. */
export const BookmarkHandlers = AdminRpc.toLayer(
  Effect.gen(function* () {
    const ops = yield* BookmarkOperations

    return AdminRpc.of({
      adminSessionGet: () =>
        Effect.gen(function* () {
          const owner = yield* Owner
          return { email: owner.email }
        }),
      adminLibraryGet: () => ops.library,
      adminBookmarkSave: (input) => ops.saveBookmark(input),
      adminBookmarkMove: ({ id, collectionId }) => ops.moveBookmark(id, collectionId),
      adminBookmarkDelete: ({ id }) => ops.deleteBookmark(id),
      adminCollectionCreate: (input) => ops.createCollection(input),
      adminCollectionUpdate: ({ id, ...input }) => ops.updateCollection(id, input),
      adminCollectionDelete: ({ id }) => ops.deleteCollection(id),
      adminTagRename: ({ from, to }) => ops.renameTag(from, to),
      adminTagDelete: ({ name }) => ops.deleteTag(name),
      adminPreviewGet: ({ url }) => ops.preview(url),
    })
  }),
).pipe(Layer.provide(BookmarkOperationsLive))
