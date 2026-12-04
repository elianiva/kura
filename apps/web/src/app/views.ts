import { css, cx } from '#styled-system/css'
import type { Html } from 'effect/ui/html'
import type { Bookmark } from '@kura/rpc'
import { hostOf } from './admin/library.ts'
import { AppRoute } from './routes.ts'
import { styles } from './styles.ts'

/**
 * A display heading: light lead words, then the last word in expanded black
 * magenta, ended by a stop. A one-word heading is all expanded black ink.
 * The stop and the word's blue second pass are decoration only.
 */
export const Overprint = <M>(h: Html.H<M>, text: string, size: string) => {
  const words = text.replace(/\.$/, '').split(' ')
  const last = words.pop() ?? ''
  const stop = h.span.class(styles.stop).attr('aria-hidden', 'true').children('.')
  return h.h1
    .class(cx(styles.overprint, size))
    .children(
      words.length === 0
        ? h.span.class(styles.solo).children(last, stop)
        : [`${words.join(' ')} `, h.span.class(styles.accent).children(last, stop)],
    )
}

export const TagStamps = <M>(
  h: Html.H<M>,
  tags: ReadonlyArray<Readonly<{ name: string; bookmarkCount?: number }>>,
  extra?: string,
) =>
  h.ul.class(cx(styles.stamps, extra)).children(
    tags.map((tag) =>
      h.li.key(tag.name).children(
        h.a
          .class(styles.stamp)
          .attr('href', AppRoute.Tag.href({ params: { tag: tag.name } }))
          .children(
            tag.name,
            tag.bookmarkCount !== undefined &&
              h.span
                .class(styles.stampCount)
                .attr('aria-hidden', 'true')
                .children(String(tag.bookmarkCount)),
          ),
      ),
    ),
  )

/** A search result also names its collection, as a link. */
type Listed = Bookmark & Readonly<{ collection?: Readonly<{ slug: string; name: string }> }>

export const BookmarkList = <M>(
  h: Html.H<M>,
  bookmarks: ReadonlyArray<Listed>,
  empty = 'No bookmarks yet.',
) =>
  bookmarks.length === 0
    ? h.p.class(styles.message).children(empty)
    : h.ul.class(styles.cards).children(
        bookmarks.map((bookmark) =>
          h.li.key(bookmark.id).children(
            h.article.class(styles.card).children(
              h.div.class(styles.cardTop).children(
                bookmark.collection !== undefined &&
                  h.a
                    .class(styles.cardCollection)
                    .attr(
                      'href',
                      AppRoute.Collection.href({ params: { slug: bookmark.collection.slug } }),
                    )
                    .children(bookmark.collection.name),
                h.span.class(styles.host).children(hostOf(bookmark.url)),
              ),
              h.a
                .class(styles.cardTitle)
                .attrs({ href: bookmark.url, target: '_blank', rel: 'noopener noreferrer' })
                .children(bookmark.title),
              bookmark.description !== null &&
                h.p.class(styles.description).children(bookmark.description),
              bookmark.tags.length > 0 &&
                h.div.class(styles.cardTags).children(
                  TagStamps(
                    h,
                    bookmark.tags.map((name) => ({ name })),
                  ),
                ),
            ),
          ),
        ),
      )

/** Keeps the page's height while its query loads, so nothing jumps when it lands. */
export const Pending = <M>(h: Html.H<M>) =>
  h.div.attr('aria-busy', 'true').class(css({ minH: '60vh' }))
