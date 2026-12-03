import { Context, Schema, type Effect } from 'effect'

export type Visibility = 'private' | 'public'

export type Bookmark = Readonly<{
  id: string
  url: string
  title: string
  description: string | null
  tags: ReadonlyArray<string>
  collectionId: string | null
  createdAt: string
}>

export type Collection = Readonly<{
  id: string
  slug: string
  name: string
  visibility: Visibility
  bookmarkCount: number
}>

export type Tag = Readonly<{ name: string; bookmarkCount: number }>

export type Library = Readonly<{
  bookmarks: ReadonlyArray<Bookmark>
  collections: ReadonlyArray<Collection>
  tags: ReadonlyArray<Tag>
}>

/** A bookmark after the rules ran: clean title, unique sorted kebab-case tags. */
export type BookmarkWrite = Readonly<{
  id: string
  url: string
  title: string
  description: string | null
  tags: ReadonlyArray<string>
  collectionId: string | null
}>

export type CollectionWrite = Readonly<{
  id: string
  slug: string
  name: string
  visibility: Visibility
}>

export class BookmarkStoreError extends Schema.TaggedError<
  BookmarkStoreError,
  { readonly brand: unique symbol }
>()('BookmarkStoreError', { message: Schema.String }) {}

/**
 * The owner's bookmarks, collections, and tags. Writes answer `'missing'` when
 * the record they name is gone, and `'taken'` when a unique value (a URL or a
 * slug) belongs to another record. Deleting a collection unsorts its bookmarks.
 */
export class BookmarkStore extends Context.Service<
  BookmarkStore,
  Readonly<{
    library: Effect.Effect<Library, BookmarkStoreError>
    bookmarkByUrl: (url: string) => Effect.Effect<Bookmark | undefined, BookmarkStoreError>
    collectionExists: (id: string) => Effect.Effect<boolean, BookmarkStoreError>
    /** Inserts, or replaces the bookmark with this id. */
    saveBookmark: (bookmark: BookmarkWrite) => Effect.Effect<Bookmark | 'taken', BookmarkStoreError>
    moveBookmark: (
      id: string,
      collectionId: string | null,
    ) => Effect.Effect<'missing' | undefined, BookmarkStoreError>
    deleteBookmark: (id: string) => Effect.Effect<'missing' | undefined, BookmarkStoreError>
    createCollection: (
      collection: CollectionWrite,
    ) => Effect.Effect<Collection | 'taken', BookmarkStoreError>
    updateCollection: (
      collection: CollectionWrite,
    ) => Effect.Effect<Collection | 'taken' | 'missing', BookmarkStoreError>
    deleteCollection: (id: string) => Effect.Effect<'missing' | undefined, BookmarkStoreError>
    /** Renames a tag on every bookmark. A bookmark that has both keeps one. */
    renameTag: (
      from: string,
      to: string,
    ) => Effect.Effect<'missing' | undefined, BookmarkStoreError>
    deleteTag: (name: string) => Effect.Effect<'missing' | undefined, BookmarkStoreError>
  }>
>()('kura/backend/BookmarkStore') {}

export type FetchedPage = Readonly<{
  /** The URL after redirects. */
  url: string
  /** At most the first 512 KB, or `null` when the response is not HTML. */
  html: string | null
}>

export class PageFetchError extends Schema.TaggedError<
  PageFetchError,
  { readonly brand: unique symbol }
>()('PageFetchError', {
  /** `refused` when an address rule blocked the URL or a redirect; `failed` otherwise. */
  reason: Schema.Literals(['refused', 'failed']),
  message: Schema.String,
}) {}

/**
 * Reads a page for a Preview. An adapter must refuse private and internal
 * addresses (see `addressRefusal`) on the URL and every redirect, stop after 5
 * seconds, and read at most the first 512 KB.
 */
export class PageFetcher extends Context.Service<
  PageFetcher,
  (url: URL) => Effect.Effect<FetchedPage, PageFetchError>
>()('kura/backend/PageFetcher') {}

/** Makes record ids. Tests pass a counter. */
export class NewId extends Context.Service<NewId, () => string>()('kura/backend/NewId') {}
