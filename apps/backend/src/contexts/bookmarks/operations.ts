import { Context } from 'effect'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { ApiError, Invalid, NotFound, type Preview } from '@kura/rpc'
import { addressRefusal } from './address.ts'
import { parsePreview } from './preview.ts'
import * as Rules from './rules.ts'
import {
  BookmarkStore,
  NewId,
  PageFetcher,
  type Bookmark,
  type BookmarkStoreError,
  type Collection,
  type Library,
  type Visibility,
} from './store.ts'

/** A rule broke, the record is gone, or the store failed. Each carries a message to show as is. */
export type Failure = Invalid | NotFound | ApiError

/** A bookmark as the owner saves it. Without an `id`, a URL that is already saved updates that bookmark. */
export type BookmarkInput = Readonly<{
  id: string | null
  url: string
  title: string
  description: string | null
  tags: ReadonlyArray<string>
  collectionId: string | null
}>

/** The fields to change on a saved bookmark. A missing field keeps its value. */
export type BookmarkPatch = Readonly<{
  url?: string | undefined
  title?: string | undefined
  description?: string | null | undefined
  tags?: ReadonlyArray<string> | undefined
  collectionId?: string | null | undefined
}>

export type CollectionInput = Readonly<{ name: string; slug: string; visibility: Visibility }>

/** Which bookmarks to find. Every given filter must match. */
export type BookmarkSearch = Readonly<{
  /** Words that must all appear in the title, description, URL, or tags. Case does not matter. */
  query?: string | undefined
  tag?: string | undefined
  /** A collection id, or `null` for unsorted bookmarks. */
  collectionId?: string | null | undefined
}>

/**
 * Everything the owner can do to bookmarks, collections, and tags, with every
 * rule in `docs/domain.md` applied. The admin RPC handlers and the MCP tools
 * both call these, so the two surfaces cannot drift apart.
 */
export class BookmarkOperations extends Context.Service<
  BookmarkOperations,
  Readonly<{
    library: Effect.Effect<Library, ApiError>
    bookmark: (id: string) => Effect.Effect<Bookmark, NotFound | ApiError>
    bookmarkByUrl: (url: string) => Effect.Effect<Bookmark, Failure>
    search: (filter: BookmarkSearch) => Effect.Effect<ReadonlyArray<Bookmark>, ApiError>
    collectionBySlug: (slug: string) => Effect.Effect<Collection, NotFound | ApiError>
    saveBookmark: (input: BookmarkInput) => Effect.Effect<Bookmark, Failure>
    updateBookmark: (id: string, patch: BookmarkPatch) => Effect.Effect<Bookmark, Failure>
    moveBookmark: (id: string, collectionId: string | null) => Effect.Effect<void, Failure>
    deleteBookmark: (id: string) => Effect.Effect<void, NotFound | ApiError>
    createCollection: (input: CollectionInput) => Effect.Effect<Collection, Failure>
    updateCollection: (id: string, input: CollectionInput) => Effect.Effect<Collection, Failure>
    deleteCollection: (id: string) => Effect.Effect<void, NotFound | ApiError>
    renameTag: (from: string, to: string) => Effect.Effect<void, Failure>
    deleteTag: (name: string) => Effect.Effect<void, NotFound | ApiError>
    preview: (url: string) => Effect.Effect<Preview, Invalid | ApiError>
  }>
>()('kura/backend/BookmarkOperations') {}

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

const matches = (bookmark: Bookmark, words: ReadonlyArray<string>) => {
  const text = [bookmark.title, bookmark.description ?? '', bookmark.url, ...bookmark.tags]
    .join(' ')
    .toLowerCase()
  return words.every((word) => text.includes(word))
}

export const BookmarkOperationsLive = Layer.effect(
  BookmarkOperations,
  Effect.gen(function* () {
    const store = yield* BookmarkStore
    const fetchPage = yield* PageFetcher
    const newId = yield* NewId

    const library = store.library.pipe(Effect.catch(unavailable))

    const bookmark = (id: string) =>
      library.pipe(
        Effect.flatMap(({ bookmarks }) => {
          const found = bookmarks.find((b) => b.id === id)
          return found === undefined ? missing('bookmark') : Effect.succeed(found)
        }),
      )

    const collectionIdOrNull = (id: string | null) =>
      id === null
        ? Effect.succeed(null)
        : store.collectionExists(id).pipe(
            Effect.catch(unavailable),
            Effect.flatMap((exists) =>
              exists ? Effect.succeed(id) : invalid('That collection no longer exists.'),
            ),
          )

    const collectionWrite = (input: CollectionInput) =>
      Effect.gen(function* () {
        const name = yield* checked(Rules.collectionName(input.name))
        const slug = yield* checked(Rules.slug(input.slug, name))
        return { name, slug, visibility: input.visibility }
      })

    const saveBookmark = Effect.fn('saveBookmark')(function* (input: BookmarkInput) {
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
    })

    return BookmarkOperations.of({
      library: library.pipe(Effect.withSpan('library')),

      bookmark: (id) => bookmark(id).pipe(Effect.withSpan('bookmark')),

      bookmarkByUrl: Effect.fn('bookmarkByUrl')(function* (raw: string) {
        const url = (yield* checked(Rules.webUrl(raw))).href
        const found = yield* store.bookmarkByUrl(url).pipe(Effect.catch(unavailable))
        return found ?? (yield* missing('bookmark'))
      }),

      search: (filter) =>
        library.pipe(
          Effect.map(({ bookmarks }) => {
            const words = (filter.query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
            const tag = filter.tag === undefined ? undefined : Rules.tagName(filter.tag)
            return bookmarks.filter(
              (b) =>
                (filter.collectionId === undefined || b.collectionId === filter.collectionId) &&
                (filter.tag === undefined || (tag !== undefined && b.tags.includes(tag))) &&
                matches(b, words),
            )
          }),
          Effect.withSpan('search'),
        ),

      collectionBySlug: (slug) =>
        library.pipe(
          Effect.flatMap(({ collections }) => {
            const found = collections.find((c) => c.slug === Rules.kebab(slug))
            return found === undefined ? missing('collection') : Effect.succeed(found)
          }),
          Effect.withSpan('collectionBySlug'),
        ),

      saveBookmark,

      updateBookmark: Effect.fn('updateBookmark')(function* (id: string, patch: BookmarkPatch) {
        const current = yield* bookmark(id)
        return yield* saveBookmark({
          id,
          url: patch.url ?? current.url,
          title: patch.title ?? current.title,
          description: patch.description === undefined ? current.description : patch.description,
          tags: patch.tags ?? current.tags,
          collectionId:
            patch.collectionId === undefined ? current.collectionId : patch.collectionId,
        })
      }),

      moveBookmark: Effect.fn('moveBookmark')(function* (id: string, collectionId: string | null) {
        const target = yield* collectionIdOrNull(collectionId)
        const result = yield* store.moveBookmark(id, target).pipe(Effect.catch(unavailable))
        if (result === 'missing') return yield* missing('bookmark')
      }),

      deleteBookmark: (id) =>
        store.deleteBookmark(id).pipe(
          Effect.catch(unavailable),
          Effect.flatMap((result) => (result === 'missing' ? missing('bookmark') : Effect.void)),
          Effect.withSpan('deleteBookmark'),
        ),

      createCollection: Effect.fn('createCollection')(function* (input: CollectionInput) {
        const write = yield* collectionWrite(input)
        const created = yield* store
          .createCollection({ id: newId(), ...write })
          .pipe(Effect.catch(unavailable))
        if (created === 'taken') return yield* invalid('Another collection already has this slug.')
        return created
      }),

      updateCollection: Effect.fn('updateCollection')(function* (
        id: string,
        input: CollectionInput,
      ) {
        const write = yield* collectionWrite(input)
        const updated = yield* store
          .updateCollection({ id, ...write })
          .pipe(Effect.catch(unavailable))
        if (updated === 'taken') return yield* invalid('Another collection already has this slug.')
        if (updated === 'missing') return yield* missing('collection')
        return updated
      }),

      deleteCollection: (id) =>
        store.deleteCollection(id).pipe(
          Effect.catch(unavailable),
          Effect.flatMap((result) => (result === 'missing' ? missing('collection') : Effect.void)),
          Effect.withSpan('deleteCollection'),
        ),

      renameTag: Effect.fn('renameTag')(function* (raw: string, to: string) {
        // A tag is stored in kebab-case, so `TypeScript` names `typescript`.
        const from = Rules.tagName(raw) ?? raw
        const target = Rules.tagName(to)
        if (target === undefined) return yield* invalid('A tag needs a letter or digit.')
        if (target === from) return
        const result = yield* store.renameTag(from, target).pipe(Effect.catch(unavailable))
        if (result === 'missing') return yield* missing('tag')
      }),

      deleteTag: (name) =>
        store.deleteTag(Rules.tagName(name) ?? name).pipe(
          Effect.catch(unavailable),
          Effect.flatMap((result) => (result === 'missing' ? missing('tag') : Effect.void)),
          Effect.withSpan('deleteTag'),
        ),

      preview: Effect.fn('preview')(function* (raw: string) {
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
      }),
    })
  }),
)
