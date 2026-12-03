import { Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { GetTag } from '../queries.ts'
import { styles } from '../styles.ts'
import { BookmarkList } from '../views.ts'

export const TagPageNoDeps = Html.component({
  name: 'TagPage',
  props: Schema.Struct({ tag: Schema.String }),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
  queries: { tag: { query: GetTag, args: ({ props }) => ({ tag: props.tag }) } },
}).make({
  init: () => ({}),
  update: {},
  head: ({ props, queries }) => [
    Head.title(
      Option.exists(AsyncResult.error(queries.tag), (error) => error._tag === 'NotFound')
        ? 'Not found'
        : props.tag,
    ),
  ],
  view: (h) =>
    AsyncResult.match(h.queries.tag, {
      onInitial: () => h.div,
      onFailure: (failure) =>
        Option.exists(AsyncResult.error(failure), (error) => error._tag === 'NotFound')
          ? h.p.class(styles.message).children('Tag not found.')
          : h.p.attr('role', 'alert').class(styles.message).children('Could not load.'),
      onSuccess: ({ value }) =>
        h.div.children(
          h.h1.class(styles.title).children(value.name),
          BookmarkList(h, value.bookmarks),
        ),
    }),
})

export const TagPage = TagPageNoDeps.pipe(Component.provide(GetTag.layer))
