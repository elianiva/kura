import { Schema } from 'effect'
import { Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { styles } from '../styles.ts'

export const NotFoundPage = Html.component({
  name: 'NotFoundPage',
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  head: () => [Head.title('Page not found')],
  view: (h) => h.p.class(styles.message).children('Page not found.'),
})
