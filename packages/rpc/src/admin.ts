import { Schema } from 'effect'
import { Rpc, RpcGroup } from 'effect/rpc'
import { ApiError } from './errors.ts'

export const AdminSession = Schema.Struct({
  /** The email Cloudflare Access verified. */
  email: Schema.String,
})
export type AdminSession = typeof AdminSession.Type

/**
 * What the owner can do. The API Worker serves this group only to a request
 * that carries a valid Cloudflare Access token. Bookmark, collection, and tag
 * management join this group as the features land.
 */
export class AdminRpc extends RpcGroup.make(
  Rpc.make('adminSessionGet', {
    success: AdminSession,
    error: ApiError,
  }),
) {}
