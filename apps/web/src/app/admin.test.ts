// @vitest-environment node
import { Deferred, Effect, Layer } from 'effect'
import type { Scope } from 'effect'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'
import { expect, test } from 'vitest'
import { Invalid } from '@kura/rpc'
import type { AdminBookmark, AdminCollection, BookmarkInput, Library, Preview } from '@kura/rpc'
import { AdminRpc, PublicRpc } from '../platform/rpc.ts'
import { Main } from './main.ts'
import { AppRoute } from './routes.ts'

const collection: AdminCollection = {
  id: 'c1',
  slug: 'frameworks',
  name: 'Frameworks',
  visibility: 'public',
  bookmarkCount: 1,
}
const saved: AdminBookmark = {
  id: 'b1',
  url: 'https://effect.website/',
  title: 'Effect',
  description: 'The library',
  tags: ['typescript'],
  collectionId: 'c1',
  createdAt: '2026-01-01',
}

/**
 * The admin API over an in-memory library. It answers the way the backend
 * does for the cases these tests reach, and records what the page sent.
 */
const fakeAdmin = (
  options: {
    readonly previews?: Record<string, Preview>
    /** When set, saves wait for it, so a test can look at the page mid-save. */
    readonly gate?: Deferred.Deferred<void>
    readonly refuseSave?: string
  } = {},
) => {
  let library: Library = {
    bookmarks: [saved],
    collections: [collection],
    tags: [{ name: 'typescript', bookmarkCount: 1 }],
  }
  const sent: Array<BookmarkInput> = []
  const recount = (bookmarks: ReadonlyArray<AdminBookmark>, collections = library.collections) => {
    const tags = new Map<string, number>()
    for (const b of bookmarks) for (const t of b.tags) tags.set(t, (tags.get(t) ?? 0) + 1)
    library = {
      bookmarks,
      collections: collections.map((c) => ({
        ...c,
        bookmarkCount: bookmarks.filter((b) => b.collectionId === c.id).length,
      })),
      tags: [...tags]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, bookmarkCount]) => ({ name, bookmarkCount })),
    }
  }
  const service = {
    adminSessionGet: () => Effect.succeed({ email: 'owner@kura.test' }),
    adminLibraryGet: () => Effect.sync(() => library),
    adminPreviewGet: ({ url }: { url: string }) =>
      Effect.succeed(
        options.previews?.[url] ?? {
          url,
          title: null,
          description: null,
          suggestedTags: [],
          problem: null,
        },
      ),
    adminBookmarkSave: (input: BookmarkInput) =>
      Effect.gen(function* () {
        if (options.gate !== undefined) yield* Deferred.await(options.gate)
        sent.push(input)
        if (options.refuseSave !== undefined) {
          return yield* new Invalid({ message: options.refuseSave })
        }
        const row: AdminBookmark = {
          id: input.id ?? `b${library.bookmarks.length + 1}`,
          url: input.url,
          title: input.title.trim(),
          description: input.description,
          tags: [...input.tags].sort(),
          collectionId: input.collectionId,
          createdAt: '2026-02-01',
        }
        recount([row, ...library.bookmarks.filter((b) => b.id !== row.id)])
        return row
      }),
    adminBookmarkMove: ({ id, collectionId }: { id: string; collectionId: string | null }) =>
      Effect.sync(() =>
        recount(library.bookmarks.map((b) => (b.id === id ? { ...b, collectionId } : b))),
      ),
    adminCollectionCreate: (input: {
      name: string
      slug: string
      visibility: 'private' | 'public'
    }) =>
      Effect.sync(() => {
        const row = { id: 'c2', ...input, slug: input.slug || 'reading', bookmarkCount: 0 }
        recount(library.bookmarks, [...library.collections, row])
        return row
      }),
    adminCollectionUpdate: (input: AdminCollection) =>
      Effect.sync(() => {
        recount(
          library.bookmarks,
          library.collections.map((c) => (c.id === input.id ? { ...c, ...input } : c)),
        )
        return library.collections.find((c) => c.id === input.id)!
      }),
    adminCollectionDelete: ({ id }: { id: string }) =>
      Effect.sync(() =>
        recount(
          library.bookmarks.map((b) => (b.collectionId === id ? { ...b, collectionId: null } : b)),
          library.collections.filter((c) => c.id !== id),
        ),
      ),
    adminTagRename: ({ from, to }: { from: string; to: string }) =>
      Effect.sync(() =>
        recount(
          library.bookmarks.map((b) => ({ ...b, tags: b.tags.map((t) => (t === from ? to : t)) })),
        ),
      ),
  }
  return {
    sent,
    library: () => library,
    layer: Layer.mergeAll(
      Layer.succeed(AdminRpc, service as unknown as AdminRpc['Service']),
      Layer.succeed(PublicRpc, {} as unknown as PublicRpc['Service']),
    ),
  }
}

const mountApp = HtmlPlay.make(Main, Router.props(AppRoute))

const run = <A, E>(
  url: string,
  admin: ReturnType<typeof fakeAdmin>,
  steps: Effect.Effect<
    A,
    E,
    Scope.Scope | TestHost.TestHost | Router.Router | PublicRpc | AdminRpc
  >,
) =>
  Effect.runPromise(
    steps.pipe(
      Effect.scoped,
      Effect.provide(
        admin.layer.pipe(
          Layer.provideMerge(Router.memory({ routes: AppRoute, url })),
          Layer.provideMerge(TestHost.layer()),
        ),
      ),
    ),
  )

const button = (name: string) => HtmlLocator.role('button', { name })
const textbox = (name: string) => HtmlLocator.role('textbox', { name })
const quickUrl = textbox('URL')

test('pasting a URL reads its Preview into the form, and a suggestion becomes a tag on save', async () => {
  const admin = fakeAdmin({
    previews: {
      'https://blog.example/post?utm=x': {
        url: 'https://blog.example/post',
        title: 'A good post',
        description: 'About Effect',
        suggestedTags: ['effect', 'typescript'],
        problem: null,
      },
    },
  })
  await run(
    '/admin',
    admin,
    Effect.gen(function* () {
      const play = yield* mountApp
      yield* play.type(quickUrl, 'https://blog.example/post?utm=x')
      yield* play.submit(quickUrl)

      const form = HtmlLocator.role('form', { name: 'New bookmark' })
      yield* play.expect(textbox('Title')).toHaveValue('A good post')
      yield* play
        .expect(Locator.inside(form, textbox('URL')))
        .toHaveValue('https://blog.example/post')
      yield* play.click(button('Add tag effect'))
      yield* play.click(button('Save'))

      yield* play.expect(form).toBeAbsent()
      yield* play.expect(HtmlLocator.role('link', { name: 'A good post' })).toExist()
    }),
  )

  expect(admin.sent).toEqual([
    {
      id: null,
      url: 'https://blog.example/post',
      title: 'A good post',
      description: 'About Effect',
      tags: ['effect'],
      collectionId: null,
    },
  ])
})

test('a save shows in the list before the server answers', async () => {
  const gate = Effect.runSync(Deferred.make<void>())
  const admin = fakeAdmin({ gate })
  await run(
    '/admin',
    admin,
    Effect.gen(function* () {
      const play = yield* mountApp
      yield* play.submit(quickUrl)
      yield* play.type(
        Locator.inside(HtmlLocator.role('form', { name: 'New bookmark' }), textbox('URL')),
        'https://new.example',
      )
      yield* play.type(textbox('Title'), 'Fresh')
      yield* play.click(button('Save'))

      // Still waiting on the server: the row is there, marked pending.
      expect(admin.sent).toEqual([])
      yield* play.expect(HtmlLocator.role('link', { name: 'Fresh' })).toExist()
      yield* play.expect(button('All 2')).toExist()

      yield* Deferred.succeed(gate, undefined)
      yield* play.expect(button('Edit Fresh')).toBeDisabled(false)
    }),
  )
  expect(admin.library().bookmarks.map((b) => b.title)).toEqual(['Fresh', 'Effect'])
})

test('a refused save takes the row back and reopens the form with the reason and the draft', () =>
  run(
    '/admin',
    fakeAdmin({ refuseSave: 'Another bookmark already has this URL.' }),
    Effect.gen(function* () {
      const play = yield* mountApp
      yield* play.click(button('Edit Effect'))
      yield* play.type(textbox('Title'), 'Renamed')
      yield* play.click(button('Save'))

      yield* play.expect(Locator.text('Another bookmark already has this URL.')).toExist()
      yield* play.expect(textbox('Title')).toHaveValue('Renamed')
      yield* play.expect(HtmlLocator.role('link', { name: 'Renamed' })).toBeAbsent()
    }),
  ))

test('refresh writes the title and suggestions but keeps the URL and the tags', async () => {
  const admin = fakeAdmin({
    previews: {
      'https://effect.website/': {
        url: 'https://effect.website/docs',
        title: 'Effect – the docs',
        description: null,
        suggestedTags: ['typescript', 'effect'],
        problem: null,
      },
    },
  })
  await run(
    '/admin',
    admin,
    Effect.gen(function* () {
      const play = yield* mountApp
      yield* play.click(button('Edit Effect'))
      yield* play.click(button('Refresh'))

      yield* play.expect(textbox('Title')).toHaveValue('Effect – the docs')
      // The page has no description: the owner's stays.
      yield* play.expect(textbox('Description')).toHaveValue('The library')
      yield* play.expect(textbox('Tags')).toHaveValue('typescript')
      // `typescript` is already a tag, so only `effect` is offered.
      yield* play.expect(button('Add tag typescript')).toBeAbsent()
      yield* play.expect(button('Add tag effect')).toExist()
      yield* play.click(button('Save'))
    }),
  )
  expect(admin.sent[0]).toMatchObject({
    id: 'b1',
    url: 'https://effect.website/',
    tags: ['typescript'],
  })
})

test('a Preview that could not read the page says why, and the form still saves', async () => {
  const admin = fakeAdmin({
    previews: {
      'https://blocked.example/': {
        url: 'https://blocked.example/',
        title: null,
        description: null,
        suggestedTags: [],
        problem: 'The site refused Kura (403).',
      },
    },
  })
  await run(
    '/admin',
    admin,
    Effect.gen(function* () {
      const play = yield* mountApp
      yield* play.type(quickUrl, 'https://blocked.example/')
      yield* play.submit(quickUrl)

      yield* play.expect(HtmlLocator.role('status')).toHaveText('The site refused Kura (403).')
      yield* play.type(textbox('Title'), 'Typed by hand')
      yield* play.click(button('Save'))
    }),
  )
  expect(admin.sent[0]).toMatchObject({ url: 'https://blocked.example/', title: 'Typed by hand' })
})

test('moving a bookmark to unsorted updates the collection counts at once', () =>
  run(
    '/admin',
    fakeAdmin(),
    Effect.gen(function* () {
      const play = yield* mountApp
      yield* play.expect(button('Frameworks 1')).toExist()
      yield* play.change(HtmlLocator.role('combobox', { name: 'Collection of Effect' }), '')
      yield* play.expect(button('Frameworks 0')).toExist()
      yield* play.expect(button('Unsorted 1')).toExist()
    }),
  ))

test('collections: create, make private, and delete after a confirm', async () => {
  const admin = fakeAdmin()
  await run(
    '/admin/collections',
    admin,
    Effect.gen(function* () {
      const play = yield* mountApp
      expect(play.root.head().title).toBe('Collections · Admin · Kura')
      yield* play.type(textbox('Name'), 'Reading')
      yield* play.click(button('Create'))
      yield* play.expect(Locator.text('Reading')).toExist()

      const isPublic = HtmlLocator.role('switch', { name: 'Frameworks is public' })
      yield* play.expect(isPublic).toBeChecked(true)
      yield* play.click(isPublic)
      yield* play.expect(isPublic).toBeChecked(false)

      yield* play.click(button('Delete Frameworks'))
      yield* play.click(button('Delete it'))
      yield* play.expect(isPublic).toBeAbsent()
    }),
  )
  expect(admin.library().collections.map((c) => [c.name, c.visibility])).toEqual([
    ['Reading', 'private'],
  ])
  // Rule 7: the bookmark is unsorted, not deleted.
  expect(admin.library().bookmarks.map((b) => b.collectionId)).toEqual([null])
})

test('tags: rename one', async () => {
  const admin = fakeAdmin()
  await run(
    '/admin/tags',
    admin,
    Effect.gen(function* () {
      const play = yield* mountApp
      yield* play.click(button('Rename typescript'))
      yield* play.type(textbox('New name'), 'ts')
      yield* play.click(button('Save'))
      yield* play.expect(button('Rename ts')).toExist()
    }),
  )
  expect(admin.library().tags).toEqual([{ name: 'ts', bookmarkCount: 1 }])
})
