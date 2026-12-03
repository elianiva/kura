import { Schema } from 'effect'
import { Route } from 'effect/ui'
import { ADMIN_PAGE_PREFIX } from '@kura/rpc'

export const AppRoute = Route.union({
  Home: Route.make('/'),
  Collection: Route.make('/c/:slug', { params: { slug: Schema.String } }),
  Tag: Route.make('/t/:tag', { params: { tag: Schema.String } }),
  Admin: Route.make(ADMIN_PAGE_PREFIX),
  AdminCollections: Route.make(`${ADMIN_PAGE_PREFIX}/collections`),
  AdminTags: Route.make(`${ADMIN_PAGE_PREFIX}/tags`),
  NotFound: Route.make('/*'),
})
