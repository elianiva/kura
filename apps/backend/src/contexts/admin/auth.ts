import { Context } from 'effect'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { AdminAuth, Owner, Unauthorized } from '@kura/rpc'

/**
 * Turns a Cloudflare Access token into the owner it names, or fails. A missing
 * token is `undefined`. The host adapter implements it.
 */
export class AccessVerifier extends Context.Service<
  AccessVerifier,
  (token: string | undefined) => Effect.Effect<Readonly<{ email: string }>, Unauthorized>
>()('kura/backend/AccessVerifier') {}

/** Cloudflare Access sends its signed token in this header. */
export const TOKEN_HEADER = 'cf-access-jwt-assertion'

/** Verifies the token before any admin handler runs, and provides the owner to it. */
export const AdminAuthLive = Layer.effect(
  AdminAuth,
  Effect.gen(function* () {
    const verify = yield* AccessVerifier
    return AdminAuth.of((effect, { headers }) =>
      Effect.provideServiceEffect(effect, Owner, verify(headers[TOKEN_HEADER])),
    )
  }),
)
