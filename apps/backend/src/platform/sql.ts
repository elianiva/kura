export type SqlStatement = Readonly<{
  all: <T>() => Promise<Readonly<{ results: ReadonlyArray<T> }>>
}>

/**
 * The part of a SQL database an adapter uses. A `D1Database` and the SQLite
 * wrapper in the tests both fit, so adapters stay independent of the runtime.
 * `batch` runs its statements in one transaction: all of them or none.
 */
export type SqlRunner = Readonly<{
  prepare: (query: string) => Readonly<{
    bind: (...values: ReadonlyArray<string | number | null>) => SqlStatement
  }>
  // Method syntax, so a `D1Database` fits with its own statement type.
  batch<T = unknown>(
    statements: ReadonlyArray<SqlStatement>,
  ): Promise<ReadonlyArray<Readonly<{ results: ReadonlyArray<T> }>>>
}>
