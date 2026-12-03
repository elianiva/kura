/**
 * Reads a Preview from the start of a page's HTML. Meta tags win in this
 * order: `og:*`, then `twitter:*`, then `<title>` and `description`. Suggested
 * tags come from `keywords` and `article:tag`. Nothing here fetches; the
 * fetcher hands over at most the first 512 KB.
 */
import { tagName } from './rules.ts'

export type ParsedPreview = Readonly<{
  title: string | null
  description: string | null
  canonical: string | null
  suggestedTags: ReadonlyArray<string>
}>

const MAX_SUGGESTED = 12

const namedEntities: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  laquo: '«',
  raquo: '»',
  middot: '·',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
}

const decode = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity: string) => {
    if (entity[0] === '#') {
      const code =
        entity[1] === 'x' || entity[1] === 'X'
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole
    }
    return namedEntities[entity.toLowerCase()] ?? whole
  })

const clean = (text: string | undefined): string | null => {
  const value = decode(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  return value === '' ? null : value
}

/** The attributes of one start tag, with lowercased names. */
const attributes = (tag: string): ReadonlyMap<string, string> => {
  const found = new Map<string, string>()
  const pattern = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  // Skip the tag name itself.
  const body = tag.replace(/^<\s*[a-z]+/i, '').replace(/\/?>$/, '')
  for (const match of body.matchAll(pattern)) {
    const name = match[1]!.toLowerCase()
    if (!found.has(name)) found.set(name, match[2] ?? match[3] ?? match[4] ?? '')
  }
  return found
}

/** Comments and scripts can hold text that looks like tags; drop them first. */
const stripNoise = (html: string) =>
  html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(script|style|noscript|template)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, '')

const resolve = (href: string | null, base: URL): string | null => {
  if (href === null) return null
  try {
    const url = new URL(href, base)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

export const parsePreview = (html: string, pageUrl: URL): ParsedPreview => {
  const source = stripNoise(html)
  const meta = new Map<string, string>()
  const keywords: Array<string> = []
  let canonical: string | null = null

  for (const [tag] of source.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(tag)
    const key = (attrs.get('property') ?? attrs.get('name') ?? '').trim().toLowerCase()
    const content = attrs.get('content')
    if (key === '' || content === undefined) continue
    if (key === 'keywords' || key === 'article:tag' || key === 'news_keywords') {
      keywords.push(...decode(content).split(','))
      continue
    }
    // The first declaration of a key wins, as browsers and crawlers read it.
    if (!meta.has(key)) meta.set(key, content)
  }

  for (const [tag] of source.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attributes(tag)
    const rel = (attrs.get('rel') ?? '').toLowerCase().split(/\s+/)
    if (rel.includes('canonical') && canonical === null) {
      canonical = resolve(clean(attrs.get('href')), pageUrl)
    }
  }

  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(source)?.[1]
  const first = (...values: ReadonlyArray<string | null | undefined>) => {
    for (const value of values) {
      const cleaned = clean(value ?? undefined)
      if (cleaned !== null) return cleaned
    }
    return null
  }

  return {
    title: first(meta.get('og:title'), meta.get('twitter:title'), titleTag),
    description: first(
      meta.get('og:description'),
      meta.get('twitter:description'),
      meta.get('description'),
    ),
    canonical: canonical ?? resolve(clean(meta.get('og:url')), pageUrl),
    suggestedTags: [...new Set(keywords.flatMap((k) => tagName(k) ?? []))].slice(0, MAX_SUGGESTED),
  }
}
