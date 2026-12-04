import { Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { GetBookmarks } from '../queries.ts'
import { parseQuery, search } from '../search.ts'
import { styles } from '../styles.ts'
import { BookmarkList, Pending } from '../views.ts'

/**
 * The home page's results for `q`. It mounts on the first search, so a visit
 * that never searches never loads the bookmarks.
 */
export const SearchResultsNoDeps = Html.component({
  name: 'SearchResults',
  props: Schema.Struct({ q: Schema.String }),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
  queries: { bookmarks: { query: GetBookmarks, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    AsyncResult.match(h.queries.bookmarks, {
      onInitial: () => Pending(h),
      onFailure: () => h.p.attr('role', 'alert').class(styles.message).children('Could not load.'),
      onSuccess: ({ value }) => {
        const found = search(value, parseQuery(h.props.q))
        return h.section.attr('aria-labelledby', 'results').children(
          h.div.class(styles.sectionHead).children(
            h.h2.class(styles.heading).attr('id', 'results').children('Results'),
            h.span
              .class(styles.sectionCount)
              .attrs({ role: 'status', 'aria-label': `${found.length} found` })
              .children(String(found.length).padStart(2, '0')),
          ),
          BookmarkList(h, found, 'Nothing matches.'),
        )
      },
    }),
})

export const SearchResults = SearchResultsNoDeps.pipe(Component.provide(GetBookmarks.layer))
