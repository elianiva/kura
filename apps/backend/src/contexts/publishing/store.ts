import { Context, Schema, type Effect } from 'effect'

export type Bookmark = Readonly<{
  id: string
  url: string
  title: string
  description: string | null
  tags: ReadonlyArray<string>
}>

export type CollectionSummary = Readonly<{ slug: string; name: string; bookmarkCount: number }>
export type TagSummary = Readonly<{ name: string; bookmarkCount: number }>

export type Home = Readonly<{
  collections: ReadonlyArray<CollectionSummary>
  tags: ReadonlyArray<TagSummary>
}>
export type Collection = Readonly<{
  slug: string
  name: string
  bookmarks: ReadonlyArray<Bookmark>
}>
export type PublicBookmark = Bookmark & Readonly<{ collection: { slug: string; name: string } }>
export type Tag = Readonly<{ name: string; bookmarks: ReadonlyArray<Bookmark> }>

export class PublishingStoreError extends Schema.TaggedError<
  PublishingStoreError,
  { readonly brand: unique symbol }
>()('PublishingStoreError', { message: Schema.String }) {}

/**
 * What a visitor may read. An implementation returns only bookmarks that sit in
 * a public collection: never a private collection, never an unsorted bookmark.
 * `collection` and `tag` answer `undefined` when nothing public matches.
 */
export class PublishingStore extends Context.Service<
  PublishingStore,
  Readonly<{
    home: Effect.Effect<Home, PublishingStoreError>
    /** Every public bookmark, newest first. */
    bookmarks: Effect.Effect<ReadonlyArray<PublicBookmark>, PublishingStoreError>
    collection: (slug: string) => Effect.Effect<Collection | undefined, PublishingStoreError>
    tag: (name: string) => Effect.Effect<Tag | undefined, PublishingStoreError>
  }>
>()('kura/backend/PublishingStore') {}
