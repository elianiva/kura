import { HOME_MARKDOWN_PATH, MARKDOWN_SUFFIX, MCP_PATH } from '@kura/rpc'
import type { Bookmark, Collection, Home, Tag } from './store.ts'

/**
 * Text views of the public pages, for readers that do not run JavaScript.
 * Each takes only what `PublishingStore` returns, so it cannot show a private
 * collection or an unsorted bookmark. `origin` is the site's origin, such as
 * `https://kura.elianiva.com`.
 */

/** Link text and titles must not open or close a Markdown link. */
const inline = (text: string) => text.replace(/[\\[\]*_`<>]/g, (c) => `\\${c}`).replace(/\s+/g, ' ')

const link = (text: string, url: string) => `[${inline(text)}](<${url}>)`

const collectionPath = (slug: string) => `/c/${encodeURIComponent(slug)}`
const tagPath = (name: string) => `/t/${encodeURIComponent(name)}`

const count = (n: number) => (n === 1 ? '1 bookmark' : `${n} bookmarks`)

const bookmarkLines = (bookmarks: ReadonlyArray<Bookmark>, origin: string) =>
  bookmarks.length === 0
    ? ['No bookmarks yet.']
    : bookmarks.flatMap((b) => {
        const tags = b.tags.map((t) => link(`#${t}`, `${origin}${tagPath(t)}${MARKDOWN_SUFFIX}`))
        return [
          `- ${link(b.title, b.url)}`,
          ...(b.description === null ? [] : [`  ${inline(b.description)}`]),
          ...(tags.length === 0 ? [] : [`  Tags: ${tags.join(' ')}`]),
        ]
      })

const page = (lines: ReadonlyArray<string>) => `${lines.join('\n')}\n`

export const homeMarkdown = (home: Home, origin: string): string =>
  page([
    '# Kura',
    '',
    'Public bookmarks, grouped into collections and tags.',
    '',
    '## Collections',
    '',
    ...(home.collections.length === 0
      ? ['No public collections yet.']
      : home.collections.map(
          (c) =>
            `- ${link(c.name, `${origin}${collectionPath(c.slug)}${MARKDOWN_SUFFIX}`)}: ${count(c.bookmarkCount)}`,
        )),
    '',
    '## Tags',
    '',
    ...(home.tags.length === 0
      ? ['No public tags yet.']
      : home.tags.map(
          (t) =>
            `- ${link(t.name, `${origin}${tagPath(t.name)}${MARKDOWN_SUFFIX}`)}: ${count(t.bookmarkCount)}`,
        )),
  ])

export const collectionMarkdown = (collection: Collection, origin: string): string =>
  page([
    `# ${inline(collection.name)}`,
    '',
    `A public collection on ${link('Kura', `${origin}${HOME_MARKDOWN_PATH}`)}. Web page: <${origin}${collectionPath(collection.slug)}>`,
    '',
    ...bookmarkLines(collection.bookmarks, origin),
  ])

export const tagMarkdown = (tag: Tag, origin: string): string =>
  page([
    `# #${inline(tag.name)}`,
    '',
    `Public bookmarks tagged ${inline(tag.name)} on ${link('Kura', `${origin}${HOME_MARKDOWN_PATH}`)}. Web page: <${origin}${tagPath(tag.name)}>`,
    '',
    ...bookmarkLines(tag.bookmarks, origin),
  ])

/** The llms.txt file (https://llmstxt.org): what Kura is and where its text lives. */
export const llmsText = (home: Home, origin: string): string =>
  page([
    '# Kura',
    '',
    '> A public bookmark manager for one owner. Visitors read the public collections and tags. Everything else is private.',
    '',
    `Every public page has a Markdown version at its path plus \`${MARKDOWN_SUFFIX}\`. The home page's is \`${HOME_MARKDOWN_PATH}\`. Unsorted bookmarks and private collections are never published.`,
    '',
    '## Pages',
    '',
    `- ${link('Home', `${origin}${HOME_MARKDOWN_PATH}`)}: every public collection and tag`,
    ...home.collections.map(
      (c) =>
        `- ${link(c.name, `${origin}${collectionPath(c.slug)}${MARKDOWN_SUFFIX}`)}: collection, ${count(c.bookmarkCount)}`,
    ),
    '',
    '## MCP',
    '',
    `- ${link('MCP server', `${origin}${MCP_PATH}`)}: Streamable HTTP. Manages the whole library, so only the owner can sign in, through OAuth.`,
    '',
    '## Optional',
    '',
    `- ${link('Sitemap', `${origin}/sitemap.xml`)}`,
  ])

const xml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] ?? c,
  )

export const sitemap = (home: Home, origin: string): string => {
  const paths = [
    '/',
    ...home.collections.map((c) => collectionPath(c.slug)),
    ...home.tags.map((t) => tagPath(t.name)),
  ]
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...paths.map((path) => `  <url><loc>${xml(`${origin}${path}`)}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n')
}

export const robots = (origin: string): string =>
  page([
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /api/',
    `Disallow: ${MCP_PATH}`,
    '',
    `Sitemap: ${origin}/sitemap.xml`,
  ])
