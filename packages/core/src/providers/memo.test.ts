/**
 * shieldcn
 * providers/memo.test
 *
 * What a caller learns when the database fails: nothing about the database. Who
 * may write is tested on a real Postgres in memo.tear.ts.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect, vi } from "vitest"

const failure = vi.hoisted(() => ({ message: "" }))
vi.mock("../db", () => {
  const fail = async () => {
    throw new Error(failure.message)
  }
  return { query: fail, initDB: async () => {}, getPool: () => ({ query: fail, connect: fail }) }
})

import { getMemoBadge, upsertMemoBadge } from "./memo"

propTest("a database failure is reported without its details", property(gen.string({ minLength: 1, maxLength: 30 }), async (message) => {
  failure.message = message
  expect(await upsertMemoBadge("key", "label", "value", undefined, "token")).toEqual({ ok: false, error: "Failed to save memo badge." })
  expect(await getMemoBadge("key")).toBeNull()
}))
