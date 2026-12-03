import { Effect, Schema } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { cx } from '#styled-system/css'
import type { AdminTag } from '@kura/rpc'
import { AdminRpc } from '../../platform/rpc.ts'
import { GetLibrary, LibraryTag, PublicPagesTag } from '../queries.ts'
import { styles } from '../styles.ts'
import { failureMessage, withoutTag, withRenamedTag } from './library.ts'

export const TagsPanelMessage = UiSchema.TaggedEnum({
  ClickedRename: { name: Schema.String },
  ChangedName: { value: Schema.String },
  SubmittedRename: {},
  CancelledRename: {},
  ClickedDelete: { name: Schema.String },
  ConfirmedDelete: { name: Schema.String },
  ClickedKeep: {},
  SucceededWrite: {},
  FailedWrite: { message: Schema.String },
  DismissedAlert: {},
})
const Message = TagsPanelMessage

const invalidates = () => [LibraryTag, PublicPagesTag]

const answer = Effect.match({
  onSuccess: () => Message.SucceededWrite(),
  onFailure: (error: { readonly _tag: string; readonly message: string }) =>
    Message.FailedWrite({ message: failureMessage(error) }),
})

export class RenameTag extends Command.Service<RenameTag>()('kura/admin/RenameTag', {
  args: { from: Schema.String, to: Schema.String },
  success: TagsPanelMessage,
  invalidates,
  optimistic: ({ from, to }) => [
    GetLibrary.patch({}, (library) => withRenamedTag(library, from, to)),
  ],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* AdminRpc
      return (args) => rpc.adminTagRename(args).pipe(answer)
    }),
  )
}

export class DeleteTag extends Command.Service<DeleteTag>()('kura/admin/DeleteTag', {
  args: { name: Schema.String },
  success: TagsPanelMessage,
  invalidates,
  optimistic: ({ name }) => [GetLibrary.patch({}, (library) => withoutTag(library, name))],
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const rpc = yield* AdminRpc
      return (args) => rpc.adminTagDelete(args).pipe(answer)
    }),
  )
}

export const TagsPanelNoDeps = Html.component({
  name: 'TagsPanel',
  model: Schema.Struct({
    renaming: Schema.NullOr(Schema.Struct({ from: Schema.String, to: Schema.String })),
    confirming: Schema.NullOr(Schema.String),
    alert: Schema.NullOr(Schema.String),
  }),
  message: TagsPanelMessage,
  queries: { library: { query: GetLibrary, args: () => ({}) } },
}).make({
  init: () => ({ renaming: null, confirming: null, alert: null }),
  update: {
    ClickedRename: ($, { name }) =>
      $.evolve({ renaming: { from: name, to: name }, confirming: null }),
    ChangedName: ($, { value }) =>
      $.evolve({ renaming: (renaming) => (renaming === null ? null : { ...renaming, to: value }) }),
    SubmittedRename: ($) => {
      const renaming = $.model.renaming
      if (renaming === null) return $.model
      if (renaming.to.trim() === '') return $.evolve({ alert: 'A tag needs a letter or digit.' })
      return $.evolve({ renaming: null, alert: null }).run(RenameTag.make(renaming))
    },
    CancelledRename: ($) => $.evolve({ renaming: null }),
    ClickedDelete: ($, { name }) => $.evolve({ confirming: name }),
    ConfirmedDelete: ($, { name }) =>
      $.evolve({ confirming: null, alert: null }).run(DeleteTag.make({ name })),
    ClickedKeep: ($) => $.evolve({ confirming: null }),
    SucceededWrite: ($) => $.model,
    FailedWrite: ($, { message }) => $.evolve({ alert: message }),
    DismissedAlert: ($) => $.evolve({ alert: null }),
  },
  view: (h, model) => {
    const row = (tag: AdminTag) =>
      model.renaming?.from === tag.name
        ? h.li.key(tag.name).children(
            h.form
              .class(cx(styles.row, styles.rowSimple))
              .attr('aria-label', `Rename ${tag.name}`)
              .on('submit', Message.SubmittedRename())
              .on('keydown', ({ key }) =>
                key === 'Escape' ? Message.CancelledRename() : undefined,
              )
              .children(
                h.input
                  .class(styles.input)
                  .attrs({ 'aria-label': 'New name', autocomplete: 'off' })
                  .value(model.renaming.to)
                  .on('input', ({ value }) => Message.ChangedName({ value })),
                h.button
                  .class(cx(styles.button, styles.primary))
                  .attr('type', 'submit')
                  .children('Save'),
                h.button
                  .class(cx(styles.button, styles.quiet))
                  .attr('type', 'button')
                  .on('click', Message.CancelledRename())
                  .children('Cancel'),
              ),
          )
        : h.li
            .key(tag.name)
            .class(cx(styles.row, styles.rowSimple))
            .children(
              h.div
                .class(styles.stamps)
                .children(h.span.class(cx(styles.stamp, styles.smallStamp)).children(tag.name)),
              h.span
                .class(styles.count)
                .children(
                  `${tag.bookmarkCount} ${tag.bookmarkCount === 1 ? 'bookmark' : 'bookmarks'}`,
                ),
              h.div.class(styles.rowActions).children(
                model.confirming === tag.name
                  ? [
                      h.button
                        .class(cx(styles.button, styles.danger))
                        .attr('type', 'button')
                        .on('click', Message.ConfirmedDelete({ name: tag.name }))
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
                        .attrs({ type: 'button', 'aria-label': `Rename ${tag.name}` })
                        .on('click', Message.ClickedRename({ name: tag.name }))
                        .children('Rename'),
                      h.button
                        .class(cx(styles.button, styles.danger))
                        .attrs({ type: 'button', 'aria-label': `Delete ${tag.name}` })
                        .on('click', Message.ClickedDelete({ name: tag.name }))
                        .children('Delete'),
                    ],
              ),
            )

    return h.section.attr('aria-label', 'Tags').children(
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
          value.tags.length === 0
            ? h.p.class(styles.empty).children('No tags yet.')
            : h.ul.class(styles.rows).children(value.tags.map(row)),
      }),
    )
  },
})

export const TagsPanel = TagsPanelNoDeps.pipe(
  Component.provide([GetLibrary.layer, RenameTag.layer, DeleteTag.layer]),
)
