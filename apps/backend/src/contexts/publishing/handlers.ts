import * as Effect from 'effect/Effect'
import { ApiError, NotFound, PublicRpc } from '@kura/rpc'
import { PublishingStore, type PublishingStoreError } from './store.ts'

/** The visitor sees one answer for a store fault. The cause goes to the log. */
const unavailable = (error: PublishingStoreError) =>
  Effect.logError('The publishing store failed.', error).pipe(
    Effect.andThen(Effect.fail(new ApiError({ message: 'The bookmarks are unavailable.' }))),
  )

export const PublishingHandlers = PublicRpc.toLayer(
  Effect.gen(function* () {
    const store = yield* PublishingStore
    return PublicRpc.of({
      publicHomeGet: () =>
        store.home.pipe(Effect.catch(unavailable), Effect.withSpan('publicHomeGet')),
      publicBookmarksGet: () =>
        store.bookmarks.pipe(Effect.catch(unavailable), Effect.withSpan('publicBookmarksGet')),
      publicCollectionGet: ({ slug }) =>
        store.collection(slug).pipe(
          Effect.catch(unavailable),
          Effect.filterOrFail(
            (collection) => collection !== undefined,
            () => new NotFound({ message: 'This collection does not exist.' }),
          ),
          Effect.withSpan('publicCollectionGet'),
        ),
      publicTagGet: ({ tag }) =>
        store.tag(tag).pipe(
          Effect.catch(unavailable),
          Effect.filterOrFail(
            (tag) => tag !== undefined,
            () => new NotFound({ message: 'This tag does not exist.' }),
          ),
          Effect.withSpan('publicTagGet'),
        ),
    })
  }),
)
