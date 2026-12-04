import * as Effect from 'effect/Effect'
import {
  PublishingStoreError,
  type Bookmark,
  type PublishingStore,
} from '../contexts/publishing/store.ts'
import type { SqlRunner } from './sql.ts'

type BookmarkRow = Readonly<{
  id: string
  url: string
  title: string
  description: string | null
  tags: string
}>

/** A bookmark with its tags as a JSON array, sorted by name. */
const bookmarkColumns = `
  b.id, b.url, b.title, b.description,
  (SELECT json_group_array(tag) FROM (
    SELECT tag FROM bookmark_tags WHERE bookmark_id = b.id ORDER BY tag
  )) AS tags`

const toBookmark = (row: BookmarkRow): Bookmark => ({
  id: row.id,
  url: row.url,
  title: row.title,
  description: row.description,
  tags: JSON.parse(row.tags) as ReadonlyArray<string>,
})

export const d1PublishingStore = (db: SqlRunner): PublishingStore['Service'] => {
  const all = <T>(query: string, ...values: ReadonlyArray<string>) =>
    Effect.tryPromise({
      try: async () =>
        (
          await db
            .prepare(query)
            .bind(...values)
            .all<T>()
        ).results,
      catch: (cause) => new PublishingStoreError({ message: String(cause) }),
    })

  return {
    home: Effect.gen(function* () {
      const collections = yield* all<{ slug: string; name: string; count: number }>(
        `SELECT c.slug, c.name, COUNT(b.id) AS count
         FROM collections c LEFT JOIN bookmarks b ON b.collection_id = c.id
         WHERE c.visibility = 'public'
         GROUP BY c.id ORDER BY c.name`,
      )
      const tags = yield* all<{ tag: string; count: number }>(
        `SELECT t.tag, COUNT(*) AS count
         FROM bookmark_tags t
         JOIN bookmarks b ON b.id = t.bookmark_id
         JOIN collections c ON c.id = b.collection_id
         WHERE c.visibility = 'public'
         GROUP BY t.tag ORDER BY t.tag`,
      )
      return {
        collections: collections.map((c) => ({
          slug: c.slug,
          name: c.name,
          bookmarkCount: c.count,
        })),
        tags: tags.map((t) => ({ name: t.tag, bookmarkCount: t.count })),
      }
    }),

    bookmarks: Effect.map(
      all<BookmarkRow & { collection_slug: string; collection_name: string }>(
        `SELECT ${bookmarkColumns}, c.slug AS collection_slug, c.name AS collection_name
         FROM bookmarks b JOIN collections c ON c.id = b.collection_id
         WHERE c.visibility = 'public'
         ORDER BY b.created_at DESC, b.id`,
      ),
      (rows) =>
        rows.map((row) => ({
          ...toBookmark(row),
          collection: { slug: row.collection_slug, name: row.collection_name },
        })),
    ),

    collection: (slug) =>
      Effect.gen(function* () {
        const [collection] = yield* all<{ id: string; slug: string; name: string }>(
          `SELECT id, slug, name FROM collections WHERE slug = ? AND visibility = 'public'`,
          slug,
        )
        if (collection === undefined) return undefined
        const rows = yield* all<BookmarkRow>(
          `SELECT ${bookmarkColumns} FROM bookmarks b
           WHERE b.collection_id = ? ORDER BY b.created_at DESC, b.id`,
          collection.id,
        )
        return { slug: collection.slug, name: collection.name, bookmarks: rows.map(toBookmark) }
      }),

    tag: (name) =>
      Effect.gen(function* () {
        const rows = yield* all<BookmarkRow>(
          `SELECT ${bookmarkColumns} FROM bookmarks b
           JOIN collections c ON c.id = b.collection_id
           JOIN bookmark_tags t ON t.bookmark_id = b.id
           WHERE c.visibility = 'public' AND t.tag = ?
           ORDER BY b.created_at DESC, b.id`,
          name,
        )
        return rows.length === 0 ? undefined : { name, bookmarks: rows.map(toBookmark) }
      }),
  }
}
