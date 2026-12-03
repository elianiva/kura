/**
 * The owner's names and URLs, cleaned the same way on every write. Each
 * function answers the clean value, or a message saying what is wrong.
 */

const MAX_TITLE = 300
const MAX_DESCRIPTION = 2000
const MAX_NAME = 80
const MAX_TAG = 40

/** Trimmed kebab-case: `Effect UI` becomes `effect-ui`. Accents fold to their letters. */
export const kebab = (raw: string): string =>
  raw
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')

/** A tag name, or `undefined` when nothing is left after cleaning. */
export const tagName = (raw: string): string | undefined => {
  const name = kebab(raw).slice(0, MAX_TAG).replace(/-+$/, '')
  return name === '' ? undefined : name
}

/** Clean, drop empties and duplicates, and sort, so a bookmark's tags compare as sets. */
export const tagNames = (raw: ReadonlyArray<string>): ReadonlyArray<string> =>
  [...new Set(raw.flatMap((tag) => tagName(tag) ?? []))].sort()

export type Checked<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly message: string }

const ok = <A>(value: A): Checked<A> => ({ ok: true, value })
const no = (message: string): Checked<never> => ({ ok: false, message })

/** An absolute http or https URL in its serialized form, so equal URLs compare equal. */
export const webUrl = (raw: string): Checked<URL> => {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return no('Enter a full URL, starting with https://.')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return no('Only http and https URLs can be saved.')
  }
  return ok(url)
}

export const title = (raw: string): Checked<string> => {
  const value = raw.trim().replace(/\s+/g, ' ')
  if (value === '') return no('A bookmark needs a title.')
  return ok(value.slice(0, MAX_TITLE))
}

export const description = (raw: string | null): string | null => {
  const value = raw?.trim() ?? ''
  return value === '' ? null : value.slice(0, MAX_DESCRIPTION)
}

export const collectionName = (raw: string): Checked<string> => {
  const value = raw.trim().replace(/\s+/g, ' ')
  if (value === '') return no('A collection needs a name.')
  return ok(value.slice(0, MAX_NAME))
}

/** A slug from what the owner typed, or from the name when the slug is empty. */
export const slug = (raw: string, name: string): Checked<string> => {
  const value = kebab(raw.trim() === '' ? name : raw).slice(0, MAX_NAME)
  if (value === '') return no('A collection needs a slug with a letter or digit.')
  return ok(value)
}
