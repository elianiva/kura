import { Context, Schema } from 'effect'
import { Rpc, RpcGroup, RpcMiddleware } from 'effect/rpc'
import { ApiError, Unauthorized } from './errors.ts'

export const AdminSession = Schema.Struct({
  /** The email Cloudflare Access verified. */
  email: Schema.String,
})
export type AdminSession = typeof AdminSession.Type

/** The owner a request acts for. The admin middleware provides it to every admin handler. */
export class Owner extends Context.Service<Owner, Readonly<{ email: string }>>()(
  'kura/rpc/Owner',
) {}

/**
 * Runs before every admin call. The API Worker implements it by verifying the
 * Cloudflare Access token, so a handler can only run for the owner.
 */
export class AdminAuth extends RpcMiddleware.Service<AdminAuth, { provides: Owner }>()(
  'kura/rpc/AdminAuth',
  { error: Unauthorized },
) {}

/**
 * What the owner can do. Bookmark, collection, and tag management join this
 * group as the features land.
 */
export class AdminRpc extends RpcGroup.make(
  Rpc.make('adminSessionGet', {
    success: AdminSession,
    error: ApiError,
  }),
).middleware(AdminAuth) {}
