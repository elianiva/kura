/**
 * The part of a SQL database an adapter uses. A `D1Database` and the SQLite
 * wrapper in the tests both fit, so adapters stay independent of the runtime.
 */
export type SqlRunner = Readonly<{
  prepare: (query: string) => Readonly<{
    bind: (...values: ReadonlyArray<string | number | null>) => Readonly<{
      all: <T>() => Promise<Readonly<{ results: ReadonlyArray<T> }>>
    }>
  }>
}>
