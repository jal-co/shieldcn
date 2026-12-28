/**
 * @shieldcn/engine
 * GET /api/auth/github/callback test
 *
 * The token pool may only hold zero-scope tokens that came from a login this
 * browser started. Each case draws a cookie, a query and GitHub's answers, and
 * the route must report the first thing that is wrong. `next/headers` and
 * `next/navigation` need a live Next.js request, so they are stood in for.
 */

import { afterAll, expect, vi } from "vitest"
import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"

const env = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  pool: [] as [string, string][],
  poolFails: false,
}))

class Redirect extends Error {
  constructor(readonly path: string) {
    super("NEXT_REDIRECT")
  }
}

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (env.cookies.has(name) ? { value: env.cookies.get(name)! } : undefined),
    delete: (name: string) => env.cookies.delete(name),
  }),
}))
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Redirect(path)
  },
}))
vi.mock("@shieldcn/core/token-pool", () => ({
  addToken: async (user: string, token: string) => {
    if (env.poolFails) throw new Error("db unreachable")
    env.pool.push([user, token])
  },
}))

const { GET } = await import("./route")

afterAll(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

/** Mostly `usual`, so a run often gets past the earlier checks to the later ones. */
const mostly = <const T>(usual: T, ...others: T[]) =>
  gen.frequency([[6, gen.constant(usual)], [1, gen.constantFrom(...others)]])

const attempt = gen.record({
  code: mostly<string | null>("c1", null, ""),
  cookie: mostly<string | null>("s1", null, "s2"),
  state: mostly<string | null>("s1", null, "", "s2"),
  configured: mostly(true, false),
  exchangeStatus: mostly(200, 401, 500),
  grant: mostly<Record<string, string>>(
    { access_token: "gho_xyz", scope: "" },
    { access_token: "gho_xyz" },
    { access_token: "gho_xyz", scope: "repo" },
    { access_token: "gho_xyz", scope: "read:user" },
    { error: "bad_verification_code" },
    {},
  ),
  userStatus: mostly(200, 401, 500),
  user: mostly<Record<string, string>>({ login: "octocat" }, {}),
  poolFails: mostly(false, true),
})
type Attempt = typeof attempt extends { draw: (source: never) => infer T } ? T : never

/** The first problem in the order a caller meets them, or null for a login that should succeed. */
function firstProblem(a: Attempt): [number, string] | null {
  if (!a.code) return [400, "no_code"]
  if (!a.state || a.state !== a.cookie) return [400, "invalid_state"]
  if (!a.configured) return [503, "not_configured"]
  if (a.exchangeStatus !== 200) return [502, "token_exchange_failed"]
  if (a.grant.error) return [400, a.grant.error]
  if (!a.grant.access_token) return [400, "no_token"]
  if (a.grant.scope) return [400, "scoped_token"]
  if (a.userStatus !== 200) return [502, "user_fetch_failed"]
  if (!a.user.login) return [400, "no_user"]
  if (a.poolFails) return [500, "db_store_failed"]
  return null
}

propTest(
  "the callback pools a token only for a valid zero-scope login, and names the first problem otherwise",
  property(attempt, async (a, cx) => {
    env.cookies.clear()
    env.pool.length = 0
    env.poolFails = a.poolFails
    if (a.cookie !== null) env.cookies.set("oauth_state", a.cookie)
    vi.stubEnv("GITHUB_OAUTH_CLIENT_ID", a.configured ? "client-id" : "")
    vi.stubEnv("GITHUB_OAUTH_CLIENT_SECRET", "client-secret")

    const requests: string[] = []
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      requests.push(url)
      if (url === "https://github.com/login/oauth/access_token") {
        expect(JSON.parse(String(init.body))).toEqual({
          client_id: "client-id",
          client_secret: "client-secret",
          code: a.code,
        })
        return Response.json(a.grant, { status: a.exchangeStatus })
      }
      expect(url).toBe("https://api.github.com/user")
      expect(new Headers(init.headers).get("authorization")).toBe("Bearer gho_xyz")
      return Response.json(a.user, { status: a.userStatus })
    })

    const url = new URL("https://engine.shieldcn.dev/api/auth/github/callback")
    if (a.code !== null) url.searchParams.set("code", a.code)
    if (a.state !== null) url.searchParams.set("state", a.state)

    const outcome = await GET(new Request(url)).catch((error: unknown) => error)
    const problem = firstProblem(a)
    cx.collect(problem?.[1] ?? "pooled")

    if (problem) {
      const [status, error] = problem
      expect(outcome).toBeInstanceOf(Response)
      const response = outcome as Response
      expect([response.status, await response.json()]).toEqual([status, { error }])
      expect(env.pool).toEqual([])
    } else {
      expect(outcome).toBeInstanceOf(Redirect)
      expect((outcome as Redirect).path).toBe("/")
      expect(env.pool).toEqual([["octocat", "gho_xyz"]])
    }

    // The state is single-use: once the callback has a code it is spent, valid or not.
    if (a.code) expect(env.cookies.has("oauth_state")).toBe(false)
    if (problem?.[1] === "no_code" || problem?.[1] === "invalid_state") expect(requests).toEqual([])
  })
    .withOptions({ maxRuns: 400 })
    .cover("pooled", 5)
    .cover("invalid_state", 5)
    .cover("scoped_token", 2)
    .cover("no_code", 0)
    .cover("not_configured", 0)
    .cover("token_exchange_failed", 0)
    .cover("bad_verification_code", 0)
    .cover("no_token", 0)
    .cover("user_fetch_failed", 0)
    .cover("no_user", 0)
    .cover("db_store_failed", 0),
)
