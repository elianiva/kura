import * as Effect from 'effect/Effect'
import { AdminRpc, ApiError, Invalid, NotFound, Owner } from '@kura/rpc'
import { addressRefusal } from './address.ts'
import { parsePreview } from './preview.ts'
import * as Rules from './rules.ts'
import { BookmarkStore, NewId, PageFetcher, type BookmarkStoreError } from './store.ts'

/** The owner sees one answer for a store fault. The cause goes to the log. */
const unavailable = (error: BookmarkStoreError) =>
  Effect.logError('The bookmark store failed.', error).pipe(
    Effect.andThen(Effect.fail(new ApiError({ message: 'Kura could not save or load that.' }))),
  )

const invalid = (message: string) => Effect.fail(new Invalid({ message }))

const checked = <A>(result: Rules.Checked<A>) =>
  result.ok ? Effect.succeed(result.value) : invalid(result.message)

const missing = (what: string) =>
  Effect.fail(new NotFound({ message: `This ${what} does not exist.` }))

export const BookmarkHandlers = AdminRpc.toLayer(
  Effect.gen(function* () {
    const store = yield* BookmarkStore
    const fetchPage = yield* PageFetcher
    const newId = yield* NewId

    const collectionIdOrNull = (id: string | null) =>
      id === null
        ? Effect.succeed(null)
        : store.collectionExists(id).pipe(
            Effect.catch(unavailable),
            Effect.flatMap((exists) =>
              exists ? Effect.succeed(id) : invalid('That collection no longer exists.'),
            ),
          )

    const collectionWrite = (input: {
      name: string
      slug: string
      visibility: 'private' | 'public'
    }) =>
      Effect.gen(function* () {
        const name = yield* checked(Rules.collectionName(input.name))
        const slug = yield* checked(Rules.slug(input.slug, name))
        return { name, slug, visibility: input.visibility }
      })

    return AdminRpc.of({
      adminSessionGet: () =>
        Effect.gen(function* () {
          const owner = yield* Owner
          return { email: owner.email }
        }),

      adminLibraryGet: () =>
        store.library.pipe(Effect.catch(unavailable), Effect.withSpan('adminLibraryGet')),

      adminBookmarkSave: (input) =>
        Effect.gen(function* () {
          const url = (yield* checked(Rules.webUrl(input.url))).href
          const title = yield* checked(Rules.title(input.title))
          const collectionId = yield* collectionIdOrNull(input.collectionId)
          // Saving a URL again updates the bookmark that has it (rule 3).
          const existing = yield* store.bookmarkByUrl(url).pipe(Effect.catch(unavailable))
          if (input.id !== null && existing !== undefined && existing.id !== input.id) {
            return yield* invalid('Another bookmark already has this URL.')
          }
          const saved = yield* store
            .saveBookmark({
              id: input.id ?? existing?.id ?? newId(),
              url,
              title,
              description: Rules.description(input.description),
              tags: Rules.tagNames(input.tags),
              collectionId,
            })
            .pipe(Effect.catch(unavailable))
          if (saved === 'taken') return yield* invalid('Another bookmark already has this URL.')
          return saved
        }).pipe(Effect.withSpan('adminBookmarkSave')),

      adminBookmarkMove: ({ id, collectionId }) =>
        Effect.gen(function* () {
          const target = yield* collectionIdOrNull(collectionId)
          const result = yield* store.moveBookmark(id, target).pipe(Effect.catch(unavailable))
          if (result === 'missing') return yield* missing('bookmark')
        }).pipe(Effect.withSpan('adminBookmarkMove')),

      adminBookmarkDelete: ({ id }) =>
        store.deleteBookmark(id).pipe(
          Effect.catch(unavailable),
          Effect.flatMap((result) => (result === 'missing' ? missing('bookmark') : Effect.void)),
          Effect.withSpan('adminBookmarkDelete'),
        ),

      adminCollectionCreate: (input) =>
        Effect.gen(function* () {
          const write = yield* collectionWrite(input)
          const created = yield* store
            .createCollection({ id: newId(), ...write })
            .pipe(Effect.catch(unavailable))
          if (created === 'taken')
            return yield* invalid('Another collection already has this slug.')
          return created
        }).pipe(Effect.withSpan('adminCollectionCreate')),

      adminCollectionUpdate: ({ id, ...input }) =>
        Effect.gen(function* () {
          const write = yield* collectionWrite(input)
          const updated = yield* store
            .updateCollection({ id, ...write })
            .pipe(Effect.catch(unavailable))
          if (updated === 'taken')
            return yield* invalid('Another collection already has this slug.')
          if (updated === 'missing') return yield* missing('collection')
          return updated
        }).pipe(Effect.withSpan('adminCollectionUpdate')),

      adminCollectionDelete: ({ id }) =>
        store.deleteCollection(id).pipe(
          Effect.catch(unavailable),
          Effect.flatMap((result) => (result === 'missing' ? missing('collection') : Effect.void)),
          Effect.withSpan('adminCollectionDelete'),
        ),

      adminTagRename: ({ from, to }) =>
        Effect.gen(function* () {
          const target = Rules.tagName(to)
          if (target === undefined) return yield* invalid('A tag needs a letter or digit.')
          if (target === from) return
          const result = yield* store.renameTag(from, target).pipe(Effect.catch(unavailable))
          if (result === 'missing') return yield* missing('tag')
        }).pipe(Effect.withSpan('adminTagRename')),

      adminTagDelete: ({ name }) =>
        store.deleteTag(name).pipe(
          Effect.catch(unavailable),
          Effect.flatMap((result) => (result === 'missing' ? missing('tag') : Effect.void)),
          Effect.withSpan('adminTagDelete'),
        ),

      adminPreviewGet: ({ url: raw }) =>
        Effect.gen(function* () {
          const url = yield* checked(Rules.webUrl(raw))
          const refusal = addressRefusal(url)
          if (refusal !== undefined) return yield* invalid(refusal)
          const page = yield* fetchPage(url).pipe(
            Effect.map((page) => ({ ok: true as const, page })),
            Effect.catchTag('PageFetchError', (error) =>
              error.reason === 'refused'
                ? invalid(error.message)
                : Effect.logWarning('A Preview fetch failed.', error).pipe(
                    Effect.as({ ok: false as const, problem: error.message }),
                  ),
            ),
          )
          // A failed fetch or a page with no meta tags opens the form empty (rule 11),
          // and the Preview says why.
          if (!page.ok) {
            return {
              url: url.href,
              title: null,
              description: null,
              suggestedTags: [],
              problem: page.problem,
            }
          }
          if (page.page.html === null) {
            return {
              url: url.href,
              title: null,
              description: null,
              suggestedTags: [],
              problem: 'The link is not a web page Kura can read.',
            }
          }
          const finalUrl = new URL(page.page.url)
          const parsed = parsePreview(page.page.html, finalUrl)
          // A canonical URL on a private address is not followed into the bookmark.
          const canonical =
            parsed.canonical !== null && addressRefusal(new URL(parsed.canonical)) === undefined
              ? parsed.canonical
              : finalUrl.href
          return {
            url: canonical,
            title: parsed.title,
            description: parsed.description,
            suggestedTags: parsed.suggestedTags,
            problem:
              parsed.title === null && parsed.description === null
                ? 'The page has no title or description.'
                : null,
          }
        }).pipe(Effect.withSpan('adminPreviewGet')),
    })
  }),
)
