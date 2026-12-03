import { Schema } from 'effect'
import { Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { AppRoute } from '../routes.ts'
import { styles } from '../styles.ts'
import { Overprint } from '../views.ts'

export const NotFoundPage = Html.component({
  name: 'NotFoundPage',
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  head: () => [Head.title('Page not found')],
  view: (h) =>
    h.div
      .class(styles.lost)
      .children(
        Overprint(h, 'Page not found.', styles.pageTitle),
        h.p.children(
          h.a.class(styles.homeLink).attr('href', AppRoute.Home.href()).children('Home'),
        ),
      ),
})
