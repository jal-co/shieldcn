/**
 * shieldcn
 * cache.tear
 *
 * Last-known-good caching and provider backoff, over sequences of requests with
 * time passing between them. It keeps a badge from turning into "not found" on
 * an upstream failure, and a rate-limited provider from being called again.
 */

import { choice, env, expect, host, test, assert, type Choice } from "@anomaly/tear/mbt"

type Cache = typeof import("./cache")

const FRESH_S = 300
const STALE_S = 7 * 24 * 3600
const ERROR_S = 60
const HOUR_MS = 3600_000
const LONGEST_BACKOFF_MS = 300_000

type Outcome = "good" | "missing" | "throws" | "invalid" | 429 | 503
type Request = { op: "request"; key: "a" | "b"; upstream: Outcome }
type Act = { cache: Request } | { env: { kind: "advance"; by: { ms: number } } }

interface Badge { value: string; error?: boolean }
interface Reply { badge: Badge | null; called: boolean; stale: boolean; alerts: { reason: string; status: number | null }[] }
interface App { cache: Cache; served: number; alerts: Reply["alerts"] }

let trial = 0

const cacheHost = host<App, Request, Reply, null>({
  clock: "virtual",
  async open(ctx) {
    ctx.clock!.advanceMs(1) // lru-cache never expires an entry stored at time 0
    const cache: Cache = await import(`./cache?trial=${trial++}`)
    const app: App = { cache, served: 0, alerts: [] }
    cache.setProviderAlertCallback(({ reason, status }) => app.alerts.push({ reason, status: status ?? null }))
    return app
  },
  async act(app, { key, upstream }) {
    let called = false
    let stale = false
    app.alerts = []
    const badge = await app.cache.cachedFetchStale<Badge>(
      "test",
      key,
      async () => {
        called = true
        if (upstream === "good") return { value: `v${++app.served}` }
        if (upstream === "invalid") return { value: "invalid repository", error: true }
        if (upstream === "missing") return null
        if (upstream === "throws") throw new Error("network")
        throw new Response(null, { status: upstream })
      },
      FRESH_S,
      STALE_S,
      { isError: (b) => b.error === true, errorTtl: ERROR_S, onStale: () => { stale = true } },
    )
    return { badge, called, stale, alerts: app.alerts }
  },
  observe: () => null,
})

/** What each key was last given, and when: the facts a later reply has to agree with. */
interface State {
  now: number
  good: Record<string, { value: string; at: number }>
  verdictAt: Record<string, number>
  /** The last rate limit window, and how many the upstream caused in a row. */
  limited: { until: number; count: number } | null
  staleAlertAt: Record<string, number>
}

const OUTCOMES: Outcome[] = ["good", "missing", "throws", "invalid", 429, 503]

export default test<Act, State, { cache: typeof cacheHost }>({
  id: "cache",
  description: "a badge keeps its last good value while the upstream fails",
  maxSteps: 14,
  hosts: { cache: cacheHost },
  state: () => ({ now: 0, good: {}, verdictAt: {}, limited: null, staleAlertAt: {} }),
  choices: (): Choice<Act>[] => [
    ...OUTCOMES.map((upstream) => choice<Act>({ cache: { op: "request", key: "a", upstream } }, upstream === "good" ? 3 : 1)),
    choice<Act>({ cache: { op: "request", key: "b", upstream: "good" } }),
    choice<Act>({ cache: { op: "request", key: "b", upstream: "missing" } }),
    // SAFETY: this is the action env.advance builds.
    ...[16_000, 61_000, 301_000, 2 * HOUR_MS].map((ms) => choice<Act>(env.advance(ms) as Act)),
  ],
  act(w, a) {
    if ("cache" in a) w.hosts.cache.send(a.cache)
    else {
      w.state.now += a.env.by.ms
      w.env.advance(a.env.by.ms)
    }
  },
  reply(w, sent, raw) {
    const { key, upstream } = sent.action
    // SAFETY: the reply is what the host's act returned.
    const { badge, called, stale, alerts } = raw as Reply
    const s = w.state
    const good = s.good[key]
    const age = (at: number | undefined | null) => (at == null ? Infinity : s.now - at)
    const fresh = age(good?.at) < FRESH_S * 1000 || age(s.verdictAt[key]) < ERROR_S * 1000
    const backedOff = s.limited !== null && s.now < s.limited.until

    expect(called, "calls the upstream only when it has to").toEqual(!fresh && !backedOff)

    if (called && (upstream === "good" || upstream === "invalid")) {
      s.limited = null
      assert(badge !== null && !stale, "a fetched badge is served as fetched")
      if (upstream === "good") {
        s.good[key] = { value: badge!.value, at: s.now }
        delete s.verdictAt[key]
      } else {
        expect(badge!.error ?? false, "an error verdict reaches the caller").toEqual(true)
        s.verdictAt[key] = s.now
      }
      expect(alerts, "a success alerts nobody").toEqual([])
      return
    }
    if (fresh) {
      const verdict = age(s.verdictAt[key]) < ERROR_S * 1000
      expect(badge?.value ?? null, "a fresh badge is served from cache").toEqual(verdict ? "invalid repository" : good!.value)
      assert(!stale, "a fresh badge isn't stale")
      return
    }

    expect(badge?.value ?? null, "a failed request serves the last good badge").toEqual(good?.value ?? null)
    expect(stale, "the caller hears that it is stale").toEqual(good !== undefined)

    const limited = called && (upstream === 429 || upstream === 503)
    const expected: Reply["alerts"] = limited ? [{ reason: upstream === 503 ? "unavailable" : "rate_limit", status: upstream }] : []
    if (limited) {
      const sameOutage = s.limited !== null && s.now < s.limited.until + LONGEST_BACKOFF_MS
      const count = sameOutage ? s.limited!.count + 1 : 1
      s.limited = { count, until: s.now + Math.min(15_000 * 2 ** (count - 1), LONGEST_BACKOFF_MS) }
    }
    if (!good) expected.push({ reason: "badge_unavailable", status: null })
    else if (age(good.at) >= HOUR_MS && age(s.staleAlertAt[key]) >= HOUR_MS) {
      expected.push({ reason: "stale", status: null })
      s.staleAlertAt[key] = s.now
    }
    expect(alerts, "alerts once for each new problem").toEqual(expected)
  },
})
