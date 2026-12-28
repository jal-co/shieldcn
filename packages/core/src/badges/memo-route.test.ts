/**
 * shieldcn
 * badges/memo-route.test
 *
 * PUT /memo/{key}/{label}/{value}/{color}: what is refused, and that nothing
 * refused reaches storage. Storage itself is tested in providers/memo.tear.ts.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect, vi } from "vitest"

const upsert = vi.hoisted(() => vi.fn())
vi.mock("../providers/memo", () => ({ upsertMemoBadge: upsert, getMemoBadge: vi.fn() }))

import { handleBadgePUT } from "../route-handler"

function put(slug: string[], ip: string, authorization?: string) {
  const headers = new Headers({ "x-forwarded-for": ip })
  if (authorization !== undefined) headers.set("authorization", authorization)
  return handleBadgePUT(new Request(`https://x.dev/${slug.join("/")}`, { method: "PUT", headers }), slug)
}

// Writes are limited by address, so each run comes from its own.
let run = 0
const newIp = () => `10.0.${run >> 8}.${run++ & 255}`

const field = gen.oneOf<string>([
  gen.string({ minLength: 1, maxLength: 12, charset: "ascii_printable" }),
  gen.int({ min: 98, max: 103 }).map((n) => "v".repeat(n)),
])
const key = gen.oneOf(gen.constant("key"), gen.int({ min: 198, max: 203 }).map((n) => "k".repeat(n)))

propTest("a write is stored exactly when all of it is valid", property(
  key, field, field, gen.option(field, { nil: undefined }), gen.constantFrom("Bearer token", undefined, "Bearer ", "Basic abc"), gen.bool(),
  async (k, label, value, color, auth, broken) => {
    upsert.mockReset().mockResolvedValue({ ok: true })
    const slug = ["memo", k, encodeURIComponent(label), broken ? "%zz" : encodeURIComponent(value), ...(color ? [encodeURIComponent(color)] : [])]
    const res = await put(slug, newIp(), auth)
    const body = await res.json()

    const tooLong = [label, value, color ?? ""].some((s) => s.length > 100)
    if (auth !== "Bearer token") expect(res.status).toBe(401)
    else if (k.length > 200) expect([res.status, body.error]).toEqual([400, expect.stringMatching(/too long/i)])
    else if (broken) expect([res.status, body.error]).toEqual([400, expect.stringMatching(/invalid url encoding/i)])
    else if (tooLong) expect([res.status, body.error]).toEqual([400, expect.stringMatching(/100 characters/i)])
    else expect(res.status).toBe(200)
    expect(upsert.mock.calls).toEqual(res.status === 200 ? [[k, label, value, color, "token"]] : [])
  },
).withOptions({ maxRuns: 200 }))

propTest("a path without a value is a bad request", property(gen.array(gen.constantFrom("a", "b"), { maxLength: 2 }), async (rest) => {
  expect((await put(["memo", ...rest], newIp(), "Bearer token")).status).toBe(400)
}))

propTest("each address gets 20 writes a minute, refused ones included", property(gen.array(gen.bool(), { minLength: 15, maxLength: 28 }), async (authorized) => {
  upsert.mockReset().mockResolvedValue({ ok: true })
  const ip = newIp()
  const statuses: number[] = []
  for (const ok of authorized) statuses.push((await put(["memo", "k", "l", "v"], ip, ok ? "Bearer token" : undefined)).status)
  expect(statuses).toEqual(authorized.map((ok, i) => (i >= 20 ? 429 : ok ? 200 : 401)))
  expect((await put(["memo", "k", "l", "v"], newIp(), "Bearer token")).status).toBe(200)
}).withOptions({ maxRuns: 30 }))
