import { Effect, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { cx } from '#styled-system/css'
import { CollectionInput, Visibility, type AdminCollection } from '@kura/rpc'
import { AdminRpc } from '../../platform/rpc.ts'
import { GetLibrary, LibraryTag, PublicPagesTag } from '../queries.ts'
import { AppRoute } from '../routes.ts'
import { styles } from '../styles.ts'
import { failureMessage, withCollection, withoutCollection } from './library.ts'

const Form = Schema.Struct({ name: Schema.String, slug: Schema.String, visibility: Visibility })
type Form = typeof Form.Type
const FormField = Schema.Literals(['name', 'slug'])

export const CollectionsPanelMessage = UiSchema.TaggedEnum({
  ChangedNewField: { name: FormField, value: Schema.String },
  ToggledNewVisibility: {},
  SubmittedCreate: {},
  ClickedRename: { id: Schema.String },
  ChangedEditField: { name: FormField, value: Schema.String },
  SubmittedEdit: {},
  CancelledEdit: {},
  ToggledVisibility: { id: Schema.String },
  ClickedDelete: { id: Schema.String },
  ConfirmedDelete: { id: Schema.String },
  ClickedKeep: {},
  SucceededWrite: {},
  FailedCreate: { form: Form, message: Schema.String },
  FailedWrite: { message: Schema.String },
  DismissedAlert: {},
})
const Message = CollectionsPanelMessage

const invalidates = () => [LibraryTag, PublicPagesTag]

const answer = Effect.match({
  onSuccess: () => Message.SucceededWrite(),
  onFailure: (error: { readonly _tag: string; readonly message: string }) =>
    Message.FailedWrite({ message: failureMessage(error) }),
})

export class CreateCollection extends Command.Service<CreateCollection>()(
  'kura/admin/CreateCollection',
  {
    args: { input: CollectionInput },
    success: CollectionsPanelMessage,
    invalidates,
    optimistic: ({ input }) => [
      GetLibrary.patch({}, (library) => withCollection(library, null, input)),
    ],
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* AdminRpc
      return ({ input }) =>
        rpc.adminCollectionCreate(input).pipe(
          Effect.match({
            onSuccess: () => Message.SucceededWrite(),
            onFailure: (error) =>
              Message.FailedCreate({ form: input, message: failureMessage(error) }),
          }),
        )
    }),
  )
}

export class UpdateCollection extends Command.Service<UpdateCollection>()(
  'kura/admin/UpdateCollection',
  {
    args: { id: Schema.String, input: CollectionInput },
    success: CollectionsPanelMessage,
    mode: 'queue',
    group: ['id'],
    invalidates,
    optimistic: ({ id, input }) => [
      GetLibrary.patch({}, (library) => withCollection(library, id, input)),
    ],
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* AdminRpc
      return ({ id, input }) => rpc.adminCollectionUpdate({ id, ...input }).pipe(answer)
    }),
  )
}

export class DeleteCollection extends Command.Service<DeleteCollection>()(
  'kura/admin/DeleteCollection',
  {
    args: { id: Schema.String },
    success: CollectionsPanelMessage,
    invalidates,
    optimistic: ({ id }) => [GetLibrary.patch({}, (library) => withoutCollection(library, id))],
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* AdminRpc
      return (args) => rpc.adminCollectionDelete(args).pipe(answer)
    }),
  )
}

const emptyForm: Form = { name: '', slug: '', visibility: 'private' }

const formOf = (collection: AdminCollection): Form => ({
  name: collection.name,
  slug: collection.slug,
  visibility: collection.visibility,
})

export const CollectionsPanelNoDeps = Html.component({
  name: 'CollectionsPanel',
  model: Schema.Struct({
    form: Form,
    editing: Schema.NullOr(Schema.Struct({ id: Schema.String, form: Form })),
    confirming: Schema.NullOr(Schema.String),
    alert: Schema.NullOr(Schema.String),
    formError: Schema.NullOr(Schema.String),
  }),
  message: CollectionsPanelMessage,
  queries: { library: { query: GetLibrary, args: () => ({}) } },
}).make({
  init: () => ({ form: emptyForm, editing: null, confirming: null, alert: null, formError: null }),
  update: {
    ChangedNewField: ($, { name, value }) =>
      $.evolve({ form: (form) => ({ ...form, [name]: value }), formError: null }),
    ToggledNewVisibility: ($) =>
      $.evolve({
        form: (form) => ({
          ...form,
          visibility: form.visibility === 'public' ? 'private' : 'public',
        }),
      }),
    SubmittedCreate: ($) =>
      $.model.form.name.trim() === ''
        ? $.evolve({ formError: 'A collection needs a name.' })
        : $.evolve({ form: emptyForm, formError: null, alert: null }).run(
            CreateCollection.make({ input: $.model.form }),
          ),
    ClickedRename: ($, { id }) => {
      const library = $.queries.library
      const collection = AsyncResult.isSuccess(library)
        ? library.value.collections.find((c) => c.id === id)
        : undefined
      return collection === undefined
        ? $.model
        : $.evolve({ editing: { id, form: formOf(collection) }, confirming: null })
    },
    ChangedEditField: ($, { name, value }) =>
      $.evolve({
        editing: (editing) =>
          editing === null ? null : { ...editing, form: { ...editing.form, [name]: value } },
      }),
    SubmittedEdit: ($) => {
      const editing = $.model.editing
      if (editing === null) return $.model
      if (editing.form.name.trim() === '') return $.evolve({ alert: 'A collection needs a name.' })
      return $.evolve({ editing: null, alert: null }).run(
        UpdateCollection.make({ id: editing.id, input: editing.form }),
      )
    },
    CancelledEdit: ($) => $.evolve({ editing: null }),
    ToggledVisibility: ($, { id }) => {
      const library = $.queries.library
      const collection = AsyncResult.isSuccess(library)
        ? library.value.collections.find((c) => c.id === id)
        : undefined
      if (collection === undefined) return $.model
      const visibility = collection.visibility === 'public' ? 'private' : 'public'
      return $.evolve({ alert: null }).run(
        UpdateCollection.make({ id, input: { ...formOf(collection), visibility } }),
      )
    },
    ClickedDelete: ($, { id }) => $.evolve({ confirming: id }),
    ConfirmedDelete: ($, { id }) =>
      $.evolve({ confirming: null, alert: null }).run(DeleteCollection.make({ id })),
    ClickedKeep: ($) => $.evolve({ confirming: null }),
    SucceededWrite: ($) => $.model,
    // Give the typed form back so nothing the owner wrote is lost.
    FailedCreate: ($, { form, message }) => $.evolve({ form, formError: message }),
    FailedWrite: ($, { message }) => $.evolve({ alert: message }),
    DismissedAlert: ($) => $.evolve({ alert: null }),
  },
  view: (h, model) => {
    const visibilitySwitch = (checked: boolean, message: typeof Message.Type, label: string) =>
      h.button
        .class(styles.switch)
        .attrs({
          type: 'button',
          role: 'switch',
          'aria-checked': `${checked}`,
          'aria-label': label,
        })
        .on('click', message)
        .children(h.span.class(styles.switchTrack).attr('aria-hidden', 'true'), 'Public')

    const field = (
      id: string,
      text: string,
      value: string,
      send: (value: string) => typeof Message.Type,
    ) =>
      h.div.class(styles.field).children(
        h.label.class(styles.label).attr('for', h.id(id)).children(text),
        h.input
          .class(styles.input)
          .attrs({ id: h.id(id), autocomplete: 'off' })
          .value(value)
          .on('input', ({ value }) => send(value)),
      )

    const row = (collection: AdminCollection) => {
      const pending = collection.id.startsWith('pending:')
      if (model.editing?.id === collection.id) {
        const form = model.editing.form
        return h.li.key(collection.id).children(
          h.form
            .class(styles.inlineEdit)
            .attr('aria-label', `Rename ${collection.name}`)
            .on('submit', Message.SubmittedEdit())
            .on('keydown', ({ key }) => (key === 'Escape' ? Message.CancelledEdit() : undefined))
            .children(
              field('edit-name', 'Name', form.name, (value) =>
                Message.ChangedEditField({ name: 'name', value }),
              ),
              field('edit-slug', 'Slug', form.slug, (value) =>
                Message.ChangedEditField({ name: 'slug', value }),
              ),
              h.button
                .class(cx(styles.button, styles.primary))
                .attr('type', 'submit')
                .children('Save'),
              h.button
                .class(cx(styles.button, styles.quiet))
                .attr('type', 'button')
                .on('click', Message.CancelledEdit())
                .children('Cancel'),
            ),
        )
      }
      return h.li
        .key(collection.id)
        .class(cx(styles.row, styles.rowSimple))
        .attr('data-pending', pending ? '' : undefined)
        .children(
          h.div.class(styles.rowMain).children(
            h.span.class(styles.rowTitle).children(collection.name),
            h.div.class(styles.rowMeta).children(
              collection.visibility === 'public'
                ? h.a
                    .class(styles.slug)
                    .attr('href', AppRoute.Collection.href({ params: { slug: collection.slug } }))
                    .children(`/c/${collection.slug}`)
                : h.span.class(styles.slug).children(`/c/${collection.slug}`),
              h.span
                .class(styles.count)
                .children(
                  `${collection.bookmarkCount} ${collection.bookmarkCount === 1 ? 'bookmark' : 'bookmarks'}`,
                ),
            ),
          ),
          visibilitySwitch(
            collection.visibility === 'public',
            Message.ToggledVisibility({ id: collection.id }),
            `${collection.name} is public`,
          ),
          h.div.class(styles.rowActions).children(
            model.confirming === collection.id
              ? [
                  h.button
                    .class(cx(styles.button, styles.danger))
                    .attr('type', 'button')
                    .on('click', Message.ConfirmedDelete({ id: collection.id }))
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
                    .attrs({ type: 'button', 'aria-label': `Rename ${collection.name}` })
                    .disabled(pending)
                    .on('click', Message.ClickedRename({ id: collection.id }))
                    .children('Rename'),
                  h.button
                    .class(cx(styles.button, styles.danger))
                    .attrs({ type: 'button', 'aria-label': `Delete ${collection.name}` })
                    .disabled(pending)
                    .on('click', Message.ClickedDelete({ id: collection.id }))
                    .children('Delete'),
                ],
          ),
        )
    }

    return h.section.attr('aria-label', 'Collections').children(
      h.form
        .class(styles.createForm)
        .attrs({ 'aria-label': 'New collection', novalidate: '' })
        .on('submit', Message.SubmittedCreate())
        .children(
          field('name', 'Name', model.form.name, (value) =>
            Message.ChangedNewField({ name: 'name', value }),
          ),
          field('slug', 'Slug', model.form.slug, (value) =>
            Message.ChangedNewField({ name: 'slug', value }),
          ),
          visibilitySwitch(
            model.form.visibility === 'public',
            Message.ToggledNewVisibility(),
            'Public',
          ),
          h.button
            .class(cx(styles.button, styles.primary))
            .attr('type', 'submit')
            .children('Create'),
        ),
      model.formError !== null &&
        h.p
          .attr('role', 'alert')
          .class(cx(styles.formError, styles.alert))
          .children(model.formError),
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
        onSuccess: ({ value }) =>
          value.collections.length === 0
            ? h.p.class(styles.empty).children('No collections yet.')
            : h.ul.class(styles.rows).children(value.collections.map(row)),
      }),
    )
  },
})

export const CollectionsPanel = CollectionsPanelNoDeps.pipe(
  Component.provide([
    GetLibrary.layer,
    CreateCollection.layer,
    UpdateCollection.layer,
    DeleteCollection.layer,
  ]),
)
