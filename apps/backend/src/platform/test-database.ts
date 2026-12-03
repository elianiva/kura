import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { SqlRunner, SqlStatement } from './sql.ts'

const migrationsDir = new URL('../../migrations/', import.meta.url)
const migrations = readdirSync(migrationsDir)
  .filter((name) => name.endsWith('.sql'))
  .sort()
  .map((name) => readFileSync(new URL(name, migrationsDir), 'utf8'))

type Runnable = SqlStatement & { readonly run: () => ReadonlyArray<unknown> }

/**
 * SQLite from Node behind the same shape as a D1 binding, with every migration
 * applied, so tests run the real SQL and schema. Test support only: the Worker
 * never imports it.
 */
export const testDatabase = () => {
  const sqlite = new DatabaseSync(':memory:')
  // D1 enforces foreign keys; so does this.
  sqlite.exec('PRAGMA foreign_keys = ON')
  for (const migration of migrations) sqlite.exec(migration)

  const runner: SqlRunner = {
    prepare: (query) => ({
      bind: (...values) => {
        const run = () => sqlite.prepare(query).all(...(values as Array<SQLInputValue>))
        const statement: Runnable = {
          run,
          all: <T>() => {
            try {
              return Promise.resolve({ results: run() as Array<T> })
            } catch (error) {
              return Promise.reject(error)
            }
          },
        }
        return statement
      },
    }),
    batch: <T>(statements: ReadonlyArray<SqlStatement>) => {
      sqlite.exec('BEGIN')
      try {
        const results = statements.map((s) => ({ results: (s as Runnable).run() as Array<T> }))
        sqlite.exec('COMMIT')
        return Promise.resolve(results)
      } catch (error) {
        sqlite.exec('ROLLBACK')
        return Promise.reject(error)
      }
    },
  }
  return { sqlite, runner }
}
