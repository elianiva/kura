import { Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { GetCollection } from '../queries.ts'
import { styles } from '../styles.ts'
import { BookmarkList, Overprint, Pending } from '../views.ts'

export const CollectionPageNoDeps = Html.component({
  name: 'CollectionPage',
  props: Schema.Struct({ slug: Schema.String }),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
  queries: { collection: { query: GetCollection, args: ({ props }) => ({ slug: props.slug }) } },
}).make({
  init: () => ({}),
  update: {},
  head: ({ props, queries }) => [
    Head.title(
      AsyncResult.isSuccess(queries.collection)
        ? queries.collection.value.name
        : Option.exists(AsyncResult.error(queries.collection), (error) => error._tag === 'NotFound')
          ? 'Not found'
          : props.slug,
    ),
  ],
  view: (h) =>
    AsyncResult.match(h.queries.collection, {
      onInitial: () => Pending(h),
      onFailure: (failure) =>
        Option.exists(AsyncResult.error(failure), (error) => error._tag === 'NotFound')
          ? h.div
              .class(styles.lost)
              .children(Overprint(h, 'Collection not found.', styles.pageTitle))
          : h.p.attr('role', 'alert').class(styles.message).children('Could not load.'),
      onSuccess: ({ value }) =>
        h.div.children(
          Overprint(h, value.name, styles.pageTitle),
          BookmarkList(h, value.bookmarks),
        ),
    }),
})

export const CollectionPage = CollectionPageNoDeps.pipe(Component.provide(GetCollection.layer))
