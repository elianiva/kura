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

/**
 * The owner's request breaks a rule: an empty title, a URL that is not http or
 * https, a slug or URL another record already has, or a private address for a
 * Preview. The message says which, in words the admin shows as is.
 */
export class Invalid extends Schema.TaggedError<Invalid, { readonly brand: unique symbol }>()(
  'Invalid',
  {
    message: Schema.String,
  },
) {}

/** The request carries no valid Cloudflare Access token. The admin group answers every call with it. */
export class Unauthorized extends Schema.TaggedError<
  Unauthorized,
  { readonly brand: unique symbol }
>()('Unauthorized', {
  message: Schema.String,
}) {}
