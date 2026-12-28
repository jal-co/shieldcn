/**
 * shieldcn
 * badges/views-route.test
 *
 * /views/...: each look counts, each counter on its own, and nothing between
 * the reader and the counter may keep a copy. Postgres is replaced by a map.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect, vi } from "vitest"

const db = vi.hoisted(() => ({ counts: new Map<string, number>(), down: false }))
vi.mock("../db", () => ({
  initDB: async () => {},
  getPool: () => ({ query: async () => ({ rows: [] }) }),
  query: async (_sql: string, [key]: [string]) => {
    if (db.down) throw new Error("ECONNREFUSED")
    db.counts.set(key, (db.counts.get(key) ?? 0) + 1)
    return { rows: [{ count: String(db.counts.get(key)) }] }
  },
}))

import { formatCount } from "../format"
import { get, getSvg } from "../test-route"

const COUNTERS: Record<string, string> = {
  "/views/repo/ana/one": "views",
  "/views/repo/ana/two": "views",
  "/views/user/ana": "profile views",
  "/views/user/ana/repos": "repo views",
}
const look = gen.record({
  path: gen.constantFrom(...Object.keys(COUNTERS)),
  base: gen.option(gen.oneOf<string | number>([gen.int({ min: -5, max: 5000 }), gen.constantFrom("x", "")]), { nil: null }),
  down: gen.frequency([[5, gen.constant(false)], [1, gen.constant(true)]]),
})

propTest("every look adds one to its own counter", property(gen.array(look, { minLength: 1, maxLength: 12 }), async (looks) => {
  db.counts.clear()
  const seen: Record<string, number> = {}
  for (const { path, base, down } of looks) {
    db.down = down
    const res = await get(`${path}.json${base === null ? "" : `?base=${base}`}`)
    if (!down) seen[path] = (seen[path] ?? 0) + 1
    const offset = typeof base === "number" && base > 0 ? base : 0
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ label: COUNTERS[path], value: down ? "—" : formatCount(seen[path] + offset), noStore: true })
  }
}))

propTest("a counter's image is never cached, even without its database", property(gen.constantFrom(...Object.keys(COUNTERS)), gen.bool(), async (path, down) => {
  db.down = down
  await getSvg(`${path}.svg`)
  expect((await get(`${path}.svg`)).headers.get("Cache-Control")).toContain("no-store")
}).withOptions({ maxRuns: 16 }))

propTest("a path that names nothing isn't counted", property(gen.constantFrom("/views/repo/ana", "/views/repo", "/views/user", "/views"), async (path) => {
  db.down = false
  db.counts.clear()
  expect((await get(`${path}.json`)).status).toBe(404)
  expect(db.counts.size).toBe(0)
}))
