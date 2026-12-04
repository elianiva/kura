import { Schema } from 'effect'
import { Rpc, RpcGroup } from 'effect/rpc'
import { ApiError, NotFound } from './errors.ts'

export const Bookmark = Schema.Struct({
  id: Schema.String,
  url: Schema.String,
  title: Schema.String,
  description: Schema.NullOr(Schema.String),
  tags: Schema.Array(Schema.String),
})
export type Bookmark = typeof Bookmark.Type

export const CollectionSummary = Schema.Struct({
  slug: Schema.String,
  name: Schema.String,
  bookmarkCount: Schema.Finite,
})
export type CollectionSummary = typeof CollectionSummary.Type

export const TagSummary = Schema.Struct({
  name: Schema.String,
  bookmarkCount: Schema.Finite,
})
export type TagSummary = typeof TagSummary.Type

/** The home page: public collections and the tags used inside them. */
export const PublicHome = Schema.Struct({
  collections: Schema.Array(CollectionSummary),
  tags: Schema.Array(TagSummary),
})
export type PublicHome = typeof PublicHome.Type

export const PublicCollection = Schema.Struct({
  slug: Schema.String,
  name: Schema.String,
  bookmarks: Schema.Array(Bookmark),
})
export type PublicCollection = typeof PublicCollection.Type

export const PublicTag = Schema.Struct({
  name: Schema.String,
  bookmarks: Schema.Array(Bookmark),
})
export type PublicTag = typeof PublicTag.Type

/** A public bookmark with the collection it sits in: one entry of the home page's search. */
export const PublicBookmark = Schema.Struct({
  ...Bookmark.fields,
  collection: Schema.Struct({ slug: Schema.String, name: Schema.String }),
})
export type PublicBookmark = typeof PublicBookmark.Type

/** What a visitor can read. Nothing here shows a private collection or an unsorted bookmark. */
export class PublicRpc extends RpcGroup.make(
  Rpc.make('publicHomeGet', {
    success: PublicHome,
    error: ApiError,
  }),
  Rpc.make('publicCollectionGet', {
    payload: { slug: Schema.String },
    success: PublicCollection,
    error: Schema.Union([NotFound, ApiError]),
  }),
  /** Every public bookmark, newest first. The browser searches them itself. */
  Rpc.make('publicBookmarksGet', {
    success: Schema.Array(PublicBookmark),
    error: ApiError,
  }),
  Rpc.make('publicTagGet', {
    payload: { tag: Schema.String },
    success: PublicTag,
    error: Schema.Union([NotFound, ApiError]),
  }),
) {}
