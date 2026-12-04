// @vitest-environment node
import { Effect, Layer } from 'effect'
import type { Scope } from 'effect'
import { Router } from 'effect/ui'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'
import { expect, test } from 'vitest'
import { ApiError, NotFound, Unauthorized } from '@kura/rpc'
import type { AdminSession, PublicCollection, PublicHome, PublicTag } from '@kura/rpc'
import { AdminRpc, PublicRpc } from '../platform/rpc.ts'
import { Main } from './main.ts'
import { AppRoute } from './routes.ts'

const effectUi = {
  id: 'b1',
  url: 'https://effect.website/ui',
  title: 'Effect UI',
  description: 'A UI framework built on Effect',
  tags: ['effect', 'ui'],
}
const bare = {
  id: 'b2',
  url: 'https://example.com/bare',
  title: 'Bare',
  description: null,
  tags: [],
}

const home: PublicHome = {
  collections: [{ slug: 'frameworks', name: 'Frameworks', bookmarkCount: 2 }],
  tags: [{ name: 'effect', bookmarkCount: 1 }],
}

// A fake of the two RPC clients. The cast stands in for the client's per-call options. A missing slug or tag answers like the backend does.
const fakeRpc = (
  options: {
    readonly session?: Effect.Effect<AdminSession, Unauthorized | ApiError>
    readonly unavailable?: boolean
  } = {},
) => {
  const collection: PublicCollection = {
    slug: 'frameworks',
    name: 'Frameworks',
    bookmarks: [effectUi, bare],
  }
  const tag: PublicTag = { name: 'effect', bookmarks: [effectUi] }
  return Layer.mergeAll(
    Layer.succeed(PublicRpc, {
      publicHomeGet: () => Effect.succeed(home),
      publicBookmarksGet: () =>
        Effect.succeed(
          collection.bookmarks.map((b) => ({
            ...b,
            collection: { slug: 'frameworks', name: 'Frameworks' },
          })),
        ),
      publicCollectionGet: ({ slug }: { slug: string }) =>
        options.unavailable
          ? Effect.fail(new ApiError({ message: 'Unavailable' }))
          : slug === collection.slug
            ? Effect.succeed(collection)
            : Effect.fail(new NotFound({ message: 'No such collection' })),
      publicTagGet: ({ tag: name }: { tag: string }) =>
        name === tag.name
          ? Effect.succeed(tag)
          : Effect.fail(new NotFound({ message: 'No such tag' })),
    } as unknown as PublicRpc['Service']),
    Layer.succeed(AdminRpc, {
      adminSessionGet: () => options.session ?? Effect.succeed({ email: 'owner@kura.test' }),
      adminLibraryGet: () =>
        options.session ?? Effect.succeed({ bookmarks: [], collections: [], tags: [] }),
    } as unknown as AdminRpc['Service']),
  )
}

const mountApp = HtmlPlay.make(Main, Router.props(AppRoute))

const run = <A, E>(
  url: string,
  steps: Effect.Effect<
    A,
    E,
    Scope.Scope | TestHost.TestHost | Router.Router | PublicRpc | AdminRpc
  >,
  rpc = fakeRpc(),
) =>
  Effect.runPromise(
    steps.pipe(
      Effect.scoped,
      Effect.provide(
        rpc.pipe(
          Layer.provideMerge(Router.memory({ routes: AppRoute, url })),
          Layer.provideMerge(TestHost.layer()),
        ),
      ),
    ),
  )

const link = (name: string) => HtmlLocator.role('link', { name })

test('the home page lists public collections and tags as links', () =>
  run(
    '/',
    Effect.gen(function* () {
      const play = yield* mountApp
      expect(play.root.head().title).toBe('Kura')
      yield* play.expect(link('Frameworks')).toHaveAttributes({ href: '/c/frameworks' })
      yield* play.expect(link('effect')).toHaveAttributes({ href: '/t/effect' })
    }),
  ))

test('the home search runs on Enter or a tag pick and keeps the text in the URL', () =>
  run(
    '/',
    Effect.gen(function* () {
      const play = yield* mountApp
      const router = yield* Router.Router
      const box = HtmlLocator.role('searchbox', { name: 'Search bookmarks' })
      yield* play.type(box, 'framewrk')
      // Typing alone does not search.
      yield* play.expect(link('Effect UI')).toBeAbsent()
      expect(router.location().url).toBe('/')
      yield* play.submit(box)
      // A typo in the collection's name still finds both of its bookmarks.
      yield* play.expect(link('Effect UI')).toExist()
      yield* play.expect(link('Bare')).toExist()
      expect(router.location().url).toBe('/?q=framewrk')

      yield* play.type(box, 'framewrk #eff')
      yield* play.click(HtmlLocator.role('button', { name: '#effect' }))
      yield* play.expect(link('Effect UI')).toExist()
      yield* play.expect(link('Bare')).toBeAbsent()
      expect(router.location().url).toBe('/?q=framewrk+%23effect+')
    }),
  ))

test('a search link opens with its results', () =>
  run(
    '/?q=%23effect',
    Effect.gen(function* () {
      const play = yield* mountApp
      yield* play.expect(link('Effect UI')).toExist()
      yield* play.expect(link('Bare')).toBeAbsent()
      yield* play.expect(link('Frameworks')).toHaveAttributes({ href: '/c/frameworks' })
    }),
  ))

test('a collection page lists its bookmarks, with external links and tag links', () =>
  run(
    '/c/frameworks',
    Effect.gen(function* () {
      const play = yield* mountApp
      expect(play.root.head().title).toBe('Frameworks · Kura')
      yield* play.expect(link('Effect UI')).toHaveAttributes({
        href: 'https://effect.website/ui',
        target: '_blank',
        rel: 'noopener noreferrer',
      })
      yield* play.expect(Locator.text('A UI framework built on Effect')).toExist()
      yield* play.expect(link('ui')).toHaveAttributes({ href: '/t/ui' })
      yield* play.expect(link('Bare')).toExist()
    }),
  ))

test('a tag page lists only the bookmarks of that tag', () =>
  run(
    '/t/effect',
    Effect.gen(function* () {
      const play = yield* mountApp
      expect(play.root.head().title).toBe('effect · Kura')
      yield* play.expect(link('Effect UI')).toExist()
      yield* play.expect(link('Bare')).toBeAbsent()
    }),
  ))

test('a collection that is missing or private shows the not-found state', () =>
  run(
    '/c/secret',
    Effect.gen(function* () {
      const play = yield* mountApp
      yield* play.expect(Locator.text('Collection not found.')).toExist()
      expect(play.root.head().title).toBe('Not found · Kura')
    }),
  ))

test('a tag with no public bookmark shows the not-found state', () =>
  run(
    '/t/nothing',
    Effect.gen(function* () {
      const play = yield* mountApp
      yield* play.expect(Locator.text('Tag not found.')).toExist()
      expect(play.root.head().title).toBe('Not found · Kura')
    }),
  ))

test('another failure shows an error, not the not-found state', () =>
  run(
    '/c/frameworks',
    Effect.gen(function* () {
      const play = yield* mountApp
      yield* play.expect(Locator.text('Could not load.')).toExist()
      yield* play.expect(Locator.text('Collection not found.')).toBeAbsent()
    }),
    fakeRpc({ unavailable: true }),
  ))

test('the admin page shows the signed-in email', () =>
  run(
    '/admin',
    Effect.gen(function* () {
      const play = yield* mountApp
      yield* play.expect(Locator.text('owner@kura.test')).toExist()
      expect(play.root.head().title).toBe('Admin · Kura')
    }),
  ))

test('the admin page says so when the request is not signed in', () =>
  run(
    '/admin',
    Effect.gen(function* () {
      const play = yield* mountApp
      yield* play.expect(Locator.text('Not signed in.')).toExist()
    }),
    fakeRpc({ session: Effect.fail(new Unauthorized({ message: 'No Access token' })) }),
  ))

test('any other path shows the not-found page', () =>
  run(
    '/nope/at/all',
    Effect.gen(function* () {
      const play = yield* mountApp
      yield* play.expect(Locator.text('Page not found.')).toExist()
      expect(play.root.head().title).toBe('Page not found · Kura')
    }),
  ))
