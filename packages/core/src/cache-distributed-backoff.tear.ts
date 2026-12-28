/**
 * shieldcn
 * cache-distributed-backoff.tear
 *
 * Two server instances calling the same provider. With Redis, a rate limit seen
 * by one protects both and alerts once; without it, each looks after itself.
 */

import { assert, choice, env, expect, host, test, type Choice } from "@anomaly/tear/mbt"
import { startUpstash, UPSTASH_ENV } from "./test-upstash"

type Cache = typeof import("./cache")
type Instance = "a" | "b"
type Call = { op: "limited" | "recovered" | "check"; on: Instance }
type Act = { servers: Call } | { env: { kind: "advance"; by: { ms: number } } }
interface Reply { backedOff: boolean; alerts: number }
interface App { instances: Record<Instance, Cache>; alerts: number }

const PROVIDER = "test"
const FIRST_MS = 15_000
const LONGEST_MS = 300_000

/** Half the trials run without Redis. */
const isShared = (seed: bigint) => seed % 2n === 0n

let trial = 0

const servers = host<App, Call, Reply, null>({
  clock: "virtual",
  async open(ctx) {
    ctx.clock!.advanceMs(1)
    startUpstash()
    for (const key of Object.keys(UPSTASH_ENV)) delete process.env[key]
    if (isShared(ctx.seed)) Object.assign(process.env, UPSTASH_ENV)
    const id = trial++
    const app: App = {
      alerts: 0,
      instances: {
        a: await import(`./cache?server=a${id}`),
        b: await import(`./cache?server=b${id}`),
      },
    }
    for (const cache of Object.values(app.instances)) cache.setProviderAlertCallback(() => app.alerts++)
    return app
  },
  async act(app, { op, on }) {
    const cache = app.instances[on]
    app.alerts = 0
    if (op === "limited") await cache.recordBackoff(PROVIDER, 429)
    if (op === "recovered") await cache.clearBackoff(PROVIDER)
    const { alerts } = app
    // Asking makes this instance remember the shared window, so only "check" asks.
    return { alerts, backedOff: op === "check" ? await cache.isBackedOff(PROVIDER) : op === "limited" }
  },
  observe: () => null,
})

interface State {
  now: number
  /** The rate limits since the last recovery, oldest first. */
  limits: { at: number; on: Instance }[]
  /** When either instance was last limited, recovery or not. */
  lastLimitAt: number | null
}

export default test<Act, State, { servers: typeof servers }>({
  id: "distributed-backoff",
  description: "one instance's rate limit protects the others",
  maxSteps: 10,
  hosts: { servers },
  state: () => ({ now: 0, limits: [], lastLimitAt: null }),
  choices: (): Choice<Act>[] => [
    ...(["a", "b"] as const).flatMap((on) => [
      choice<Act>({ servers: { op: "check", on } }, 2),
      choice<Act>({ servers: { op: "limited", on } }, 2),
      choice<Act>({ servers: { op: "recovered", on } }),
    ]),
    // SAFETY: this is the action env.advance builds.
    ...[5_000, 16_000, LONGEST_MS + 1000].map((ms) => choice<Act>(env.advance(ms) as Act)),
  ],
  act(w, a) {
    if ("servers" in a) w.hosts.servers.send(a.servers)
    else {
      w.state.now += a.env.by.ms
      w.env.advance(a.env.by.ms)
    }
  },
  reply(w, sent, raw) {
    const { op, on } = sent.action
    // SAFETY: the reply is what the host's act returned.
    const { backedOff, alerts } = raw as Reply
    const s = w.state
    const known = s.limits.filter((l) => isShared(w.seed) || l.on === on)
    const last = known.at(-1)
    const sinceLast = last ? s.now - last.at : Infinity
    const quietForLongest = s.lastLimitAt === null || s.now - s.lastLimitAt > LONGEST_MS

    if (op === "limited") {
      if (sinceLast < FIRST_MS) expect(alerts, "one alert for one outage").toEqual(0)
      if (quietForLongest) expect(alerts, "a new outage alerts").toEqual(1)
      s.limits.push({ at: s.now, on })
      s.lastLimitAt = s.now
      return
    }
    expect(alerts, "only a rate limit alerts").toEqual(0)
    if (op === "recovered") {
      s.limits = isShared(w.seed) ? [] : s.limits.filter((l) => l.on !== on)
      return
    }
    if (sinceLast < FIRST_MS) assert(backedOff, "a rate-limited provider is left alone")
    if (quietForLongest) assert(!backedOff, "no backoff outlasts the longest window")
    if (!isShared(w.seed) && !last) assert(!backedOff, "without Redis an instance knows only its own limits")
    const previous = known.at(-2)
    const sameOutage = previous !== undefined && last!.at - previous.at <= LONGEST_MS
    if (sameOutage && sinceLast < 2 * FIRST_MS) assert(backedOff, "a second failure in a row waits longer")
    if (!isShared(w.seed) && known.length === 1 && sinceLast >= FIRST_MS) assert(!backedOff, "a first failure waits the shortest")
  },
})
