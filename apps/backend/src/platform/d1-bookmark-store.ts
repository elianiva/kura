import * as Effect from 'effect/Effect'
import {
  BookmarkStoreError,
  type Bookmark,
  type BookmarkStore,
  type Collection,
} from '../contexts/bookmarks/store.ts'
import type { SqlRunner, SqlStatement } from './sql.ts'

type BookmarkRow = Readonly<{
  id: string
  url: string
  title: string
  description: string | null
  collection_id: string | null
  created_at: string
  tags: string
}>

type CollectionRow = Readonly<{
  id: string
  slug: string
  name: string
  visibility: 'private' | 'public'
  count: number
}>

const bookmarkColumns = `
  b.id, b.url, b.title, b.description, b.collection_id, b.created_at,
  (SELECT json_group_array(tag) FROM (
    SELECT tag FROM bookmark_tags WHERE bookmark_id = b.id ORDER BY tag
  )) AS tags`

const collectionColumns = `
  c.id, c.slug, c.name, c.visibility,
  (SELECT COUNT(*) FROM bookmarks WHERE collection_id = c.id) AS count`

const toBookmark = (row: BookmarkRow): Bookmark => ({
  id: row.id,
  url: row.url,
  title: row.title,
  description: row.description,
  tags: JSON.parse(row.tags) as ReadonlyArray<string>,
  collectionId: row.collection_id,
  createdAt: row.created_at,
})

const toCollection = (row: CollectionRow): Collection => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
  visibility: row.visibility,
  bookmarkCount: row.count,
})

/** D1 and SQLite both name the constraint in the message. */
const isUniqueViolation = (cause: unknown) => /UNIQUE constraint failed/i.test(String(cause))

const TAKEN = Symbol('taken')

export const d1BookmarkStore = (db: SqlRunner): BookmarkStore['Service'] => {
  const statement = (query: string, ...values: ReadonlyArray<string | number | null>) =>
    db.prepare(query).bind(...values)

  const fail = (cause: unknown) => new BookmarkStoreError({ message: String(cause) })

  const all = <T>(query: string, ...values: ReadonlyArray<string | number | null>) =>
    Effect.tryPromise({
      try: async () => (await statement(query, ...values).all<T>()).results,
      catch: fail,
    })

  /** Runs the statements in one transaction. A unique violation answers `TAKEN`. */
  const batch = (statements: ReadonlyArray<SqlStatement>) =>
    Effect.tryPromise({
      try: () => db.batch(statements),
      catch: (cause) => (isUniqueViolation(cause) ? TAKEN : fail(cause)),
    }).pipe(
      Effect.as(undefined),
      Effect.catch((error) =>
        error === TAKEN ? Effect.succeed(TAKEN) : Effect.fail(error as BookmarkStoreError),
      ),
    )

  /** `RETURNING` tells a write whether it touched a row. */
  const touched = (query: string, ...values: ReadonlyArray<string | number | null>) =>
    all<{ id: string }>(query, ...values).pipe(
      Effect.map((rows) => (rows.length === 0 ? ('missing' as const) : undefined)),
    )

  const bookmarkById = (id: string) =>
    all<BookmarkRow>(`SELECT ${bookmarkColumns} FROM bookmarks b WHERE b.id = ?`, id).pipe(
      Effect.map(([row]) => (row === undefined ? undefined : toBookmark(row))),
    )

  const collectionById = (id: string) =>
    all<CollectionRow>(`SELECT ${collectionColumns} FROM collections c WHERE c.id = ?`, id).pipe(
      Effect.map(([row]) => (row === undefined ? undefined : toCollection(row))),
    )

  return {
    library: Effect.gen(function* () {
      const bookmarks = yield* all<BookmarkRow>(
        `SELECT ${bookmarkColumns} FROM bookmarks b ORDER BY b.created_at DESC, b.id`,
      )
      const collections = yield* all<CollectionRow>(
        `SELECT ${collectionColumns} FROM collections c ORDER BY c.name COLLATE NOCASE, c.id`,
      )
      const tags = yield* all<{ tag: string; count: number }>(
        `SELECT tag, COUNT(*) AS count FROM bookmark_tags GROUP BY tag ORDER BY tag`,
      )
      return {
        bookmarks: bookmarks.map(toBookmark),
        collections: collections.map(toCollection),
        tags: tags.map((t) => ({ name: t.tag, bookmarkCount: t.count })),
      }
    }),

    bookmarkByUrl: (url) =>
      all<BookmarkRow>(`SELECT ${bookmarkColumns} FROM bookmarks b WHERE b.url = ?`, url).pipe(
        Effect.map(([row]) => (row === undefined ? undefined : toBookmark(row))),
      ),

    collectionExists: (id) =>
      all<{ id: string }>(`SELECT id FROM collections WHERE id = ?`, id).pipe(
        Effect.map((rows) => rows.length > 0),
      ),

    saveBookmark: (bookmark) =>
      Effect.gen(function* () {
        const result = yield* batch([
          statement(
            `INSERT INTO bookmarks (id, url, title, description, collection_id)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET
               url = excluded.url,
               title = excluded.title,
               description = excluded.description,
               collection_id = excluded.collection_id,
               updated_at = datetime('now')`,
            bookmark.id,
            bookmark.url,
            bookmark.title,
            bookmark.description,
            bookmark.collectionId,
          ),
          statement(`DELETE FROM bookmark_tags WHERE bookmark_id = ?`, bookmark.id),
          ...bookmark.tags.map((tag) =>
            statement(
              `INSERT INTO bookmark_tags (bookmark_id, tag) VALUES (?, ?)`,
              bookmark.id,
              tag,
            ),
          ),
        ])
        if (result === TAKEN) return 'taken' as const
        const saved = yield* bookmarkById(bookmark.id)
        if (saved === undefined) return yield* fail('The saved bookmark is gone.')
        return saved
      }),

    moveBookmark: (id, collectionId) =>
      touched(
        `UPDATE bookmarks SET collection_id = ?, updated_at = datetime('now')
         WHERE id = ? RETURNING id`,
        collectionId,
        id,
      ),

    deleteBookmark: (id) => touched(`DELETE FROM bookmarks WHERE id = ? RETURNING id`, id),

    createCollection: (collection) =>
      Effect.gen(function* () {
        const result = yield* batch([
          statement(
            `INSERT INTO collections (id, slug, name, visibility) VALUES (?, ?, ?, ?)`,
            collection.id,
            collection.slug,
            collection.name,
            collection.visibility,
          ),
        ])
        if (result === TAKEN) return 'taken' as const
        const created = yield* collectionById(collection.id)
        if (created === undefined) return yield* fail('The new collection is gone.')
        return created
      }),

    updateCollection: (collection) =>
      Effect.gen(function* () {
        const result = yield* batch([
          statement(
            `UPDATE collections SET slug = ?, name = ?, visibility = ? WHERE id = ?`,
            collection.slug,
            collection.name,
            collection.visibility,
            collection.id,
          ),
        ])
        if (result === TAKEN) return 'taken' as const
        return (yield* collectionById(collection.id)) ?? ('missing' as const)
      }),

    // The foreign key sets each bookmark's collection to NULL: they become unsorted.
    deleteCollection: (id) => touched(`DELETE FROM collections WHERE id = ? RETURNING id`, id),

    renameTag: (from, to) =>
      Effect.gen(function* () {
        const [found] = yield* all<{ n: number }>(
          `SELECT COUNT(*) AS n FROM bookmark_tags WHERE tag = ?`,
          from,
        )
        if ((found?.n ?? 0) === 0) return 'missing' as const
        // A bookmark that already has the new name keeps one copy.
        yield* batch([
          statement(
            `INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag)
             SELECT bookmark_id, ? FROM bookmark_tags WHERE tag = ?`,
            to,
            from,
          ),
          statement(`DELETE FROM bookmark_tags WHERE tag = ?`, from),
        ])
        return undefined
      }),

    deleteTag: (name) =>
      all<{ bookmark_id: string }>(
        `DELETE FROM bookmark_tags WHERE tag = ? RETURNING bookmark_id`,
        name,
      ).pipe(Effect.map((rows) => (rows.length === 0 ? ('missing' as const) : undefined))),
  }
}
