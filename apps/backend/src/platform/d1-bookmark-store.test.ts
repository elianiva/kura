import * as Effect from 'effect/Effect'
import { expect, test } from 'vitest'
import { d1BookmarkStore } from './d1-bookmark-store.ts'
import { testDatabase } from './test-database.ts'

const setup = () => {
  const { sqlite, runner } = testDatabase()
  return { sqlite, store: d1BookmarkStore(runner) }
}

const bookmark = (id: string, url: string, tags: ReadonlyArray<string> = []) => ({
  id,
  url,
  title: id.toUpperCase(),
  description: null,
  tags,
  collectionId: null,
})

test('saving replaces the tags of a bookmark instead of adding to them', async () => {
  const { store } = setup()

  await Effect.runPromise(store.saveBookmark(bookmark('b1', 'https://a.example/', ['a', 'b'])))
  const saved = await Effect.runPromise(
    store.saveBookmark(bookmark('b1', 'https://a.example/', ['b', 'c'])),
  )

  expect(saved).toMatchObject({ id: 'b1', tags: ['b', 'c'], collectionId: null })
})

test('a URL another bookmark has is taken, and the failed save changes nothing', async () => {
  const { store } = setup()
  await Effect.runPromise(store.saveBookmark(bookmark('b1', 'https://a.example/', ['keep'])))
  await Effect.runPromise(store.saveBookmark(bookmark('b2', 'https://b.example/')))

  const result = await Effect.runPromise(
    store.saveBookmark(bookmark('b2', 'https://a.example/', ['lost'])),
  )
  const library = await Effect.runPromise(store.library)

  expect(result).toBe('taken')
  // The tag rewrite ran in the same batch and rolled back with it.
  expect(library.tags).toEqual([{ name: 'keep', bookmarkCount: 1 }])
  expect(library.bookmarks.find((b) => b.id === 'b2')?.url).toBe('https://b.example/')
})

test('deleting a collection unsorts its bookmarks, and counts follow moves', async () => {
  const { store } = setup()
  await Effect.runPromise(
    store.createCollection({ id: 'c1', slug: 'one', name: 'One', visibility: 'public' }),
  )
  await Effect.runPromise(store.saveBookmark(bookmark('b1', 'https://a.example/')))
  await Effect.runPromise(store.moveBookmark('b1', 'c1'))

  expect((await Effect.runPromise(store.library)).collections[0]?.bookmarkCount).toBe(1)
  expect(await Effect.runPromise(store.deleteCollection('c1'))).toBeUndefined()
  expect(await Effect.runPromise(store.deleteCollection('c1'))).toBe('missing')
  expect((await Effect.runPromise(store.library)).bookmarks[0]?.collectionId).toBeNull()
})

test('a slug change onto another collection is taken, and a missing collection is missing', async () => {
  const { store } = setup()
  await Effect.runPromise(
    store.createCollection({ id: 'c1', slug: 'one', name: 'One', visibility: 'public' }),
  )
  await Effect.runPromise(
    store.createCollection({ id: 'c2', slug: 'two', name: 'Two', visibility: 'private' }),
  )

  expect(
    await Effect.runPromise(
      store.updateCollection({ id: 'c2', slug: 'one', name: 'Two', visibility: 'private' }),
    ),
  ).toBe('taken')
  expect(
    await Effect.runPromise(
      store.updateCollection({ id: 'c9', slug: 'nine', name: 'Nine', visibility: 'private' }),
    ),
  ).toBe('missing')
})

test('renaming a tag onto one the bookmark already has keeps a single copy', async () => {
  const { store } = setup()
  await Effect.runPromise(
    store.saveBookmark(bookmark('b1', 'https://a.example/', ['js', 'javascript'])),
  )
  await Effect.runPromise(store.saveBookmark(bookmark('b2', 'https://b.example/', ['js'])))

  await Effect.runPromise(store.renameTag('js', 'javascript'))

  expect((await Effect.runPromise(store.library)).tags).toEqual([
    { name: 'javascript', bookmarkCount: 2 },
  ])
  expect(await Effect.runPromise(store.renameTag('js', 'x'))).toBe('missing')
})
