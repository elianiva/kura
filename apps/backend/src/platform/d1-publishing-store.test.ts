import * as Effect from 'effect/Effect'
import { expect, test } from 'vitest'
import { d1PublishingStore } from './d1-publishing-store.ts'
import { testDatabase } from './test-database.ts'

const database = () => {
  const { sqlite, runner } = testDatabase()
  return { sqlite, store: d1PublishingStore(runner) }
}

const seed = () => {
  const { sqlite, store } = database()
  sqlite.exec(`
    INSERT INTO collections (id, slug, name, visibility) VALUES
      ('c1', 'effect', 'Effect', 'public'),
      ('c2', 'reading', 'Reading', 'public'),
      ('c3', 'secret', 'Secret', 'private');
    INSERT INTO bookmarks (id, url, title, description, collection_id, created_at) VALUES
      ('b1', 'https://effect.website', 'Effect', 'The library', 'c1', '2026-01-01'),
      ('b2', 'https://effect.website/ui', 'Effect UI', NULL, 'c1', '2026-01-02'),
      ('b3', 'https://example.com/post', 'A post', NULL, 'c2', '2026-01-03'),
      ('b4', 'https://hidden.example', 'Hidden', NULL, 'c3', '2026-01-04'),
      ('b5', 'https://unsorted.example', 'Unsorted', NULL, NULL, '2026-01-05');
    INSERT INTO bookmark_tags (bookmark_id, tag) VALUES
      ('b1', 'typescript'), ('b1', 'effect'), ('b2', 'effect'),
      ('b3', 'typescript'), ('b4', 'effect'), ('b4', 'only-private'), ('b5', 'effect');
  `)
  return { sqlite, store }
}

test('the home page lists only public collections and tags of their bookmarks', async () => {
  const { store } = seed()

  const home = await Effect.runPromise(store.home)

  expect(home.collections).toEqual([
    { slug: 'effect', name: 'Effect', bookmarkCount: 2 },
    { slug: 'reading', name: 'Reading', bookmarkCount: 1 },
  ])
  // `effect` is also on a private and an unsorted bookmark: only the two public ones count.
  expect(home.tags).toEqual([
    { name: 'effect', bookmarkCount: 2 },
    { name: 'typescript', bookmarkCount: 2 },
  ])
})

test('a collection page lists its bookmarks, newest first, with sorted tags', async () => {
  const { store } = seed()

  const collection = await Effect.runPromise(store.collection('effect'))

  expect(collection?.bookmarks.map((b) => [b.id, b.tags])).toEqual([
    ['b2', ['effect']],
    ['b1', ['effect', 'typescript']],
  ])
  expect(collection?.bookmarks[1]?.description).toBe('The library')
  expect(collection?.bookmarks[0]?.description).toBeNull()
})

test('a private collection has no page', async () => {
  const { store } = seed()

  expect(await Effect.runPromise(store.collection('secret'))).toBeUndefined()
  expect(await Effect.runPromise(store.collection('missing'))).toBeUndefined()
})

test('a tag page never shows a private or unsorted bookmark', async () => {
  const { store } = seed()

  const tag = await Effect.runPromise(store.tag('effect'))

  expect(tag?.bookmarks.map((b) => b.id)).toEqual(['b2', 'b1'])
  expect(await Effect.runPromise(store.tag('only-private'))).toBeUndefined()
})

test('the search list has every public bookmark with its collection, and nothing else', async () => {
  const { store } = seed()

  const bookmarks = await Effect.runPromise(store.bookmarks)

  expect(bookmarks.map((b) => [b.id, b.collection.slug, b.tags])).toEqual([
    ['b3', 'reading', ['typescript']],
    ['b2', 'effect', ['effect']],
    ['b1', 'effect', ['effect', 'typescript']],
  ])
  expect(bookmarks[0]?.collection.name).toBe('Reading')
})

test('making a collection private removes its bookmarks from every public page at once', async () => {
  const { sqlite, store } = seed()

  sqlite.exec(`UPDATE collections SET visibility = 'private' WHERE id = 'c1'`)

  expect(await Effect.runPromise(store.collection('effect'))).toBeUndefined()
  const home = await Effect.runPromise(store.home)
  expect(home.collections.map((c) => c.slug)).toEqual(['reading'])
  expect(home.tags).toEqual([{ name: 'typescript', bookmarkCount: 1 }])
  expect((await Effect.runPromise(store.bookmarks)).map((b) => b.id)).toEqual(['b3'])
  expect((await Effect.runPromise(store.tag('typescript')))?.bookmarks.map((b) => b.id)).toEqual([
    'b3',
  ])
})

test('deleting a collection unsorts its bookmarks instead of deleting them', () => {
  const { sqlite } = seed()

  sqlite.exec(`DELETE FROM collections WHERE id = 'c1'`)

  const row = sqlite.prepare(`SELECT collection_id FROM bookmarks WHERE id = 'b1'`).get()
  expect(row).toEqual({ collection_id: null })
})
