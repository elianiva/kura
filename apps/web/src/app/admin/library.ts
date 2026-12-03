import { Schema } from 'effect'
import type {
  AdminBookmark,
  AdminCollection,
  BookmarkInput,
  CollectionInput,
  Library,
} from '@kura/rpc'

/** The bookmark form as typed. Tags are one comma-separated field; `collectionId` is `''` for unsorted. */
export const Draft = Schema.Struct({
  id: Schema.NullOr(Schema.String),
  url: Schema.String,
  title: Schema.String,
  description: Schema.String,
  tags: Schema.String,
  collectionId: Schema.String,
})
export type Draft = typeof Draft.Type

export const emptyDraft = (url = ''): Draft => ({
  id: null,
  url,
  title: '',
  description: '',
  tags: '',
  collectionId: '',
})

export const draftOf = (bookmark: AdminBookmark): Draft => ({
  id: bookmark.id,
  url: bookmark.url,
  title: bookmark.title,
  description: bookmark.description ?? '',
  tags: bookmark.tags.join(', '),
  collectionId: bookmark.collectionId ?? '',
})

export const splitTags = (tags: string): ReadonlyArray<string> =>
  tags
    .split(',')
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '')

export const inputOf = (draft: Draft): BookmarkInput => ({
  id: draft.id,
  url: draft.url.trim(),
  title: draft.title,
  description: draft.description.trim() === '' ? null : draft.description,
  tags: splitTags(draft.tags),
  collectionId: draft.collectionId === '' ? null : draft.collectionId,
})

/** The same cleaning as the backend, so an optimistic row looks like the saved one. */
export const kebab = (raw: string) =>
  raw
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')

const sameUrl = (a: string, b: string) => {
  try {
    return new URL(a).href === new URL(b).href
  } catch {
    return a === b
  }
}

/** Counts follow the bookmarks, so every patch edits bookmarks and collections and then recounts. */
const recount = (
  bookmarks: ReadonlyArray<AdminBookmark>,
  collections: ReadonlyArray<AdminCollection>,
): Library => {
  const perCollection = new Map<string, number>()
  const perTag = new Map<string, number>()
  for (const bookmark of bookmarks) {
    if (bookmark.collectionId !== null) {
      perCollection.set(bookmark.collectionId, (perCollection.get(bookmark.collectionId) ?? 0) + 1)
    }
    for (const tag of bookmark.tags) perTag.set(tag, (perTag.get(tag) ?? 0) + 1)
  }
  return {
    bookmarks,
    collections: collections.map((c) => ({ ...c, bookmarkCount: perCollection.get(c.id) ?? 0 })),
    tags: [...perTag]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, bookmarkCount]) => ({ name, bookmarkCount })),
  }
}

export const withSavedBookmark = (library: Library, input: BookmarkInput): Library => {
  const existing = library.bookmarks.find((b) =>
    input.id === null ? sameUrl(b.url, input.url) : b.id === input.id,
  )
  const row: AdminBookmark = {
    id: existing?.id ?? `pending:${input.url}`,
    url: input.url,
    title: input.title.trim(),
    description: input.description?.trim() || null,
    tags: [...new Set(input.tags.map(kebab).filter((t) => t !== ''))].sort(),
    collectionId: input.collectionId,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  }
  const bookmarks =
    existing === undefined
      ? [row, ...library.bookmarks]
      : library.bookmarks.map((b) => (b.id === existing.id ? row : b))
  return recount(bookmarks, library.collections)
}

export const withMovedBookmark = (library: Library, id: string, collectionId: string | null) =>
  recount(
    library.bookmarks.map((b) => (b.id === id ? { ...b, collectionId } : b)),
    library.collections,
  )

export const withoutBookmark = (library: Library, id: string) =>
  recount(
    library.bookmarks.filter((b) => b.id !== id),
    library.collections,
  )

const byName = (a: AdminCollection, b: AdminCollection) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })

export const withCollection = (
  library: Library,
  id: string | null,
  input: CollectionInput,
): Library => {
  const slug = kebab(input.slug.trim() === '' ? input.name : input.slug)
  const row = {
    id: id ?? `pending:${slug}`,
    slug,
    name: input.name.trim(),
    visibility: input.visibility,
    bookmarkCount: 0,
  }
  const collections =
    id === null
      ? [...library.collections, row]
      : library.collections.map((c) => (c.id === id ? row : c))
  return recount(library.bookmarks, [...collections].sort(byName))
}

/** Deleting a collection unsorts its bookmarks. */
export const withoutCollection = (library: Library, id: string) =>
  recount(
    library.bookmarks.map((b) => (b.collectionId === id ? { ...b, collectionId: null } : b)),
    library.collections.filter((c) => c.id !== id),
  )

export const withRenamedTag = (library: Library, from: string, to: string) => {
  const target = kebab(to)
  return recount(
    library.bookmarks.map((b) =>
      b.tags.includes(from)
        ? { ...b, tags: [...new Set(b.tags.map((t) => (t === from ? target : t)))].sort() }
        : b,
    ),
    library.collections,
  )
}

export const withoutTag = (library: Library, name: string) =>
  recount(
    library.bookmarks.map((b) => ({ ...b, tags: b.tags.filter((t) => t !== name) })),
    library.collections,
  )

/** The words the admin shows for a failed call. A declared error carries its own. */
export const failureMessage = (error: { readonly _tag: string; readonly message: string }) =>
  error._tag === 'RpcClientError' ? 'Kura is unreachable. Try again.' : error.message

export const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}
