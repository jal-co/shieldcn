/**
 * shieldcn
 * badges/chart-route.test
 *
 * /chart/..., from the URL through GitHub's answers to the drawing. GitHub is
 * replaced at fetch.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterEach, expect, vi } from "vitest"
import { escapeXml, get, getSvg, mode, pngSize, typedWord } from "../test-route"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

// Histories are cached by name, so each run charts a repository or user of its own.
let run = 0

function stubStars(totals: number[]) {
  const weeks = totals.map((total, i) => ({ week: 1641081600 + i * 604800, total, days: [total, 0, 0, 0, 0, 0, 0] })).reverse()
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/stargazers/history")) return Response.json(url.searchParams.get("page") === "1" ? weeks : [])
    return Response.json({ stargazers_count: totals.reduce((a, b) => a + b, 0) })
  })
}

const totals = gen.array(gen.int({ min: 0, max: 30 }), { minLength: 1, maxLength: 20 })

propTest("star history adds up, under either of its paths", property(totals, mode, gen.constantFrom("/chart/stars", "/chart/github/stars"), async (weekly, m, base) => {
  stubStars(weekly)
  const path = `${base}/acme/stars${run++}`
  const total = weekly.reduce((a, b) => a + b, 0)
  const json = await (await get(`${path}.json`)).json()
  expect(json.total).toBe(total)
  expect(json.points.map((p: { value: number }) => p.value)).toEqual([0, ...weekly.map((_, i) => weekly.slice(0, i + 1).reduce((a, b) => a + b, 0))])

  const svg = await getSvg(`${path}.svg?mode=${m}`)
  expect(svg).toContain(path.split("/").slice(-2).join("/"))
  expect(svg).toContain(`${total} stars`)
  expect(svg).toMatch(/width="800"[^>]*height="400"/)
}).withOptions({ maxRuns: 40 }))

propTest("a star chart can be a PNG", property(totals, async (weekly) => {
  vi.stubEnv("NODE_ENV", "production")
  stubStars(weekly)
  expect(await pngSize(await get(`/chart/stars/acme/png${run++}.png`))).toEqual([800, 400])
}).withOptions({ maxRuns: 3 }))

propTest("a history that can't be loaded is an error, not a drawing of nothing", property(gen.constantFrom(404, 500), async (status) => {
  vi.stubGlobal("fetch", async () => new Response("{}", { status }))
  const res = await get(`/chart/stars/missing/none${run++}.json`)
  expect(res.status).toBe(404)
  expect((await res.json()).error).toContain("could not load stars")
}))

const numbers = gen.array(gen.oneOf(gen.int({ min: -1000, max: 1000 }), gen.int({ min: 0, max: 99 }).map((n) => n / 10)), { minLength: 1, maxLength: 20 })

propTest("numbers in the URL are charted as given, and anything else is left out", property(numbers, typedWord, gen.constantFrom("", ",x", ",,", ", "), async (values, title, junk) => {
  const query = new URLSearchParams({ values: values.join(",") + junk, title })
  const { points } = await (await get(`/chart/json.json?${query}`)).json()
  expect(points.map((p: { value: number }) => p.value)).toEqual(values.map((v) => v + 0))
  expect(await getSvg(`/chart/json.svg?${query}`)).toContain(escapeXml(title))
}))

propTest("a path missing its subject explains itself", property(gen.constantFrom("/chart/github/issues", "/chart/npm", "/chart/json"), async (path) => {
  expect(await getSvg(`${path}.svg`)).toContain("usage:")
  expect((await get(`${path}.json`)).status).toBe(400)
}))

/** GitHub's GraphQL API, where every user has made `perMonth` commits a month since `createdAt`. */
function stubCommits(createdAt: string, perMonth: number) {
  let months = 0
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    expect([String(input), init?.method]).toEqual(["https://api.github.com/graphql", "POST"])
    const { query } = JSON.parse(String(init!.body)) as { query: string }
    const windows = [...query.matchAll(/(w\d+):\s*contributionsCollection/g)].map((match) => match[1])
    if (windows.length === 0) return Response.json({ data: { user: { createdAt } } })
    months += windows.length
    return Response.json({ data: { user: Object.fromEntries(windows.map((w) => [w, { totalCommitContributions: perMonth }])) } })
  })
  return () => months
}

const since = gen.tuple(gen.int({ min: 2015, max: 2024 }), gen.int({ min: 1, max: 12 })).map(([y, m]) => `${y}-${String(m).padStart(2, "0")}-01T00:00:00Z`)

propTest("commit history counts every month since the account began", property(since, gen.int({ min: 0, max: 50 }), async (createdAt, perMonth) => {
  const months = stubCommits(createdAt, perMonth)
  const login = `user${run++}`
  const json = await (await get(`/chart/github/commits/${login}.json`)).json()
  const values = json.points.map((p: { value: number }) => p.value)
  expect(json.login).toBe(login)
  expect(json.total).toBe(perMonth * months())
  expect([values[0], values.at(-1)]).toEqual([0, json.total])
  expect(values).toEqual([...values].sort((a, b) => a - b))
}).withOptions({ maxRuns: 30 }))

propTest("several people's commits share one chart", property(gen.int({ min: 1, max: 4 }), gen.bool(), async (people, align) => {
  stubCommits("2024-01-01T00:00:00Z", 5)
  const logins = Array.from({ length: people }, () => `user${run++}`)
  const svg = await getSvg(`/chart/github/commits/${logins.join(",")}.svg?align=${align}`)
  for (const login of logins) expect(svg).toContain(login)
  if (people > 1) {
    expect(svg).toContain(align ? "Commits since account creation" : "Commit history")
  } else {
    expect(svg).toContain("commits")
    expect(svg.includes("aligned")).toBe(align)
  }
}).withOptions({ maxRuns: 15 }))
