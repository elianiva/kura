import type { PublicBookmark } from '@kura/rpc'
import { hostOf } from './admin/library.ts'

/**
 * The home page's search, run in the browser over every public bookmark.
 *
 * A query is words and tag filters. `#effect` or `tag:effect` keeps only
 * bookmarks with a tag that starts with `effect`. Every other word must match
 * one field of the bookmark: exactly, as a word's start, inside the text, or
 * with one typo (two in a long word). Matches in the title count most, then
 * tags, the collection, the host, and the description. Equal scores keep the
 * newest first.
 */

export type Query = Readonly<{ words: ReadonlyArray<string>; tags: ReadonlyArray<string> }>

/** Lower case without accents, so `Café` finds `cafe`. */
const fold = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

const wordsOf = (text: string) =>
  fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

const TAG = /^(?:#|tag:)(.*)$/

export const parseQuery = (text: string): Query => {
  const words: Array<string> = []
  const tags: Array<string> = []
  for (const token of text.trim().split(/\s+/)) {
    const tag = TAG.exec(token)
    if (tag) {
      // `#` alone, while it is typed, filters nothing yet.
      const name = fold(tag[1] ?? '')
      if (name !== '') tags.push(name)
    } else words.push(...wordsOf(token))
  }
  return { words, tags }
}

/** Optimal string alignment distance, stopping once it passes `max`. */
const distance = (a: string, b: string, max: number): number => {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let before: Array<number> = []
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let value = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        value = Math.min(value, before[j - 2]! + 1)
      current.push(value)
      best = Math.min(best, value)
    }
    if (best > max) return max + 1
    before = previous
    previous = current
  }
  return previous[b.length]!
}

/** How well one query word matches one field, from 0 (not at all) to 1 (a whole word). */
const wordScore = (word: string, field: Field): number => {
  if (field.words.includes(word)) return 1
  if (field.words.some((w) => w.startsWith(word))) return 0.8
  if (word.length >= 2 && field.text.includes(word)) return 0.55
  // Typos: short words must match as typed, or every query finds everything.
  if (word.length < 5) return 0
  const max = word.length >= 8 ? 2 : 1
  for (const w of field.words) {
    // A word still being typed matches the start of a longer one.
    if (distance(word, w, max) <= max || distance(word, w.slice(0, word.length), max) <= max)
      return 0.4
  }
  return 0
}

type Field = Readonly<{ text: string; words: ReadonlyArray<string>; weight: number }>

const field = (text: string, weight: number): Field => ({
  text: fold(text),
  words: wordsOf(text),
  weight,
})

const fieldsOf = (bookmark: PublicBookmark): ReadonlyArray<Field> => [
  field(bookmark.title, 3),
  field(bookmark.tags.join(' '), 2.5),
  field(bookmark.collection.name, 2),
  field(hostOf(bookmark.url), 1.5),
  field(bookmark.description ?? '', 1),
  field(bookmark.url, 0.5),
]

/** The bookmarks that match, best first. Without words they stay newest first. */
export const search = (
  bookmarks: ReadonlyArray<PublicBookmark>,
  query: Query,
): ReadonlyArray<PublicBookmark> => {
  const ranked: Array<{ bookmark: PublicBookmark; score: number }> = []
  for (const bookmark of bookmarks) {
    if (!query.tags.every((tag) => bookmark.tags.some((t) => fold(t).startsWith(tag)))) continue
    const fields = fieldsOf(bookmark)
    let score = 0
    for (const word of query.words) {
      const best = Math.max(...fields.map((f) => wordScore(word, f) * f.weight))
      if (best === 0) {
        score = -1
        break
      }
      score += best
    }
    if (score >= 0) ranked.push({ bookmark, score })
  }
  // `sort` is stable, so equal scores keep the newest first.
  return ranked.sort((a, b) => b.score - a.score).map((r) => r.bookmark)
}

/**
 * Tags to offer for the word being typed: the last one, when the text does not
 * end in a space. A tag already in the filters is not offered again.
 */
export const suggestTags = (tags: ReadonlyArray<string>, text: string): ReadonlyArray<string> => {
  if (text === '' || /\s$/.test(text)) return []
  const last = text.split(/\s+/).pop() ?? ''
  const typed = fold(TAG.exec(last)?.[1] ?? last)
  if (typed === '') return []
  const taken = parseQuery(text.slice(0, -last.length)).tags
  return tags
    .map((tag) => ({ tag, score: wordScore(typed, field(tag, 1)) }))
    .filter(({ tag, score }) => score > 0 && !taken.includes(fold(tag)))
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(({ tag }) => tag)
}

/** The text with its last word replaced by a filter for `tag`, ready for the next word. */
export const withTag = (text: string, tag: string): string => {
  const kept = /\s$/.test(text) ? text : text.replace(/\S+$/, '')
  return `${kept}#${tag} `
}
