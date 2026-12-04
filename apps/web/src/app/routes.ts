import { Schema } from 'effect'
import { Route } from 'effect/ui'
import { ADMIN_PAGE_PREFIX } from '@kura/rpc'

export const AppRoute = Route.union({
  // `q` is the search box's text, so a search is a link anyone can share.
  Home: Route.make('/', { search: { q: Schema.optional(Schema.String) } }),
  Collection: Route.make('/c/:slug', { params: { slug: Schema.String } }),
  Tag: Route.make('/t/:tag', { params: { tag: Schema.String } }),
  Admin: Route.make(ADMIN_PAGE_PREFIX),
  AdminCollections: Route.make(`${ADMIN_PAGE_PREFIX}/collections`),
  AdminTags: Route.make(`${ADMIN_PAGE_PREFIX}/tags`),
  NotFound: Route.make('/*'),
})

export const HomeRoute = AppRoute.subset(['Home'])
