import { Schema } from 'effect'
import { Head, Router, UiSchema } from 'effect/ui'
import { Html, HtmlHead } from 'effect/ui/html'
import { AdminPage } from './pages/AdminPage.ts'
import { CollectionPage } from './pages/CollectionPage.ts'
import { HomePage } from './pages/HomePage.ts'
import { NotFoundPage } from './pages/NotFoundPage.ts'
import { TagPage } from './pages/TagPage.ts'
import { AppRoute } from './routes.ts'
import { styles } from './styles.ts'

export const Message = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
})
export type Message = typeof Message.Type

export const Main = Html.component({
  name: 'Main',
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({ route: AppRoute }),
  message: Message,
}).make({
  init: ($) => ({ route: $.props.route }),
  update: {
    ChangedRoute: (_, { route }) => ({ route }),
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => Message.ChangedRoute({ route })),
  ],
  head: () => [
    Head.titleTemplate((title) => (title === 'Kura' ? title : `${title} · Kura`)),
    HtmlHead.lang('en'),
  ],
  view: (h, { route }) =>
    h.div.class(styles.shell).children(
      h.header
        .class(styles.header)
        .children(
          h.a.class(styles.brand).attr('href', AppRoute.Home.href()).children('Kura'),
          h.span.class(styles.ticks).attr('aria-hidden', 'true'),
        ),
      h.main.children(
        AppRoute.match(route, {
          // Keyed by path only: typing in the search patches `q` and keeps the page.
          Home: (route) => HomePage(h, { key: AppRoute.printPath(route), props: { route } }),
          Collection: (route) =>
            CollectionPage(h, {
              key: AppRoute.printPath(route),
              props: { slug: route.params.slug },
            }),
          Tag: (route) =>
            TagPage(h, { key: AppRoute.printPath(route), props: { tag: route.params.tag } }),
          // One key for every admin route: switching tabs keeps the page and its queries.
          Admin: () => AdminPage(h, { key: 'admin', props: { section: 'bookmarks' } }),
          AdminCollections: () => AdminPage(h, { key: 'admin', props: { section: 'collections' } }),
          AdminTags: () => AdminPage(h, { key: 'admin', props: { section: 'tags' } }),
          NotFound: (route) => NotFoundPage(h, { key: AppRoute.printPath(route) }),
        }),
      ),
      h.footer
        .class(styles.footer)
        .children(h.span.class(styles.ticks).attr('aria-hidden', 'true')),
    ),
})
