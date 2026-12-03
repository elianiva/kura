import { Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { GetSession } from '../queries.ts'
import { styles } from '../styles.ts'

export const AdminPageNoDeps = Html.component({
  name: 'AdminPage',
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
  queries: { session: { query: GetSession, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: {},
  head: () => [Head.title('Admin')],
  view: (h) =>
    h.div.children(
      h.h1.class(styles.title).children('Admin'),
      AsyncResult.match(h.queries.session, {
        onInitial: () => null,
        onFailure: (failure) =>
          Option.exists(AsyncResult.error(failure), (error) => error._tag === 'Unauthorized')
            ? h.p.class(styles.message).children('Not signed in.')
            : h.p.attr('role', 'alert').class(styles.message).children('Could not load.'),
        onSuccess: ({ value }) => h.p.children(value.email),
      }),
    ),
})

export const AdminPage = AdminPageNoDeps.pipe(Component.provide(GetSession.layer))
