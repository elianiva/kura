import { expect, test } from 'vitest'
import { addressRefusal } from './address.ts'
import { parsePreview } from './preview.ts'
import { tagNames } from './rules.ts'

const page = new URL('https://blog.example/posts/1')

test('og wins over twitter, and twitter over the title and description tags', () => {
  const all = parsePreview(
    `<head>
      <title>Title tag</title>
      <meta name="description" content="Plain description">
      <meta name="twitter:title" content="Twitter title">
      <meta name="twitter:description" content="Twitter description">
      <meta content="OG &amp; title" property="og:title">
      <meta property="og:description" content="">
    </head>`,
    page,
  )
  const noOg = parsePreview(
    `<title>Title tag</title><meta name="twitter:title" content="Twitter title">
     <meta name="description" content="Plain description">`,
    page,
  )

  expect(all.title).toBe('OG & title')
  // An empty og:description falls through to the next source.
  expect(all.description).toBe('Twitter description')
  expect(noOg.title).toBe('Twitter title')
  expect(noOg.description).toBe('Plain description')
})

test('suggested tags come from keywords and article:tag, cleaned, deduplicated, in page order', () => {
  const preview = parsePreview(
    `<meta name="keywords" content="Effect UI, TypeScript,  , effect-ui">
     <meta property="article:tag" content="Cloudflare Workers">`,
    page,
  )

  expect(preview.suggestedTags).toEqual(['effect-ui', 'typescript', 'cloudflare-workers'])
})

test('the canonical link resolves against the page, and og:url is the fallback', () => {
  expect(parsePreview(`<link rel="canonical" href="/posts/one">`, page).canonical).toBe(
    'https://blog.example/posts/one',
  )
  expect(
    parsePreview(`<meta property="og:url" content="https://blog.example/og">`, page).canonical,
  ).toBe('https://blog.example/og')
  expect(
    parsePreview(`<link rel="canonical" href="javascript:alert(1)">`, page).canonical,
  ).toBeNull()
})

test('tags inside scripts and comments are ignored, and a page without meta tags is empty', () => {
  const preview = parsePreview(
    `<script>document.write('<meta property="og:title" content="Fake">')</script>
     <!-- <title>Hidden</title> -->
     <title>
       Real &#8212; title &#x1F600;
     </title>`,
    page,
  )

  expect(preview.title).toBe('Real — title 😀')
  expect(parsePreview('<p>hello</p>', page)).toEqual({
    title: null,
    description: null,
    canonical: null,
    suggestedTags: [],
  })
})

test('tag names are trimmed kebab-case', () => {
  expect(tagNames(['  Effect UI ', 'Ünïcode Tag', 'C++', '---', 'a_b.c'])).toEqual([
    'a-b-c',
    'c',
    'effect-ui',
    'unicode-tag',
  ])
})

test.each([
  'http://localhost:8787/',
  'http://app.localhost/',
  'http://intranet/',
  'http://printer.local/',
  'http://metadata.google.internal/',
  'http://127.0.0.1/',
  'http://2130706433/', // 127.0.0.1 as one number
  'http://0x7f.1/', // 127.0.0.1 in hex
  'http://10.1.2.3/',
  'http://172.16.0.1/',
  'http://172.31.255.255/',
  'http://192.168.1.1/',
  'http://169.254.169.254/latest/meta-data',
  'http://100.64.0.1/',
  'http://0.0.0.0/',
  'http://[::1]/',
  'http://[::ffff:127.0.0.1]/',
  'http://[fd00::1]/',
  'http://[fe80::1]/',
  'http://[2002:7f00:1::]/', // 6to4 around 127.0.0.1
  'file:///etc/passwd',
])('refuses %s', (url) => {
  expect(addressRefusal(new URL(url))).toBeDefined()
})

test.each([
  'https://example.com/',
  'http://172.32.0.1/', // just past 172.16.0.0/12
  'http://11.0.0.1/',
  'http://[2606:4700::1111]/',
  'https://localhost.example.com/',
])('allows %s', (url) => {
  expect(addressRefusal(new URL(url))).toBeUndefined()
})
