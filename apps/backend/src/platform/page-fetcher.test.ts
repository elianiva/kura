import * as Effect from 'effect/Effect'
import { expect, test } from 'vitest'
import { pageFetcher, PREVIEW_MAX_BYTES } from './page-fetcher.ts'

const fetchWith =
  (routes: Record<string, () => Response>, seen: Array<string> = []): typeof fetch =>
  (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    seen.push(url)
    const route = routes[url]
    return Promise.resolve(route ? route() : new Response('missing', { status: 404 }))
  }

const html = (body: string | ReadableStream<Uint8Array>) =>
  new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } })

const read = (fetchImpl: typeof fetch, url: string) =>
  Effect.runPromise(Effect.result(pageFetcher(fetchImpl)(new URL(url))))

test('a redirect to a private address is refused before it is fetched', async () => {
  const seen: Array<string> = []
  const result = await read(
    fetchWith(
      {
        'https://short.example/x': () =>
          new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }),
      },
      seen,
    ),
    'https://short.example/x',
  )

  expect(result).toMatchObject({ failure: { _tag: 'PageFetchError', reason: 'refused' } })
  expect(seen).toEqual(['https://short.example/x'])
})

test('it follows public redirects and reports the final URL', async () => {
  const result = await read(
    fetchWith({
      'https://a.example/': () => new Response(null, { status: 301, headers: { location: '/b' } }),
      'https://a.example/b': () => html('<title>B</title>'),
    }),
    'https://a.example/',
  )

  expect(result).toMatchObject({
    success: { url: 'https://a.example/b', html: '<title>B</title>' },
  })
})

test('it reads at most the first 512 KB and stops the download', async () => {
  let pulled = 0
  const chunk = new Uint8Array(64 * 1024).fill(97)
  const endless = new ReadableStream<Uint8Array>({
    pull: (controller) => {
      pulled++
      controller.enqueue(chunk)
    },
  })

  const result = await read(
    fetchWith({ 'https://big.example/': () => html(endless) }),
    'https://big.example/',
  )

  expect(result._tag).toBe('Success')
  if (result._tag === 'Success') expect(result.success.html).toHaveLength(PREVIEW_MAX_BYTES)
  expect(pulled).toBeLessThan(12)
})

test('a response that is not HTML gives no HTML, and an error status fails', async () => {
  const image = await read(
    fetchWith({
      'https://img.example/a.png': () =>
        new Response('png', { headers: { 'content-type': 'image/png' } }),
    }),
    'https://img.example/a.png',
  )
  const status = (code: number) =>
    read(
      fetchWith({ 'https://s.example/': () => new Response('x', { status: code }) }),
      'https://s.example/',
    )

  expect(image).toMatchObject({ success: { html: null } })
  expect(await status(404)).toMatchObject({ failure: { message: 'The page was not found (404).' } })
  expect(await status(403)).toMatchObject({ failure: { message: 'The site refused Kura (403).' } })
  expect(await status(503)).toMatchObject({ failure: { message: 'The site had an error (503).' } })
})
