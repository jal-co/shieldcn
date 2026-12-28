/**
 * shieldcn
 * rate-limit.tear
 *
 * The limiter on public write endpoints, in its three setups: in memory, on
 * Redis, and on a Redis that is down.
 */

import { choice, env, expect, host, test, type Choice } from "@anomaly/tear/mbt"
import { startUpstash, UPSTASH_ENV } from "./test-upstash"

type Limiter = typeof import("./rate-limit")
type Call = { bucket: string; client: string }
type Act = { limiter: Call } | { env: { kind: "advance"; by: { ms: number } } }
type Reply = { allowed: boolean; remaining: number; resetMs: number }

const MAX = 2
const WINDOW_MS = 1000
const SETUPS = ["memory", "redis", "redis down"] as const

let trial = 0

const limiterHost = host<Limiter, Call, Reply, null>({
  clock: "virtual",
  async open(ctx) {
    const setup = SETUPS[Number(ctx.seed % 3n)]
    startUpstash({ down: setup === "redis down" })
    for (const key of Object.keys(UPSTASH_ENV)) delete process.env[key]
    if (setup !== "memory") Object.assign(process.env, UPSTASH_ENV)
    const limiter: Limiter = await import(`./rate-limit?trial=${trial++}`)
    return limiter
  },
  act: (limiter, { bucket, client }) => limiter.checkRateLimit(bucket, client, { max: MAX, windowMs: WINDOW_MS }),
  observe: () => null,
})

interface State {
  now: number
  /** Each budget's current window: when it ends, and the calls made in it. */
  windows: Record<string, { endsAt: number; calls: number }>
}

export default test<Act, State, { limiter: typeof limiterHost }>({
  id: "rate-limit",
  description: "each client gets its own budget per window",
  maxSteps: 14,
  hosts: { limiter: limiterHost },
  state: () => ({ now: 0, windows: {} }),
  choices: (): Choice<Act>[] => [
    choice<Act>({ limiter: { bucket: "memo", client: "1.1.1.1" } }, 4),
    choice<Act>({ limiter: { bucket: "memo", client: "2.2.2.2" } }, 2),
    choice<Act>({ limiter: { bucket: "gen", client: "1.1.1.1" } }, 2),
    // SAFETY: this is the action env.advance builds.
    ...[1, 400, WINDOW_MS].map((ms) => choice<Act>(env.advance(ms) as Act)),
  ],
  act(w, a) {
    if ("limiter" in a) w.hosts.limiter.send(a.limiter)
    else {
      w.state.now += a.env.by.ms
      w.env.advance(a.env.by.ms)
    }
  },
  reply(w, sent, raw) {
    const { bucket, client } = sent.action
    // SAFETY: the reply is what the host's act returned.
    const { allowed, remaining, resetMs } = raw as Reply
    const { now, windows } = w.state
    const key = `${bucket}:${client}`
    const open = windows[key] && now < windows[key].endsAt ? windows[key] : { endsAt: now + resetMs, calls: 0 }
    open.calls++
    windows[key] = open

    expect(allowed, "the budget is the first calls of a window").toEqual(open.calls <= MAX)
    expect(remaining, "remaining counts down and denied calls count too").toEqual(Math.max(0, MAX - open.calls))
    expect(resetMs, "a window's end doesn't move").toEqual(open.endsAt - now)
    expect(resetMs > 0 && resetMs <= WINDOW_MS, "a window is no longer than asked").toEqual(true)
  },
})
