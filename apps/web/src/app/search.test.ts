import { expect, test } from 'vitest'
import type { PublicBookmark } from '@kura/rpc'
import { parseQuery, search, suggestTags, withTag } from './search.ts'

const bookmark = (
  id: string,
  title: string,
  options: Partial<Omit<PublicBookmark, 'id' | 'title'>> = {},
): PublicBookmark => ({
  id,
  title,
  url: `https://${id}.example/`,
  description: null,
  tags: [],
  collection: { slug: 'misc', name: 'Misc' },
  ...options,
})

// Newest first, as the API sends them.
const library = [
  bookmark('notes', 'Weekly notes', { description: 'Mentions Effect once' }),
  bookmark('effect', 'Effect', { tags: ['typescript', 'effect'] }),
  bookmark('effect-ui', 'Effect UI guide', {
    tags: ['effect-ui', 'web'],
    collection: { slug: 'fw', name: 'Frameworks' },
  }),
  bookmark('rust', 'The Rust book', { tags: ['rust'] }),
  bookmark('cafe', 'Café culture', { url: 'https://www.cafe.example/menu' }),
]

const ids = (text: string) => search(library, parseQuery(text)).map((b) => b.id)

test('a title match ranks above a newer bookmark that only mentions the word', () => {
  expect(ids('effect')).toEqual(['effect', 'effect-ui', 'notes'])
})

test('every word must match some field', () => {
  expect(ids('effect guide')).toEqual(['effect-ui'])
  expect(ids('effect rust')).toEqual([])
})

test('a typo in a longer word still matches; a short word must match as typed', () => {
  expect(ids('efect')).toEqual(['effect', 'effect-ui', 'notes'])
  expect(ids('framewrks')).toEqual(['effect-ui'])
  expect(ids('rist')).toEqual([])
})

test('a word being typed matches the start of a word, and accents do not matter', () => {
  expect(ids('fram')).toEqual(['effect-ui'])
  expect(ids('cafe')).toEqual(['cafe'])
  expect(ids('CAFÉ')).toEqual(['cafe'])
})

test('tag filters keep only bookmarks with a tag that starts with them', () => {
  expect(ids('#effect')).toEqual(['effect', 'effect-ui'])
  expect(ids('tag:effect-')).toEqual(['effect-ui'])
  expect(ids('#web guide')).toEqual(['effect-ui'])
  expect(ids('#rust effect')).toEqual([])
  // A bare `#` while it is typed filters nothing.
  expect(ids('rust #')).toEqual(['rust'])
})

test('tag suggestions follow the last word and skip tags already filtered', () => {
  const tags = ['effect', 'effect-ui', 'rust', 'typescript', 'web']
  expect(suggestTags(tags, '#eff')).toEqual(['effect', 'effect-ui'])
  expect(suggestTags(tags, 'guide typ')).toEqual(['typescript'])
  expect(suggestTags(tags, '#effect #eff')).toEqual(['effect-ui'])
  expect(suggestTags(tags, 'rust ')).toEqual([])
})

test('picking a tag replaces the word being typed', () => {
  expect(withTag('guide #eff', 'effect-ui')).toBe('guide #effect-ui ')
  expect(withTag('guide ', 'web')).toBe('guide #web ')
})
