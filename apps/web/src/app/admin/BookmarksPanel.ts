import { Effect, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { cx } from '#styled-system/css'
import { BookmarkInput, type AdminBookmark, type Library } from '@kura/rpc'
import { AdminRpc } from '../../platform/rpc.ts'
import { GetLibrary, LibraryTag, PublicPagesTag } from '../queries.ts'
import { styles } from '../styles.ts'
import { BookmarkEditor } from './BookmarkEditor.ts'
import {
  Draft,
  draftOf,
  emptyDraft,
  failureMessage,
  hostOf,
  inputOf,
  withMovedBookmark,
  withoutBookmark,
  withSavedBookmark,
} from './library.ts'

const Editing = Schema.Struct({
  draft: Draft,
  read: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
})

export const BookmarksPanelMessage = UiSchema.TaggedEnum({
  ChangedQuickUrl: { value: Schema.String },
  PastedQuickUrl: { text: Schema.String },
  SubmittedQuickAdd: {},
  ClickedFilter: { filter: Schema.String },
  ClickedEdit: { id: Schema.String },
  SubmittedEditor: { draft: Draft },
  CancelledEditor: {},
  ChangedCollection: { id: Schema.String, collectionId: Schema.String },
  ClickedDelete: { id: Schema.String },
  ConfirmedDelete: { id: Schema.String },
  ClickedKeep: {},
  SucceededWrite: {},
  FailedSave: { draft: Draft, message: Schema.String },
  FailedWrite: { message: Schema.String },
  DismissedAlert: {},
})
const Message = BookmarksPanelMessage

/** Every write shows at once in the library and refetches it and the public pages after. */
const invalidates = () => [LibraryTag, PublicPagesTag]

export class SaveBookmark extends Command.Service<SaveBookmark>()('kura/admin/SaveBookmark', {
  args: { input: BookmarkInput, draft: Draft },
  success: BookmarksPanelMessage,
  invalidates,
  optimistic: ({ input }) => [GetLibrary.patch({}, (library) => withSavedBookmark(library, input))],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* AdminRpc
      return ({ input, draft }) =>
        rpc.adminBookmarkSave(input).pipe(
          Effect.match({
            onSuccess: () => Message.SucceededWrite(),
            onFailure: (error) => Message.FailedSave({ draft, message: failureMessage(error) }),
          }),
        )
    }),
  )
}

export class MoveBookmark extends Command.Service<MoveBookmark>()('kura/admin/MoveBookmark', {
  args: { id: Schema.String, collectionId: Schema.NullOr(Schema.String) },
  success: BookmarksPanelMessage,
  // Moves of one bookmark run in order, so the last choice wins.
  mode: 'queue',
  group: ['id'],
  invalidates,
  optimistic: ({ id, collectionId }) => [
    GetLibrary.patch({}, (library) => withMovedBookmark(library, id, collectionId)),
  ],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* AdminRpc
      return (args) =>
        rpc.adminBookmarkMove(args).pipe(
          Effect.match({
            onSuccess: () => Message.SucceededWrite(),
            onFailure: (error) => Message.FailedWrite({ message: failureMessage(error) }),
          }),
        )
    }),
  )
}

export class DeleteBookmark extends Command.Service<DeleteBookmark>()('kura/admin/DeleteBookmark', {
  args: { id: Schema.String },
  success: BookmarksPanelMessage,
  invalidates,
  optimistic: ({ id }) => [GetLibrary.patch({}, (library) => withoutBookmark(library, id))],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* AdminRpc
      return (args) =>
        rpc.adminBookmarkDelete(args).pipe(
          Effect.match({
            onSuccess: () => Message.SucceededWrite(),
            onFailure: (error) => Message.FailedWrite({ message: failureMessage(error) }),
          }),
        )
    }),
  )
}

const ALL = 'all'
const UNSORTED = 'unsorted'

const looksLikeUrl = (text: string) => /^https?:\/\/\S+$/i.test(text.trim())

const isPending = (bookmark: AdminBookmark) => bookmark.id.startsWith('pending:')

export const BookmarksPanelNoDeps = Html.component({
  name: 'BookmarksPanel',
  model: Schema.Struct({
    quickUrl: Schema.String,
    filter: Schema.String,
    editing: Schema.NullOr(Editing),
    /** Part of the editor's key: every open starts a fresh form. */
    opened: Schema.Number,
    confirming: Schema.NullOr(Schema.String),
    alert: Schema.NullOr(Schema.String),
  }),
  message: BookmarksPanelMessage,
  queries: { library: { query: GetLibrary, args: () => ({}) } },
}).make({
  init: () => ({
    quickUrl: '',
    filter: ALL,
    editing: null,
    opened: 0,
    confirming: null,
    alert: null,
  }),
  update: {
    ChangedQuickUrl: ($, { value }) => $.evolve({ quickUrl: value }),
    // Pasting a whole URL into the empty bar opens the form and reads the page at once.
    PastedQuickUrl: ($, { text }) =>
      $.model.quickUrl.trim() === '' && looksLikeUrl(text)
        ? $.evolve({
            quickUrl: '',
            editing: { draft: emptyDraft(text.trim()), read: true, error: null },
            opened: (n) => n + 1,
          })
        : $.model,
    SubmittedQuickAdd: ($) =>
      $.evolve({
        quickUrl: '',
        editing: {
          draft: emptyDraft($.model.quickUrl.trim()),
          read: $.model.quickUrl.trim() !== '',
          error: null,
        },
        opened: (n) => n + 1,
      }),
    ClickedFilter: ($, { filter }) => $.evolve({ filter }),
    ClickedEdit: ($, { id }) => {
      const library = $.queries.library
      const bookmark = AsyncResult.isSuccess(library)
        ? library.value.bookmarks.find((b) => b.id === id)
        : undefined
      return bookmark === undefined
        ? $.model
        : $.evolve({
            editing: { draft: draftOf(bookmark), read: false, error: null },
            opened: (n) => n + 1,
            confirming: null,
          })
    },
    // The form closes at once; the library shows the save before the server answers.
    SubmittedEditor: ($, { draft }) =>
      $.evolve({ editing: null, alert: null }).run(
        SaveBookmark.make({ input: inputOf(draft), draft }),
      ),
    CancelledEditor: ($) => $.evolve({ editing: null }),
    ChangedCollection: ($, { id, collectionId }) =>
      $.evolve({ alert: null }).run(
        MoveBookmark.make({ id, collectionId: collectionId === '' ? null : collectionId }),
      ),
    ClickedDelete: ($, { id }) => $.evolve({ confirming: id }),
    ConfirmedDelete: ($, { id }) =>
      $.evolve({ confirming: null, alert: null }).run(DeleteBookmark.make({ id })),
    ClickedKeep: ($) => $.evolve({ confirming: null }),
    SucceededWrite: ($) => $.model,
    // The patch is gone; give the owner their draft back with the reason.
    FailedSave: ($, { draft, message }) =>
      $.evolve({ editing: { draft, read: false, error: message }, opened: (n) => n + 1 }),
    FailedWrite: ($, { message }) => $.evolve({ alert: message }),
    DismissedAlert: ($) => $.evolve({ alert: null }),
  },
  view: (h, model) => {
    const editor = (library: Library) =>
      model.editing !== null &&
      BookmarkEditor(h, {
        key: `editor-${model.opened}`,
        props: {
          draft: model.editing.draft,
          collections: library.collections,
          error: model.editing.error,
          read: model.editing.read,
        },
        onEmit: {
          Submitted: ({ draft }) => Message.SubmittedEditor({ draft }),
          Cancelled: () => Message.CancelledEditor(),
        },
      })

    const row = (bookmark: AdminBookmark, library: Library) => {
      const pending = isPending(bookmark)
      return h.li
        .key(bookmark.id)
        .class(styles.row)
        .attr('data-pending', pending ? '' : undefined)
        .children(
          h.div
            .class(styles.rowMain)
            .children(
              h.a
                .class(styles.rowTitle)
                .attrs({ href: bookmark.url, target: '_blank', rel: 'noopener noreferrer' })
                .children(bookmark.title),
              h.span.class(styles.host).children(hostOf(bookmark.url)),
              bookmark.tags.length > 0 &&
                h.ul
                  .class(cx(styles.stamps, styles.rowMeta))
                  .children(
                    bookmark.tags.map((tag) =>
                      h.li
                        .key(tag)
                        .children(h.span.class(cx(styles.stamp, styles.smallStamp)).children(tag)),
                    ),
                  ),
            ),
          h.select
            .class(styles.input)
            .attr('aria-label', `Collection of ${bookmark.title}`)
            .disabled(pending)
            .value(bookmark.collectionId ?? '')
            .on('change', ({ value }) =>
              Message.ChangedCollection({ id: bookmark.id, collectionId: value }),
            )
            .children(
              h.option.attr('value', '').children('Unsorted'),
              library.collections.map((c) =>
                h.option.key(c.id).attr('value', c.id).children(c.name),
              ),
            ),
          h.div.class(styles.rowActions).children(
            model.confirming === bookmark.id
              ? [
                  h.button
                    .class(cx(styles.button, styles.danger))
                    .attr('type', 'button')
                    .on('click', Message.ConfirmedDelete({ id: bookmark.id }))
                    .children('Delete it'),
                  h.button
                    .class(cx(styles.button, styles.quiet))
                    .attr('type', 'button')
                    .on('click', Message.ClickedKeep())
                    .children('Keep'),
                ]
              : [
                  h.button
                    .class(styles.button)
                    .attrs({ type: 'button', 'aria-label': `Edit ${bookmark.title}` })
                    .disabled(pending)
                    .on('click', Message.ClickedEdit({ id: bookmark.id }))
                    .children('Edit'),
                  h.button
                    .class(cx(styles.button, styles.danger))
                    .attrs({ type: 'button', 'aria-label': `Delete ${bookmark.title}` })
                    .disabled(pending)
                    .on('click', Message.ClickedDelete({ id: bookmark.id }))
                    .children('Delete'),
                ],
          ),
        )
    }

    return h.section.attr('aria-label', 'Bookmarks').children(
      h.form
        .class(styles.quickAdd)
        .on('submit', Message.SubmittedQuickAdd())
        .children(
          h.input
            .class(styles.bigInput)
            .attrs({
              type: 'url',
              inputmode: 'url',
              autocomplete: 'off',
              'aria-label': 'URL',
              placeholder: 'https://',
            })
            .value(model.quickUrl)
            .on('input', ({ value }) => Message.ChangedQuickUrl({ value }))
            // A pasted URL opens the form, so the bar must not keep it: the paste is
            // cancelled. Any other paste goes in as typed.
            .on(
              'paste',
              ({ text }) =>
                model.quickUrl.trim() === '' && looksLikeUrl(text)
                  ? Message.PastedQuickUrl({ text })
                  : undefined,
              { preventDefault: true },
            ),
          h.button.class(cx(styles.button, styles.primary)).attr('type', 'submit').children('Add'),
        ),
      model.alert !== null &&
        h.div
          .class(styles.alert)
          .attr('role', 'alert')
          .children(
            h.span.children(model.alert),
            h.button
              .class(cx(styles.button, styles.quiet))
              .attr('type', 'button')
              .on('click', Message.DismissedAlert())
              .children('Dismiss'),
          ),
      AsyncResult.match(h.queries.library, {
        onInitial: () => h.div.attr('aria-busy', 'true'),
        onFailure: () =>
          h.p.attr('role', 'alert').class(styles.message).children('Could not load.'),
        onSuccess: ({ value: library }) => {
          const unsorted = library.bookmarks.filter((b) => b.collectionId === null).length
          const shown = library.bookmarks.filter((b) =>
            model.filter === ALL
              ? true
              : model.filter === UNSORTED
                ? b.collectionId === null
                : b.collectionId === model.filter,
          )
          const chip = (filter: string, name: string, count: number) =>
            h.button
              .key(filter)
              .class(styles.chip)
              .attrs({ type: 'button', 'aria-pressed': `${model.filter === filter}` })
              .on('click', Message.ClickedFilter({ filter }))
              .children(`${name} ${count}`)
          const editingSaved = model.editing !== null && model.editing.draft.id !== null
          return h.div.children(
            !editingSaved && editor(library),
            h.div
              .class(styles.chips)
              .attr('aria-label', 'Show')
              .children(
                chip(ALL, 'All', library.bookmarks.length),
                chip(UNSORTED, 'Unsorted', unsorted),
                library.collections.map((c) => chip(c.id, c.name, c.bookmarkCount)),
              ),
            shown.length === 0
              ? h.p
                  .class(styles.empty)
                  .children(library.bookmarks.length === 0 ? 'No bookmarks yet.' : 'Nothing here.')
              : h.ul
                  .class(styles.rows)
                  .children(
                    shown.map((bookmark) =>
                      editingSaved && model.editing?.draft.id === bookmark.id
                        ? h.li.key(bookmark.id).children(editor(library))
                        : row(bookmark, library),
                    ),
                  ),
          )
        },
      }),
    )
  },
})

export const BookmarksPanel = BookmarksPanelNoDeps.pipe(
  Component.provide([
    GetLibrary.layer,
    SaveBookmark.layer,
    MoveBookmark.layer,
    DeleteBookmark.layer,
  ]),
)
