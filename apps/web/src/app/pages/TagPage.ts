import { Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema } from 'effect/ui'
import { Html, HtmlHead } from 'effect/ui/html'
import { MARKDOWN_SUFFIX } from '@kura/rpc'
import { GetTag } from '../queries.ts'
import { AppRoute } from '../routes.ts'
import { styles } from '../styles.ts'
import { BookmarkList, Overprint, Pending } from '../views.ts'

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
    // Only a tag with a public bookmark has a Markdown version.
    ...(AsyncResult.isSuccess(queries.tag)
      ? [
          HtmlHead.link({
            rel: 'alternate',
            type: 'text/markdown',
            href: `${AppRoute.Tag.href({ params: { tag: props.tag } })}${MARKDOWN_SUFFIX}`,
          }),
        ]
      : []),
  ],
  view: (h) =>
    AsyncResult.match(h.queries.tag, {
      onInitial: () => Pending(h),
      onFailure: (failure) =>
        Option.exists(AsyncResult.error(failure), (error) => error._tag === 'NotFound')
          ? h.div.class(styles.lost).children(Overprint(h, 'Tag not found.', styles.pageTitle))
          : h.p.attr('role', 'alert').class(styles.message).children('Could not load.'),
      onSuccess: ({ value }) =>
        h.div.children(
          Overprint(h, `#${value.name}`, styles.pageTitle),
          BookmarkList(h, value.bookmarks),
        ),
    }),
})

export const TagPage = TagPageNoDeps.pipe(Component.provide(GetTag.layer))
