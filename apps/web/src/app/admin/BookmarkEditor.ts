import { Effect, Schema } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'
import { cx } from '#styled-system/css'
import { AdminCollection, Preview } from '@kura/rpc'
import { AdminRpc } from '../../platform/rpc.ts'
import { styles } from '../styles.ts'
import { Draft, failureMessage, kebab, splitTags } from './library.ts'

const FieldName = Schema.Literals(['url', 'title', 'description', 'tags', 'collectionId'])
type FieldName = typeof FieldName.Type

export const BookmarkEditorMessage = UiSchema.TaggedEnum({
  ChangedField: { name: FieldName, value: Schema.String },
  ClickedRead: {},
  SucceededPreview: { preview: Preview, refresh: Schema.Boolean },
  FailedPreview: { message: Schema.String },
  ClickedSuggestion: { tag: Schema.String },
  SubmittedForm: {},
  ClickedCancel: {},
  Focused: {},
})

export const BookmarkEditorEvents = UiSchema.TaggedEnum({
  Submitted: { draft: Draft },
  Cancelled: {},
})

/**
 * Reads a Preview. `switch`: reading another URL drops the answer for the
 * last one. For a saved bookmark it is the refresh, which keeps the URL.
 */
export class ReadPreview extends Command.Service<ReadPreview>()('kura/admin/ReadPreview', {
  args: { url: Schema.String, refresh: Schema.Boolean },
  success: BookmarkEditorMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* AdminRpc
      return ({ url, refresh }) =>
        rpc.adminPreviewGet({ url }).pipe(
          Effect.match({
            onSuccess: (preview) => BookmarkEditorMessage.SucceededPreview({ preview, refresh }),
            onFailure: (error) =>
              BookmarkEditorMessage.FailedPreview({ message: failureMessage(error) }),
          }),
        )
    }),
  )
}

const TitleField = Html.ref('BookmarkTitle', 'input')

/**
 * The bookmark form. It owns the draft while open; the parent saves it, so a
 * save survives the editor closing at once.
 */
export const BookmarkEditorNoDeps = Html.component({
  name: 'BookmarkEditor',
  props: Schema.Struct({
    draft: Draft,
    collections: Schema.Array(AdminCollection),
    error: Schema.NullOr(Schema.String),
    /** Read a Preview of the draft's URL as soon as the editor opens. */
    read: Schema.Boolean,
  }),
  model: Schema.Struct({
    draft: Draft,
    suggested: Schema.Array(Schema.String),
    notice: Schema.NullOr(Schema.String),
    error: Schema.NullOr(Schema.String),
  }),
  message: BookmarkEditorMessage,
  events: BookmarkEditorEvents,
}).make({
  init: ($) => {
    const model = { draft: $.props.draft, suggested: [], notice: null, error: $.props.error }
    return $.props.read && $.props.draft.url.trim() !== ''
      ? $.set(model).run(ReadPreview.make({ url: $.props.draft.url.trim(), refresh: false }))
      : $.set(model).run(HtmlCommand.focus(TitleField, () => BookmarkEditorMessage.Focused()))
  },
  update: {
    ChangedField: ($, { name, value }) =>
      $.evolve({ draft: (draft) => ({ ...draft, [name]: value }), error: null }),
    ClickedRead: ($) =>
      $.model.draft.url.trim() === ''
        ? $.evolve({ error: 'Enter a URL first.' })
        : $.evolve({ notice: null, error: null }).run(
            ReadPreview.make({
              url: $.model.draft.url.trim(),
              refresh: $.model.draft.id !== null,
            }),
          ),
    // Rule 9: a refresh writes title, description, and suggestions; never the URL or the tags.
    SucceededPreview: ($, { preview, refresh }) => {
      const tags = new Set(splitTags($.model.draft.tags).map(kebab))
      return $.evolve({
        draft: (draft) => ({
          ...draft,
          url: refresh ? draft.url : preview.url,
          title: preview.title ?? draft.title,
          description: preview.description ?? draft.description,
        }),
        suggested: preview.suggestedTags.filter((tag) => !tags.has(tag)),
        notice: preview.problem,
      }).run(HtmlCommand.focus(TitleField, () => BookmarkEditorMessage.Focused()))
    },
    // Rule 11: the form stays as it is and the owner can still save.
    FailedPreview: ($, { message }) =>
      $.evolve({ notice: message }).run(
        HtmlCommand.focus(TitleField, () => BookmarkEditorMessage.Focused()),
      ),
    ClickedSuggestion: ($, { tag }) =>
      $.evolve({
        draft: (draft) => ({
          ...draft,
          tags: [...splitTags(draft.tags), tag].join(', '),
        }),
        suggested: (suggested) => suggested.filter((t) => t !== tag),
      }),
    SubmittedForm: ($) => {
      const { draft } = $.model
      if (draft.url.trim() === '') return $.evolve({ error: 'Enter a URL.' })
      if (draft.title.trim() === '') return $.evolve({ error: 'A bookmark needs a title.' })
      return $.emit(BookmarkEditorEvents.Submitted({ draft }))
    },
    ClickedCancel: ($) => $.emit(BookmarkEditorEvents.Cancelled()),
    Focused: ($) => $.model,
  },
  view: (h, model) => {
    const { draft } = model
    const editing = draft.id !== null
    const reading = h.isRunning(ReadPreview)
    const change = (name: FieldName) => (payload: { readonly value: string }) =>
      BookmarkEditorMessage.ChangedField({ name, value: payload.value })
    const label = (name: FieldName, text: string) =>
      h.label.class(styles.label).attr('for', h.id(name)).children(text)
    const error = model.error

    return h.form
      .class(styles.editor)
      .attrs({
        'aria-label': editing ? 'Edit bookmark' : 'New bookmark',
        'aria-busy': `${reading}`,
        novalidate: '',
      })
      .on('submit', BookmarkEditorMessage.SubmittedForm())
      .on('keydown', ({ key }) =>
        key === 'Escape' ? BookmarkEditorMessage.ClickedCancel() : undefined,
      )
      .children(
        h.div.class(cx(styles.field, styles.wide)).children(
          label('url', 'URL'),
          h.div.class(styles.inline).children(
            h.input
              .class(styles.input)
              .attrs({
                id: h.id('url'),
                type: 'url',
                inputmode: 'url',
                autocomplete: 'off',
                // Refresh never changes the URL of a saved bookmark.
                readonly: editing ? '' : undefined,
              })
              .value(draft.url)
              .on('input', change('url')),
            h.button
              .class(styles.button)
              .attr('type', 'button')
              .disabled(reading)
              .on('click', BookmarkEditorMessage.ClickedRead())
              .children(reading ? 'Reading…' : editing ? 'Refresh' : 'Read'),
          ),
          model.notice !== null &&
            h.p.attr('role', 'status').class(styles.formError).children(model.notice),
        ),
        h.div.class(cx(styles.field, styles.wide)).children(
          label('title', 'Title'),
          h.input
            .ref(TitleField)
            .class(styles.input)
            .attrs({
              id: h.id('title'),
              'aria-invalid': error !== null && draft.title.trim() === '' ? 'true' : undefined,
            })
            .value(draft.title)
            .on('input', change('title')),
        ),
        h.div
          .class(cx(styles.field, styles.wide))
          .children(
            label('description', 'Description'),
            h.textarea
              .class(cx(styles.input, styles.textarea))
              .attr('id', h.id('description'))
              .value(draft.description)
              .on('input', change('description')),
          ),
        h.div.class(styles.field).children(
          label('tags', 'Tags'),
          h.input
            .class(styles.input)
            .attrs({ id: h.id('tags'), autocomplete: 'off' })
            .value(draft.tags)
            .on('input', change('tags')),
          model.suggested.length > 0 &&
            h.div
              .class(styles.suggestions)
              .attr('aria-label', 'Suggested tags')
              .children(
                model.suggested.map((tag) =>
                  h.button
                    .key(tag)
                    .class(styles.suggestion)
                    .attrs({ type: 'button', 'aria-label': `Add tag ${tag}` })
                    .on('click', BookmarkEditorMessage.ClickedSuggestion({ tag }))
                    .children(`+ ${tag}`),
                ),
              ),
        ),
        h.div.class(styles.field).children(
          label('collectionId', 'Collection'),
          h.select
            .class(styles.input)
            .attr('id', h.id('collectionId'))
            .value(draft.collectionId)
            .on('change', change('collectionId'))
            .children(
              h.option.attr('value', '').children('Unsorted'),
              h.props.collections.map((collection) =>
                h.option.key(collection.id).attr('value', collection.id).children(collection.name),
              ),
            ),
        ),
        h.div
          .class(cx(styles.actions, styles.wide))
          .children(
            h.button
              .class(cx(styles.button, styles.primary))
              .attr('type', 'submit')
              .children('Save'),
            h.button
              .class(cx(styles.button, styles.quiet))
              .attr('type', 'button')
              .on('click', BookmarkEditorMessage.ClickedCancel())
              .children('Cancel'),
            error !== null && h.p.attr('role', 'alert').class(styles.formError).children(error),
          ),
      )
  },
})

export const BookmarkEditor = BookmarkEditorNoDeps.pipe(Component.provide(ReadPreview.layer))
