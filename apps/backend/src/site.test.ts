import * as Effect from 'effect/Effect'
import { beforeAll, expect, test } from 'vitest'
import { Unauthorized } from '@kura/rpc'
import { PageFetchError } from './contexts/bookmarks/store.ts'
import { handlerFor } from './handler.ts'
import { d1BookmarkStore } from './platform/d1-bookmark-store.ts'
import { d1PublishingStore } from './platform/d1-publishing-store.ts'
import { testDatabase } from './platform/test-database.ts'

const refuse = () => Effect.fail(new Unauthorized({ message: 'No.' }))

const { runner } = testDatabase()
const kura = handlerFor({
  store: d1PublishingStore(runner),
  bookmarks: d1BookmarkStore(runner),
  fetcher: () => Effect.fail(new PageFetchError({ reason: 'failed', message: 'offline' })),
  verifier: refuse,
  mcpVerifier: refuse,
})

/**
 * One public collection, one private collection, and one unsorted bookmark. The
 * `web` tag sits on all three bookmarks; `secret` and `loose` only on private ones.
 */
beforeAll(async () => {
  const store = d1BookmarkStore(runner)
  const seed = Effect.gen(function* () {
    yield* store.createCollection({
      id: 'c1',
      slug: 'effect',
      name: 'Effect',
      visibility: 'public',
    })
    yield* store.createCollection({ id: 'c2', slug: 'diary', name: 'Diary', visibility: 'private' })
    yield* store.saveBookmark({
      id: 'b1',
      url: 'https://effect.website/',
      title: 'Effect [docs] *v4*',
      description: 'The guide',
      tags: ['effect', 'web'],
      collectionId: 'c1',
    })
    yield* store.saveBookmark({
      id: 'b2',
      url: 'https://private.example/',
      title: 'Private page',
      description: null,
      tags: ['secret', 'web'],
      collectionId: 'c2',
    })
    yield* store.saveBookmark({
      id: 'b3',
      url: 'https://unsorted.example/',
      title: 'Unsorted page',
      description: null,
      tags: ['loose', 'web'],
      collectionId: null,
    })
  })
  await Effect.runPromise(seed)
})

const get = async (path: string) => {
  const response = await kura.handler(new Request(`https://kura.test${path}`))
  return {
    status: response.status,
    type: response.headers.get('content-type'),
    body: await response.text(),
  }
}

const hidden = [
  'Diary',
  'diary',
  'Private page',
  'private.example',
  'Unsorted page',
  'secret',
  'loose',
]

test.each(['/index.md', '/c/effect.md', '/t/web.md', '/llms.txt', '/sitemap.xml'])(
  '%s shows no private collection, unsorted bookmark, or private tag',
  async (path) => {
    const { status, body } = await get(path)

    expect(status).toBe(200)
    for (const word of hidden) expect(body).not.toContain(word)
  },
)

test('the home page Markdown lists public collections and tags with their Markdown links', async () => {
  const { type, body } = await get('/index.md')

  expect(type).toBe('text/markdown; charset=utf-8')
  expect(body).toContain('- [Effect](<https://kura.test/c/effect.md>): 1 bookmark')
  // `web` counts only the bookmark in the public collection (rule 4).
  expect(body).toContain('- [web](<https://kura.test/t/web.md>): 1 bookmark')
})

test('a collection page lists its bookmarks, and Markdown in a title is escaped', async () => {
  const { body } = await get('/c/effect.md')

  expect(body).toContain('# Effect\n')
  expect(body).toContain('- [Effect \\[docs\\] \\*v4\\*](<https://effect.website/>)\n  The guide\n')
  expect(body).toContain('  Tags: [#effect](<https://kura.test/t/effect.md>)')
})

test.each([
  ['a private collection', '/c/diary.md'],
  ['a missing collection', '/c/nope.md'],
  ['a tag only on a private bookmark', '/t/secret.md'],
  ['a tag only on an unsorted bookmark', '/t/loose.md'],
  ['a missing tag', '/t/nope.md'],
])('%s is the same 404', async (_name, path) => {
  expect(await get(path)).toEqual({
    status: 404,
    type: 'text/markdown; charset=utf-8',
    body: '# Not found\n',
  })
})

test('llms.txt names the Markdown scheme and the MCP server', async () => {
  const { type, body } = await get('/llms.txt')

  expect(type).toBe('text/plain; charset=utf-8')
  expect(body).toMatch(/^# Kura\n\n> /)
  expect(body).toContain('- [Effect](<https://kura.test/c/effect.md>): collection, 1 bookmark')
  expect(body).toContain('- [MCP server](<https://kura.test/mcp>)')
})

test('the sitemap lists the public pages, and robots.txt keeps crawlers out of the admin area', async () => {
  const sitemap = await get('/sitemap.xml')
  const robots = await get('/robots.txt')

  expect(sitemap.body.match(/<loc>[^<]+<\/loc>/g)).toEqual([
    '<loc>https://kura.test/</loc>',
    '<loc>https://kura.test/c/effect</loc>',
    '<loc>https://kura.test/t/effect</loc>',
    '<loc>https://kura.test/t/web</loc>',
  ])
  expect(robots.body).toBe(
    'User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nDisallow: /mcp\n\nSitemap: https://kura.test/sitemap.xml\n',
  )
})

test('making a collection private hides it from the text views at once', async () => {
  const store = d1BookmarkStore(runner)
  await Effect.runPromise(
    store.updateCollection({ id: 'c1', slug: 'effect', name: 'Effect', visibility: 'private' }),
  )

  expect((await get('/c/effect.md')).status).toBe(404)
  expect((await get('/t/web.md')).status).toBe(404)
  expect((await get('/index.md')).body).not.toContain('effect')

  await Effect.runPromise(
    store.updateCollection({ id: 'c1', slug: 'effect', name: 'Effect', visibility: 'public' }),
  )
})
