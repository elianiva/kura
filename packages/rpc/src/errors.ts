import { Schema } from 'effect'

/**
 * Declared failure shared by the API contract. A handler returns it with
 * `Effect.fail(new ApiError({ message }))`, and the client receives the decoded
 * instance, so callers match on `_tag` instead of parsing strings.
 */
export class ApiError extends Schema.TaggedError<ApiError, { readonly brand: unique symbol }>()(
  'ApiError',
  {
    message: Schema.String,
  },
) {}

/**
 * The collection or tag does not exist, or it is not public. The two cases look
 * the same on purpose: a visitor cannot learn that a private collection exists.
 */
export class NotFound extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>()(
  'NotFound',
  {
    message: Schema.String,
  },
) {}
