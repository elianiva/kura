import { Context, Schema } from 'effect'
import { Rpc, RpcGroup, RpcMiddleware } from 'effect/rpc'
import { ApiError, Invalid, NotFound, Unauthorized } from './errors.ts'

export const AdminSession = Schema.Struct({
  /** The email Cloudflare Access verified. */
  email: Schema.String,
})
export type AdminSession = typeof AdminSession.Type

/** The owner a request acts for. The admin middleware provides it to every admin handler. */
export class Owner extends Context.Service<Owner, Readonly<{ email: string }>>()(
  'kura/rpc/Owner',
) {}

/**
 * Runs before every admin call. The API Worker implements it by verifying the
 * Cloudflare Access token, so a handler can only run for the owner.
 */
export class AdminAuth extends RpcMiddleware.Service<AdminAuth, { provides: Owner }>()(
  'kura/rpc/AdminAuth',
  { error: Unauthorized },
) {}

export const Visibility = Schema.Literals(['private', 'public'])
export type Visibility = typeof Visibility.Type

/** A bookmark as the owner sees it. `collectionId` is `null` when it is unsorted. */
export const AdminBookmark = Schema.Struct({
  id: Schema.String,
  url: Schema.String,
  title: Schema.String,
  description: Schema.NullOr(Schema.String),
  tags: Schema.Array(Schema.String),
  collectionId: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
})
export type AdminBookmark = typeof AdminBookmark.Type

export const AdminCollection = Schema.Struct({
  id: Schema.String,
  slug: Schema.String,
  name: Schema.String,
  visibility: Visibility,
  bookmarkCount: Schema.Finite,
})
export type AdminCollection = typeof AdminCollection.Type

export const AdminTag = Schema.Struct({
  name: Schema.String,
  bookmarkCount: Schema.Finite,
})
export type AdminTag = typeof AdminTag.Type

/** Everything the owner manages, newest bookmark first. One owner keeps it small enough for one read. */
export const Library = Schema.Struct({
  bookmarks: Schema.Array(AdminBookmark),
  collections: Schema.Array(AdminCollection),
  tags: Schema.Array(AdminTag),
})
export type Library = typeof Library.Type

/**
 * What the owner saves. Without an `id`, a URL that is already saved updates
 * that bookmark. The backend trims the title and turns each tag into kebab-case.
 */
export const BookmarkInput = Schema.Struct({
  id: Schema.NullOr(Schema.String),
  url: Schema.String,
  title: Schema.String,
  description: Schema.NullOr(Schema.String),
  tags: Schema.Array(Schema.String),
  collectionId: Schema.NullOr(Schema.String),
})
export type BookmarkInput = typeof BookmarkInput.Type

export const CollectionInput = Schema.Struct({
  name: Schema.String,
  slug: Schema.String,
  visibility: Visibility,
})
export type CollectionInput = typeof CollectionInput.Type

/**
 * What Kura read from a page. A form prefill: never stored. Empty fields are
 * `null`. `problem` says in a few words why the page gave nothing or less than
 * expected, such as a blocked request or a page without a title; the form still opens.
 */
export const Preview = Schema.Struct({
  url: Schema.String,
  title: Schema.NullOr(Schema.String),
  description: Schema.NullOr(Schema.String),
  suggestedTags: Schema.Array(Schema.String),
  problem: Schema.NullOr(Schema.String),
})
export type Preview = typeof Preview.Type

const Failure = Schema.Union([Invalid, NotFound, ApiError])

/** What the owner can do: manage bookmarks, collections, and tags, and read a Preview. */
export class AdminRpc extends RpcGroup.make(
  Rpc.make('adminSessionGet', {
    success: AdminSession,
    error: ApiError,
  }),
  Rpc.make('adminLibraryGet', {
    success: Library,
    error: ApiError,
  }),
  Rpc.make('adminBookmarkSave', {
    payload: BookmarkInput,
    success: AdminBookmark,
    error: Failure,
  }),
  Rpc.make('adminBookmarkMove', {
    payload: { id: Schema.String, collectionId: Schema.NullOr(Schema.String) },
    error: Failure,
  }),
  Rpc.make('adminBookmarkDelete', {
    payload: { id: Schema.String },
    error: Failure,
  }),
  Rpc.make('adminCollectionCreate', {
    payload: CollectionInput,
    success: AdminCollection,
    error: Failure,
  }),
  Rpc.make('adminCollectionUpdate', {
    payload: { id: Schema.String, ...CollectionInput.fields },
    success: AdminCollection,
    error: Failure,
  }),
  Rpc.make('adminCollectionDelete', {
    payload: { id: Schema.String },
    error: Failure,
  }),
  Rpc.make('adminTagRename', {
    payload: { from: Schema.String, to: Schema.String },
    error: Failure,
  }),
  Rpc.make('adminTagDelete', {
    payload: { name: Schema.String },
    error: Failure,
  }),
  Rpc.make('adminPreviewGet', {
    payload: { url: Schema.String },
    success: Preview,
    error: Schema.Union([Invalid, ApiError]),
  }),
).middleware(AdminAuth) {}
