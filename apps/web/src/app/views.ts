import type { Html } from 'effect/ui/html'
import type { Bookmark } from '@kura/rpc'
import { AppRoute } from './routes.ts'
import { styles } from './styles.ts'

export const BookmarkList = <M>(h: Html.H<M>, bookmarks: ReadonlyArray<Bookmark>) =>
  h.ul.children(
    bookmarks.map((bookmark) =>
      h.li
        .key(bookmark.id)
        .class(styles.bookmark)
        .children(
          h.a
            .class(styles.bookmarkTitle)
            .attrs({ href: bookmark.url, target: '_blank', rel: 'noopener noreferrer' })
            .children(bookmark.title),
          bookmark.description !== null &&
            h.p.class(styles.description).children(bookmark.description),
          bookmark.tags.length > 0 &&
            h.ul.class(styles.tags).children(
              bookmark.tags.map((tag) =>
                h.li.key(tag).children(
                  h.a
                    .class(styles.tag)
                    .attr('href', AppRoute.Tag.href({ params: { tag } }))
                    .children(tag),
                ),
              ),
            ),
        ),
    ),
  )
