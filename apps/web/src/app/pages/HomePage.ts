import { Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema } from 'effect/ui'
import { Html, HtmlHead } from 'effect/ui/html'
import { HOME_MARKDOWN_PATH } from '@kura/rpc'
import { cx } from '#styled-system/css'
import { GetHome } from '../queries.ts'
import { AppRoute } from '../routes.ts'
import { styles } from '../styles.ts'
import { Overprint, Pending, TagStamps } from '../views.ts'

export const HomePageNoDeps = Html.component({
  name: 'HomePage',
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
  queries: { home: { query: GetHome, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: {},
  head: () => [
    Head.title('Kura'),
    HtmlHead.link({ rel: 'alternate', type: 'text/markdown', href: HOME_MARKDOWN_PATH }),
  ],
  view: (h) => {
    const home = h.queries.home
    const total = AsyncResult.isSuccess(home)
      ? home.value.collections.reduce((sum, collection) => sum + collection.bookmarkCount, 0)
      : undefined
    const section = (id: string, name: string, count: number) =>
      h.div
        .class(styles.sectionHead)
        .children(
          h.h2.class(styles.heading).attr('id', id).children(name),
          h.span.class(styles.sectionCount).attr('aria-hidden', 'true').children(pad(count)),
        )
    return h.div.children(
      // The print keeps its size while the counts load, so nothing moves.
      h.div
        .class(styles.hero)
        .attr('aria-hidden', 'true')
        .children(
          h.span.class(styles.heroBlock),
          h.span.class(styles.heroSide),
          h.span.class(styles.heroLow),
          h.span.class(styles.heroCircle),
          h.span.class(styles.heroDots),
          total !== undefined && h.span.class(styles.heroGhost).children(`${pad(total)}/`),
        ),
      Overprint(h, 'Kura', cx(styles.pageTitle, styles.heroTitle)),
      AsyncResult.match(home, {
        onInitial: () => Pending(h),
        onFailure: () =>
          h.p.attr('role', 'alert').class(styles.message).children('Could not load.'),
        onSuccess: ({ value }) =>
          value.collections.length === 0 && value.tags.length === 0
            ? h.p.class(styles.message).children('Nothing public yet.')
            : h.div.children(
                value.collections.length > 0 &&
                  h.section.attr('aria-labelledby', 'collections').children(
                    section('collections', 'Collections', value.collections.length),
                    h.ul.class(styles.posters).children(
                      value.collections.map((collection) =>
                        h.li.key(collection.slug).children(
                          h.a
                            .class(styles.poster)
                            .attr(
                              'href',
                              AppRoute.Collection.href({ params: { slug: collection.slug } }),
                            )
                            .children(
                              h.span
                                .class(styles.posterArt)
                                .attrs({ 'data-art': '', 'aria-hidden': 'true' })
                                .children(h.span.class(styles.posterDots)),
                              h.span
                                .class(styles.posterFoot)
                                .children(
                                  h.span
                                    .class(styles.posterName)
                                    .attr('data-name', '')
                                    .children(collection.name),
                                  h.span
                                    .class(styles.posterCount)
                                    .attr('aria-hidden', 'true')
                                    .children(pad(collection.bookmarkCount)),
                                ),
                            ),
                        ),
                      ),
                    ),
                  ),
                value.tags.length > 0 &&
                  h.section
                    .attr('aria-labelledby', 'tags')
                    .children(
                      section('tags', 'Tags', value.tags.length),
                      TagStamps(h, value.tags, styles.bigStamps),
                    ),
              ),
      }),
    )
  },
})

/** Counts print as two digits, as on a poster's index. */
const pad = (count: number) => String(count).padStart(2, '0')

export const HomePage = HomePageNoDeps.pipe(Component.provide(GetHome.layer))
