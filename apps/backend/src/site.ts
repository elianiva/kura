import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as HttpServerRequest from 'effect/http/HttpServerRequest'
import * as HttpServerResponse from 'effect/http/HttpServerResponse'
import { HOME_MARKDOWN_PATH, MARKDOWN_SUFFIX } from '@kura/rpc'
import { PublishingStore } from './contexts/publishing/store.ts'
import * as Text from './contexts/publishing/text.ts'

/**
 * Text views of the public pages: `/llms.txt`, `/sitemap.xml`, `/robots.txt`,
 * and the Markdown of the home page, each public collection, and each public
 * tag. They read only `PublishingStore`, so they show what a visitor may see.
 * Nothing is cached: making a collection private hides it at once (rule 5).
 */

const respond = (body: string, contentType: string, status = 200) =>
  HttpServerResponse.text(body, {
    status,
    contentType: `${contentType}; charset=utf-8`,
    headers: { 'cache-control': 'public, max-age=0, must-revalidate' },
  })

const markdown = (body: string) => respond(body, 'text/markdown')

/** A private collection and a missing one get the same answer, so neither leaks. */
const notFound = respond('# Not found\n', 'text/markdown', 404)

const unavailable = respond('Kura is unavailable. Try again later.\n', 'text/plain', 503)

/** The site's origin, from the request the website Worker forwarded. */
const origin = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  return new URL(request.originalUrl).origin
})

const read = <A>(
  load: (store: PublishingStore['Service']) => Effect.Effect<A, unknown>,
  render: (value: A, origin: string) => HttpServerResponse.HttpServerResponse,
) =>
  Effect.gen(function* () {
    const store = yield* PublishingStore
    const value = yield* load(store)
    return render(value, yield* origin)
  }).pipe(
    Effect.catch((error) =>
      Effect.logError('A public text view failed.', error).pipe(Effect.as(unavailable)),
    ),
  )

/** `/c/<slug>.md` names a collection; `/c/<slug>` stays with the SPA. */
const markdownParam = Effect.map(HttpRouter.params, ({ file }) =>
  file?.endsWith(MARKDOWN_SUFFIX)
    ? decodeURIComponent(file.slice(0, -MARKDOWN_SUFFIX.length))
    : undefined,
)

const byName = <A>(
  load: (store: PublishingStore['Service'], name: string) => Effect.Effect<A | undefined, unknown>,
  render: (value: A, origin: string) => string,
) =>
  Effect.flatMap(markdownParam, (name) =>
    name === undefined
      ? Effect.succeed(notFound)
      : read(
          (store) => load(store, name),
          (value, origin) => (value === undefined ? notFound : markdown(render(value, origin))),
        ),
  )

export const SiteRoutes = Layer.mergeAll(
  HttpRouter.add(
    'GET',
    '/llms.txt',
    read(
      (store) => store.home,
      (home, origin) => respond(Text.llmsText(home, origin), 'text/plain'),
    ),
  ),
  HttpRouter.add(
    'GET',
    '/sitemap.xml',
    read(
      (store) => store.home,
      (home, origin) => respond(Text.sitemap(home, origin), 'application/xml'),
    ),
  ),
  HttpRouter.add(
    'GET',
    '/robots.txt',
    Effect.map(origin, (origin) => respond(Text.robots(origin), 'text/plain')),
  ),
  HttpRouter.add(
    'GET',
    HOME_MARKDOWN_PATH,
    read(
      (store) => store.home,
      (home, origin) => markdown(Text.homeMarkdown(home, origin)),
    ),
  ),
  HttpRouter.add(
    'GET',
    '/c/:file',
    byName((store, slug) => store.collection(slug), Text.collectionMarkdown),
  ),
  HttpRouter.add(
    'GET',
    '/t/:file',
    byName((store, tag) => store.tag(tag), Text.tagMarkdown),
  ),
)
