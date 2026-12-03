import * as Effect from 'effect/Effect'
import { AdminRpc, Owner } from '@kura/rpc'

export const AdminHandlers = AdminRpc.toLayer(
  Effect.succeed(
    AdminRpc.of({
      adminSessionGet: () =>
        Effect.gen(function* () {
          const owner = yield* Owner
          return { email: owner.email }
        }),
    }),
  ),
)
