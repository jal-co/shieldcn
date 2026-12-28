/**
 * shieldcn
 * test-postgres
 *
 * Points the database code at a schema of its own, so a model test may empty
 * its tables between trials without touching anything else in the database.
 */

let openedSchema: string | undefined

export async function openTestSchema(schema: string) {
  if (!process.env.DATABASE_URL) throw new Error("set DATABASE_URL to a Postgres the test may create a schema in")
  const url = new URL(process.env.DATABASE_URL)
  if (openedSchema !== schema) {
    const { Client } = await import("pg")
    const client = new Client({ connectionString: process.env.DATABASE_URL })
    await client.connect()
    await client.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`)
    await client.end()
    const options = url.searchParams.get("options") ?? ""
    // Postgres uses the last search_path it is given.
    url.searchParams.set("options", `${options} -c search_path=${schema}`.trim())
    process.env.DATABASE_URL = url.toString()
    openedSchema = schema
  }
  const { getPool, initDB } = await import("./db")
  await initDB()
  return getPool()
}
