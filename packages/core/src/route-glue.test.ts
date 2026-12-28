/**
 * shieldcn
 * route-glue.test
 *
 * createBadgeHandlers() gives both apps their GET and PUT. The callbacks an app
 * passes have to reach both: a hand-written route once lost PUT's.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect, vi } from "vitest"

vi.mock("./providers/memo", () => ({
  getMemoBadge: async () => null,
  upsertMemoBadge: async (..._args: unknown[]) => (_args[4] === "owner" ? { ok: true } : { ok: false, error: "Token mismatch." }),
}))

import { createBadgeHandlers } from "./route-handler"
import { get } from "./test-route"

const word = gen.stringOf(gen.constantFrom(..."abcxyz"), { minLength: 1, maxLength: 8 })
const origin = gen.oneOf<{ headers: Record<string, string>; source: string; refererHost?: string }>([
  gen.constant({ headers: {}, source: "direct" }),
  gen.constantFrom("www.npmjs.com", "npmjs.com").map((host) => ({ headers: { referer: `https://${host}/package/react` }, source: "npm", refererHost: host })),
  word.map((w) => ({ headers: { referer: `https://${w}.dev/docs?private=1` }, source: "referer", refererHost: `${w}.dev` })),
  gen.constant({ headers: { referer: "not a url" }, source: "direct" }),
  // GitHub's image proxy is known by its user agent, whatever else it sends.
  gen.constant({ headers: { "user-agent": "github-camo (876de43e)", referer: "https://npmjs.com/" }, source: "github-camo" }),
])

propTest("a rendered badge is tracked once, with where it was shown", property(word, word, origin, async (label, value, { headers, source, refererHost }) => {
  const onTrack = vi.fn()
  const subject = `${label}-${value}-blue`
  const res = await get(`/badge/${subject}.svg`, headers, { onTrack })
  expect(res.status).toBe(200)
  expect(res.headers.get("content-type")).toContain("image/svg+xml")
  expect(onTrack).toHaveBeenCalledTimes(1)
  const event = onTrack.mock.calls[0][0]
  expect(event).toMatchObject({ name: "badge_rendered", data: { provider: "badge", subject, source } })
  expect(event.data.refererHost).toBe(refererHost)
  expect(JSON.stringify(event), "only the host of a referring page is kept").not.toContain("private")
}).withOptions({ maxRuns: 50 }))

propTest("a badge and a group are as tall as the size asked for, and xs without a real one", property(
  gen.constantFrom("/badge/a-b-blue.svg", "/group/badge/a-b-blue+badge/c-d-red.svg"),
  gen.constantFrom<[string, number]>(["", 24], ["?size=xs", 24], ["?size=sm", 32], ["?size=md", 36], ["?size=lg", 40], ["?size=default", 24], ["?size=nope", 24]),
  async (path, [query, height]) => {
    const svg = await (await get(path + query)).text()
    expect(svg).toMatch(new RegExp(`^<svg[^>]* height="${height}"`))
  },
).withOptions({ maxRuns: 40 }))

let address = 0

propTest("every memo write is measured with its outcome", property(
  gen.constantFrom<[string[], string | undefined, number, string]>(
    [["memo", "k", "l", "v"], "Bearer owner", 200, "ok"],
    [["memo", "k", "l", "v"], "Bearer other", 403, "forbidden"],
    [["memo", "k", "l", "v"], undefined, 401, "unauthorized"],
    [["memo", "k"], "Bearer owner", 400, "bad_request"],
  ),
  async ([slug, authorization, status, outcome]) => {
    const onMetric = vi.fn()
    const { PUT } = createBadgeHandlers({ onMetric, onTrack: vi.fn() })
    const headers = new Headers({ "x-forwarded-for": `10.1.0.${address++}` })
    if (authorization) headers.set("authorization", authorization)
    const res = await PUT(new Request("https://x.dev/", { method: "PUT", headers }), { params: Promise.resolve({ slug }) })
    expect(res.status).toBe(status)
    expect(onMetric.mock.calls).toEqual([[{ type: "counter", name: "memo.write", value: 1, tags: { outcome } }]])
  },
))
