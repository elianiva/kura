import { Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { GetHome } from '../queries.ts'
import { AppRoute } from '../routes.ts'
import { styles } from '../styles.ts'

export const HomePageNoDeps = Html.component({
  name: 'HomePage',
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
  queries: { home: { query: GetHome, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: {},
  head: () => [Head.title('Kura')],
  view: (h) =>
    AsyncResult.match(h.queries.home, {
      onInitial: () => h.div,
      onFailure: () => h.p.attr('role', 'alert').class(styles.message).children('Could not load.'),
      onSuccess: ({ value }) =>
        h.div.children(
          value.collections.length > 0 && [
            h.h2.class(styles.heading).children('Collections'),
            h.ul.class(styles.list).children(
              value.collections.map((collection) =>
                h.li.key(collection.slug).children(
                  h.a
                    .class(styles.link)
                    .attr('href', AppRoute.Collection.href({ params: { slug: collection.slug } }))
                    .children(collection.name),
                ),
              ),
            ),
          ],
          value.tags.length > 0 && [
            h.h2.class(styles.heading).children('Tags'),
            h.ul.class(styles.tags).children(
              value.tags.map((tag) =>
                h.li.key(tag.name).children(
                  h.a
                    .class(styles.link)
                    .attr('href', AppRoute.Tag.href({ params: { tag: tag.name } }))
                    .children(tag.name),
                ),
              ),
            ),
          ],
        ),
    }),
})

export const HomePage = HomePageNoDeps.pipe(Component.provide(GetHome.layer))
