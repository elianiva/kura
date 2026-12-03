import { Option, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Component, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { css, cx } from '#styled-system/css'
import { BookmarksPanel } from '../admin/BookmarksPanel.ts'
import { CollectionsPanel } from '../admin/CollectionsPanel.ts'
import { TagsPanel } from '../admin/TagsPanel.ts'
import { GetLibrary, GetSession } from '../queries.ts'
import { AppRoute } from '../routes.ts'
import { styles } from '../styles.ts'
import { Overprint } from '../views.ts'

export const AdminSection = Schema.Literals(['bookmarks', 'collections', 'tags'])
export type AdminSection = typeof AdminSection.Type

const sections = [
  { section: 'bookmarks', name: 'Bookmarks', href: AppRoute.Admin.href() },
  { section: 'collections', name: 'Collections', href: AppRoute.AdminCollections.href() },
  { section: 'tags', name: 'Tags', href: AppRoute.AdminTags.href() },
] as const

const titles: Record<AdminSection, string> = {
  bookmarks: 'Admin',
  collections: 'Collections · Admin',
  tags: 'Tags · Admin',
}

const adminTitle = css({ fontSize: 'clamp(2.4rem, 7vw, 4.5rem)' })

export const AdminPageNoDeps = Html.component({
  name: 'AdminPage',
  props: Schema.Struct({ section: AdminSection }),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
  queries: {
    session: { query: GetSession, args: () => ({}) },
    // Started with the session, so the tabs' counts and the first panel share one round trip.
    library: { query: GetLibrary, args: () => ({}) },
  },
}).make({
  init: () => ({}),
  update: {},
  head: ({ props }) => [Head.title(titles[props.section])],
  view: (h) => {
    const counts = AsyncResult.isSuccess(h.queries.library)
      ? {
          bookmarks: h.queries.library.value.bookmarks.length,
          collections: h.queries.library.value.collections.length,
          tags: h.queries.library.value.tags.length,
        }
      : undefined
    return h.div.children(
      AsyncResult.match(h.queries.session, {
        onInitial: () => h.div.attr('aria-busy', 'true').class(css({ minH: '60vh' })),
        onFailure: (failure) =>
          Option.exists(AsyncResult.error(failure), (error) => error._tag === 'Unauthorized')
            ? h.div.class(styles.lost).children(Overprint(h, 'Not signed in.', styles.pageTitle))
            : h.p.attr('role', 'alert').class(styles.message).children('Could not load.'),
        onSuccess: ({ value }) =>
          h.div.children(
            h.div
              .class(styles.adminHead)
              .children(
                Overprint(h, 'Admin', adminTitle),
                h.span.class(styles.email).children(value.email),
              ),
            h.nav
              .class(cx(styles.tabs, css({ mb: '8' })))
              .attr('aria-label', 'Admin')
              .children(
                sections.map(({ section, name, href }) =>
                  h.a
                    .key(section)
                    .class(styles.tab)
                    .attrs({
                      href,
                      'aria-current': h.props.section === section ? 'page' : undefined,
                    })
                    .children(
                      name,
                      counts !== undefined &&
                        h.span
                          .class(styles.tabCount)
                          .attr('aria-hidden', 'true')
                          .children(String(counts[section])),
                    ),
                ),
              ),
            h.props.section === 'bookmarks'
              ? BookmarksPanel(h, { key: 'bookmarks' })
              : h.props.section === 'collections'
                ? CollectionsPanel(h, { key: 'collections' })
                : TagsPanel(h, { key: 'tags' }),
          ),
      }),
    )
  },
})

export const AdminPage = AdminPageNoDeps.pipe(
  Component.provide([GetSession.layer, GetLibrary.layer]),
)
