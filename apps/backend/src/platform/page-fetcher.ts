import * as Effect from 'effect/Effect'
import { addressRefusal } from '../contexts/bookmarks/address.ts'
import { PageFetchError, type PageFetcher } from '../contexts/bookmarks/store.ts'

export const PREVIEW_TIMEOUT_MS = 5_000
export const PREVIEW_MAX_BYTES = 512 * 1024
const MAX_REDIRECTS = 5

const failed = (message: string) => new PageFetchError({ reason: 'failed', message })
const refused = (message: string) => new PageFetchError({ reason: 'refused', message })

/** The status of a refused page, in words for the owner. */
const statusProblem = (status: number) => {
  if (status === 401 || status === 403 || status === 429)
    return `The site refused Kura (${status}).`
  if (status === 404 || status === 410) return `The page was not found (${status}).`
  if (status >= 500) return `The site had an error (${status}).`
  return `The page answered ${status}.`
}

/** Reads at most `limit` bytes of the body, then cancels the rest of the download. */
const readHead = async (response: Response, limit: number): Promise<Uint8Array> => {
  const reader = response.body?.getReader()
  if (reader === undefined) return new Uint8Array()
  const chunks: Array<Uint8Array> = []
  let size = 0
  while (size < limit) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.byteLength
  }
  await reader.cancel().catch(() => undefined)
  const bytes = new Uint8Array(Math.min(size, limit))
  let offset = 0
  for (const chunk of chunks) {
    const part = chunk.subarray(0, bytes.byteLength - offset)
    bytes.set(part, offset)
    offset += part.byteLength
    if (offset >= bytes.byteLength) break
  }
  return bytes
}

const charsetOf = (contentType: string) =>
  /charset\s*=\s*"?([\w-]+)/i.exec(contentType)?.[1]?.toLowerCase() ?? 'utf-8'

const decode = (bytes: Uint8Array, charset: string) => {
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

/**
 * The Preview fetcher: follows redirects by hand so every hop passes the
 * address rule, gives up after 5 seconds in total, and reads at most the
 * first 512 KB. A response that is not HTML answers `html: null`.
 *
 * The rule checks host names and IP literals. Workers cannot resolve DNS
 * first, so a public name that points at a private address is left to the
 * Workers runtime, which does not route to private networks.
 */
export const pageFetcher =
  (fetchImpl: typeof globalThis.fetch = globalThis.fetch): PageFetcher['Service'] =>
  (start) =>
    Effect.tryPromise({
      try: async (signal) => {
        const timeout = AbortSignal.timeout(PREVIEW_TIMEOUT_MS)
        const abort = AbortSignal.any([signal, timeout])
        let url = start
        for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
          const refusal = addressRefusal(url)
          if (refusal !== undefined) throw refused(refusal)
          const response = await fetchImpl(url.href, {
            redirect: 'manual',
            signal: abort,
            headers: {
              accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
              'user-agent': 'Kura Preview (+https://kura.elianiva.com)',
            },
          })
          if (response.status >= 300 && response.status < 400) {
            const location = response.headers.get('location')
            await response.body?.cancel().catch(() => undefined)
            if (location === null) throw failed('A redirect had no location.')
            url = new URL(location, url)
            continue
          }
          if (!response.ok) {
            await response.body?.cancel().catch(() => undefined)
            throw failed(statusProblem(response.status))
          }
          const contentType = response.headers.get('content-type') ?? ''
          if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
            await response.body?.cancel().catch(() => undefined)
            return { url: url.href, html: null }
          }
          const bytes = await readHead(response, PREVIEW_MAX_BYTES)
          return { url: url.href, html: decode(bytes, charsetOf(contentType)) }
        }
        throw failed('The page redirected too many times.')
      },
      catch: (cause) =>
        cause instanceof PageFetchError
          ? cause
          : failed(
              cause instanceof Error && cause.name === 'TimeoutError'
                ? 'The page took longer than 5 seconds.'
                : 'Kura could not reach the site.',
            ),
    })
