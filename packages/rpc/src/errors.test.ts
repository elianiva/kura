import { Schema } from 'effect'
import { expect, test } from 'vitest'
import { ApiError, NotFound } from './errors.ts'

test('declared errors keep their tag across the wire', () => {
  const api = Schema.encodeSync(ApiError)(new ApiError({ message: 'Unavailable' }))
  const missing = Schema.encodeSync(NotFound)(new NotFound({ message: 'No such collection' }))

  expect(api).toEqual({ _tag: 'ApiError', message: 'Unavailable' })
  expect(missing).toEqual({ _tag: 'NotFound', message: 'No such collection' })
  expect(Schema.decodeSync(NotFound)(missing)).toBeInstanceOf(NotFound)
})
