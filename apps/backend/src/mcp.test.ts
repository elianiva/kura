import * as Effect from 'effect/Effect'
import { expect, test } from 'vitest'
import { Unauthorized } from '@kura/rpc'
import { PageFetchError, type PageFetcher } from './contexts/bookmarks/store.ts'
import { handlerFor } from './handler.ts'
import { d1BookmarkStore } from './platform/d1-bookmark-store.ts'
import { d1PublishingStore } from './platform/d1-publishing-store.ts'
import { testDatabase } from './platform/test-database.ts'

/** Accepts one token each, as the two Access applications have different audiences. */
const verifierFor = (accepted: string) => (token: string | undefined) =>
  token === accepted
    ? Effect.succeed({ email: 'owner@kura.test' })
    : Effect.fail(new Unauthorized({ message: 'The Access token is not valid.' }))

const pages: PageFetcher['Service'] = (url) =>
  url.hostname === 'down.example'
    ? Effect.fail(new PageFetchError({ reason: 'failed', message: 'timeout' }))
    : Effect.succeed({
        url: url.href,
        html: `<title>Effect</title><link rel="canonical" href="https://effect.website/">
          <meta name="keywords" content="TypeScript, Effect UI">`,
      })

const kura = () => {
  const { runner } = testDatabase()
  let next = 0
  return handlerFor({
    store: d1PublishingStore(runner),
    bookmarks: d1BookmarkStore(runner),
    fetcher: pages,
    verifier: verifierFor('admin-token'),
    mcpVerifier: verifierFor('mcp-token'),
    newId: () => `id-${++next}`,
  })
}

type Kura = ReturnType<typeof kura>

const URL_MCP = 'https://kura.test/mcp'

/** One MCP 2026-07-28 request, as a client sends it after OAuth. */
const rpc = async (
  kura: Kura,
  method: string,
  params: Record<string, unknown> = {},
  token: string | null = 'mcp-token',
) => {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': '2026-07-28',
    'mcp-method': method,
  }
  if (typeof params.name === 'string') headers['mcp-name'] = params.name
  if (token !== null) headers['cf-access-jwt-assertion'] = token
  return kura.handler(
    new Request(URL_MCP, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    }),
  )
}

type ToolResult = { isError: boolean; content: Array<{ type: string; text: string }> }

const call = async (kura: Kura, name: string, args: Record<string, unknown> = {}) => {
  const response = await rpc(kura, 'tools/call', { name, arguments: args })
  expect(response.status).toBe(200)
  const { result } = (await response.json()) as { result: ToolResult }
  return { isError: result.isError, text: result.content.map((c) => c.text).join('\n') }
}

test('a request without a token, or with the admin token, is refused with a pointer to OAuth', async () => {
  const handler = kura()

  const missing = await rpc(handler, 'tools/list', {}, null)
  const admin = await rpc(handler, 'tools/list', {}, 'admin-token')

  expect(missing.status).toBe(401)
  expect(missing.headers.get('www-authenticate')).toBe(
    'Bearer realm="kura", resource_metadata="https://kura.test/.well-known/oauth-protected-resource/mcp"',
  )
  expect(admin.status).toBe(401)
  expect(admin.headers.get('www-authenticate')).toContain('error="invalid_token"')
  expect(await admin.json()).toMatchObject({ error: 'invalid_token' })
})

test('the protected-resource metadata is public and names the site as authorization server', async () => {
  const response = await kura().handler(
    new Request('https://kura.test/.well-known/oauth-protected-resource/mcp'),
  )

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    resource: 'https://kura.test/mcp',
    authorization_servers: ['https://kura.test'],
    bearer_methods_supported: ['header'],
    resource_name: 'Kura',
  })
})

test('tools/list marks read-only and destructive tools', async () => {
  const response = await rpc(kura(), 'tools/list')
  const { result } = (await response.json()) as {
    result: {
      tools: Array<{
        name: string
        annotations: { readOnlyHint: boolean; destructiveHint: boolean }
      }>
    }
  }
  const hints = Object.fromEntries(
    result.tools.map((t) => [t.name, [t.annotations.readOnlyHint, t.annotations.destructiveHint]]),
  )

  expect(hints).toEqual({
    get_library: [true, false],
    search_bookmarks: [true, false],
    get_bookmark: [true, false],
    preview_url: [true, false],
    save_bookmark: [false, true],
    update_bookmark: [false, true],
    move_bookmark: [false, true],
    delete_bookmark: [false, true],
    create_collection: [false, false],
    update_collection: [false, true],
    delete_collection: [false, true],
    rename_tag: [false, true],
    delete_tag: [false, true],
  })
})

test('the owner manages the library through tools, with the same rules as /admin', async () => {
  const handler = kura()
  const publicHome = async () =>
    (await handler.handler(new Request('https://kura.test/index.md'))).text()

  expect(
    await call(handler, 'create_collection', { name: 'Reading List', visibility: 'public' }),
  ).toEqual({ isError: false, text: 'Created collection reading-list (public).' })

  const saved = await call(handler, 'save_bookmark', {
    url: 'https://effect.website',
    title: '  Effect  ',
    tags: ['Effect UI', 'TypeScript'],
    collection: 'reading-list',
  })
  expect(saved.text).toContain('Saved.\nid: id-2\nurl: https://effect.website/\ntitle: Effect')
  expect(saved.text).toContain('tags: effect-ui, typescript')
  expect(saved.text).toContain('collection: reading-list (public)')

  // Saving the URL again updates that bookmark and keeps what is left out (rule 3).
  const again = await call(handler, 'save_bookmark', {
    url: 'https://effect.website/',
    title: 'Effect docs',
  })
  expect(again.text).toContain('Updated the bookmark that already had this URL.\nid: id-2')
  expect(again.text).toContain('tags: effect-ui, typescript')
  expect(await publicHome()).toContain('effect-ui')

  const found = await call(handler, 'search_bookmarks', { query: 'DOCS', tag: 'Effect UI' })
  expect(found.text).toBe(
    '1 bookmark matches.\n- id: id-2 | Effect docs | https://effect.website/ | collection: reading-list (public) | tags: effect-ui, typescript',
  )

  // Unsorted is private (rule 1).
  expect(await call(handler, 'move_bookmark', { id: 'id-2', collection: null })).toEqual({
    isError: false,
    text: 'Moved to unsorted. It is private now.',
  })
  expect(await publicHome()).not.toContain('effect-ui')

  await call(handler, 'move_bookmark', { id: 'id-2', collection: 'reading-list' })
  await call(handler, 'rename_tag', { from: 'TypeScript', to: 'ts' })
  expect((await call(handler, 'get_bookmark', { url: 'https://effect.website' })).text).toContain(
    'tags: effect-ui, ts',
  )

  // Deleting a collection unsorts its bookmarks (rule 7).
  expect((await call(handler, 'delete_collection', { slug: 'reading-list' })).text).toBe(
    'Deleted collection reading-list. 1 bookmark moved to unsorted.',
  )
  expect((await call(handler, 'get_library')).text).toBe(
    'Collections (0):\nTags (2): effect-ui (1), ts (1)\nUnsorted: 1 bookmark\nTotal: 1 bookmark',
  )

  expect((await call(handler, 'delete_bookmark', { id: 'id-2' })).text).toBe('Deleted.')
})

test('a tool call breaking a rule is an error result with a message for the model', async () => {
  const handler = kura()
  await call(handler, 'save_bookmark', { url: 'https://a.example', title: 'A' })

  const results = await Promise.all([
    call(handler, 'save_bookmark', { url: 'https://b.example', title: ' ' }),
    call(handler, 'save_bookmark', { url: 'ftp://b.example', title: 'B' }),
    call(handler, 'save_bookmark', { url: 'https://b.example', title: 'B', collection: 'nope' }),
    call(handler, 'get_bookmark', { id: 'nope' }),
    call(handler, 'get_bookmark', {}),
    call(handler, 'delete_tag', { name: 'nope' }),
    call(handler, 'preview_url', { url: 'http://127.0.0.1/admin' }),
  ])

  expect(results).toEqual([
    { isError: true, text: 'A bookmark needs a title.' },
    { isError: true, text: 'Only http and https URLs can be saved.' },
    { isError: true, text: 'This collection does not exist.' },
    { isError: true, text: 'This bookmark does not exist.' },
    { isError: true, text: 'Give either id or url, not both.' },
    { isError: true, text: 'This tag does not exist.' },
    { isError: true, text: 'Kura does not read private or internal addresses.' },
  ])
})

test('a Preview is read through the page fetcher and saves nothing', async () => {
  const handler = kura()

  const preview = await call(handler, 'preview_url', { url: 'https://effect.website/docs?ref=x' })

  expect(preview).toEqual({
    isError: false,
    text: [
      'url: https://effect.website/',
      'title: Effect',
      'description: none',
      'suggested tags: typescript, effect-ui',
      'Nothing is saved yet. To save, call save_bookmark with this url and a title.',
    ].join('\n'),
  })
  expect((await call(handler, 'get_library')).text).toContain('Total: 0 bookmarks')
})

test('a client on the 2025 handshake initializes without a session and calls tools', async () => {
  const handler = kura()
  const legacy = (body: object) =>
    handler.handler(
      new Request(URL_MCP, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'cf-access-jwt-assertion': 'mcp-token',
        },
        body: JSON.stringify({ jsonrpc: '2.0', ...body }),
      }),
    )

  const init = await legacy({
    id: 0,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 't', version: '1' },
    },
  })
  const initialized = await legacy({ method: 'notifications/initialized' })
  const list = await legacy({ id: 1, method: 'tools/list', params: {} })
  const called = await legacy({
    id: 2,
    method: 'tools/call',
    params: { name: 'create_collection', arguments: { name: 'Effect' } },
  })

  expect(init.headers.get('mcp-session-id')).toBeNull()
  expect(await init.json()).toMatchObject({
    id: 0,
    result: {
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'Kura' },
      instructions: expect.stringContaining('Call get_library first.'),
    },
  })
  expect(initialized.status).toBe(202)
  expect(((await list.json()) as { result: { tools: Array<unknown> } }).result.tools).toHaveLength(
    13,
  )
  expect(await called.json()).toMatchObject({
    id: 2,
    result: { isError: false, content: [{ text: 'Created collection effect (private).' }] },
  })
})
