import { Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, Head, Router, UiSchema } from 'effect/ui'
import { Html, HtmlCommand, HtmlHead, HtmlKeyboard, HtmlSubscription } from 'effect/ui/html'
import { HOME_MARKDOWN_PATH } from '@kura/rpc'
import { cx } from '#styled-system/css'
import { GetHome } from '../queries.ts'
import { AppRoute, HomeRoute } from '../routes.ts'
import { suggestTags, withTag } from '../search.ts'
import { styles } from '../styles.ts'
import { Overprint, Pending, TagStamps } from '../views.ts'
import { SearchResults } from './SearchResults.ts'

const Message = UiSchema.TaggedEnum({
  ChangedSearch: { text: Schema.String },
  PickedTag: { tag: Schema.String },
  PressedSlash: {},
  SubmittedSearch: {},
})

const SearchInput = Html.ref('SearchInput', 'input')

type Draft = Readonly<{ draft: string | null }>

const shown = (model: Draft, route: typeof HomeRoute.Type) => model.draft ?? route.search.q ?? ''

/**
 * Each search is a history entry, so back and forward move between searches
 * and a search is a link. An empty search goes back to the plain home page.
 */
const submit = (route: typeof HomeRoute.Type, text: string) =>
  Router.patchSearch(
    AppRoute,
    route,
    { q: text.trim() === '' ? undefined : text },
    { history: 'push' },
  ).pipe(Command.asNoop)

export const HomePageNoDeps = Html.component({
  name: 'HomePage',
  props: Schema.Struct({ route: HomeRoute }),
  // The text being typed. `null` shows the URL's `q`, which only Enter or a tag
  // pick changes: typing alone sends nothing and moves no results.
  model: Schema.Struct({ draft: Schema.NullOr(Schema.String) }),
  message: Message,
  queries: { home: { query: GetHome, args: () => ({}) } },
}).make({
  init: () => ({ draft: null }),
  update: {
    ChangedSearch: ($, { text }) => $.evolve({ draft: text }),
    // A tag pick searches at once, as a press of Enter would.
    PickedTag: ($, { tag }) =>
      $.evolve({ draft: null })
        .run(submit($.props.route, withTag(shown($.model, $.props.route), tag)))
        .run(HtmlCommand.Focus.make({ ref: SearchInput }).pipe(Command.asNoop)),
    PressedSlash: ($) => $.run(HtmlCommand.Focus.make({ ref: SearchInput }).pipe(Command.asNoop)),
    // Closes the phone's keyboard too.
    SubmittedSearch: ($) =>
      $.evolve({ draft: null })
        .run(submit($.props.route, shown($.model, $.props.route)))
        .run(HtmlCommand.Blur.make({ ref: SearchInput }).pipe(Command.asNoop)),
  },
  subscriptions: () => [
    HtmlSubscription.onDocument(
      'keydown',
      HtmlKeyboard.shortcuts([{ key: '/', message: Message.PressedSlash() }]),
      { preventDefault: true },
    ),
  ],
  head: () => [
    Head.title('Kura'),
    HtmlHead.link({ rel: 'alternate', type: 'text/markdown', href: HOME_MARKDOWN_PATH }),
  ],
  view: (h, model) => {
    const home = h.queries.home
    const text = shown(model, h.props.route)
    const q = h.props.route.search.q ?? ''
    const searching = q.trim() !== ''
    const suggested = AsyncResult.isSuccess(home)
      ? suggestTags(
          home.value.tags.map((tag) => tag.name),
          text,
        )
      : []
    const total = AsyncResult.isSuccess(home)
      ? home.value.collections.reduce((sum, collection) => sum + collection.bookmarkCount, 0)
      : undefined
    const section = (id: string, name: string, count: number) =>
      h.div
        .class(styles.sectionHead)
        .children(
          h.h2.class(styles.heading).attr('id', id).children(name),
          h.span.class(styles.sectionCount).attr('aria-hidden', 'true').children(pad(count)),
        )
    return h.div.children(
      // The print keeps its size while the counts load, so nothing moves.
      h.div
        .class(styles.hero)
        .attr('aria-hidden', 'true')
        .children(
          h.span.class(styles.heroBlock),
          h.span.class(styles.heroSide),
          h.span.class(styles.heroLow),
          h.span.class(styles.heroCircle),
          h.span.class(styles.heroDots),
          total !== undefined && h.span.class(styles.heroGhost).children(`${pad(total)}/`),
        ),
      Overprint(h, 'Kura', cx(styles.pageTitle, styles.heroTitle)),
      h.form
        .class(styles.search)
        .attr('role', 'search')
        .on('submit', Message.SubmittedSearch())
        .children(
          h.input
            .ref(SearchInput)
            .class(styles.searchInput)
            .attrs({
              type: 'search',
              autocomplete: 'off',
              enterkeyhint: 'search',
              'aria-label': 'Search bookmarks',
              placeholder: 'Search',
              'aria-keyshortcuts': '/',
            })
            .value(text)
            .on('input', ({ value }) => Message.ChangedSearch({ text: value })),
          suggested.length > 0 &&
            h.div
              .class(styles.suggestions)
              .attr('aria-label', 'Tags')
              .children(
                suggested.map((tag) =>
                  h.button
                    .key(tag)
                    .class(styles.suggestion)
                    .attr('type', 'button')
                    .on('click', Message.PickedTag({ tag }))
                    .children(`#${tag}`),
                ),
              ),
        ),
      searching
        ? SearchResults(h, { key: 'search', props: { q } })
        : AsyncResult.match(home, {
            onInitial: () => Pending(h),
            onFailure: () =>
              h.p.attr('role', 'alert').class(styles.message).children('Could not load.'),
            onSuccess: ({ value }) =>
              value.collections.length === 0 && value.tags.length === 0
                ? h.p.class(styles.message).children('Nothing public yet.')
                : h.div.children(
                    value.collections.length > 0 &&
                      h.section.attr('aria-labelledby', 'collections').children(
                        section('collections', 'Collections', value.collections.length),
                        h.ul.class(styles.posters).children(
                          value.collections.map((collection) =>
                            h.li.key(collection.slug).children(
                              h.a
                                .class(styles.poster)
                                .attr(
                                  'href',
                                  AppRoute.Collection.href({ params: { slug: collection.slug } }),
                                )
                                .children(
                                  h.span
                                    .class(styles.posterArt)
                                    .attrs({ 'data-art': '', 'aria-hidden': 'true' })
                                    .children(h.span.class(styles.posterDots)),
                                  h.span
                                    .class(styles.posterFoot)
                                    .children(
                                      h.span
                                        .class(styles.posterName)
                                        .attr('data-name', '')
                                        .children(collection.name),
                                      h.span
                                        .class(styles.posterCount)
                                        .attr('aria-hidden', 'true')
                                        .children(pad(collection.bookmarkCount)),
                                    ),
                                ),
                            ),
                          ),
                        ),
                      ),
                    value.tags.length > 0 &&
                      h.section
                        .attr('aria-labelledby', 'tags')
                        .children(
                          section('tags', 'Tags', value.tags.length),
                          TagStamps(h, value.tags, styles.bigStamps),
                        ),
                  ),
          }),
    )
  },
})

/** Counts print as two digits, as on a poster's index. */
const pad = (count: number) => String(count).padStart(2, '0')

export const HomePage = HomePageNoDeps.pipe(
  Component.provide([GetHome.layer, Router.PatchSearch.layer]),
)
