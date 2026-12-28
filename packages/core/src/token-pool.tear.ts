/**
 * shieldcn
 * token-pool.tear
 *
 * The pool of donated GitHub tokens on a real Postgres. A revoked token must
 * never be handed out again, and revoking one must not cost anyone else's.
 */

import { assert, choice, expect, host, test, type Choice } from "@anomaly/tear/mbt"
import type { Pool } from "pg"
import { openTestSchema } from "./test-postgres"

type TokenPool = typeof import("./token-pool")
type Act =
  | { op: "add" | "addLegacy"; user: string; token: string }
  | { op: "invalidate"; token: string }
  | { op: "remove"; user: string }
  | { op: "pick" }
interface App { pool: TokenPool; db: Pool }
type Snap = { rows: Record<string, boolean>; stats: { total: number; valid: number; invalid: number } }

const USERS = ["ana", "ben", "cy"]
const FALLBACK = "env-token"

let trial = 0

const tokens = host<App, Act, string | null, Snap>({
  async open() {
    process.env.TOKEN_ENCRYPTION_KEY = "test-key"
    process.env.GITHUB_TOKEN = FALLBACK
    const db = await openTestSchema("shieldcn_tear_tokens")
    await db.query("TRUNCATE github_tokens")
    const pool: TokenPool = await import(`./token-pool?trial=${trial++}`)
    return { db, pool }
  },
  async act({ pool, db }, a) {
    if (a.op === "pick") return (await pool.pickToken()) ?? null
    if (a.op === "add") await pool.addToken(a.user, a.token)
    if (a.op === "remove") await pool.removeToken(a.user)
    if (a.op === "invalidate") await pool.invalidateToken(a.token)
    if (a.op === "addLegacy") {
      // A row from before the token_hash column existed.
      await db.query(
        `INSERT INTO github_tokens (github_user, access_token) VALUES ($1, $2)`,
        [a.user, pool.encryptToken(a.token)],
      )
    }
    return null
  },
  async observe({ pool, db }) {
    const { rows } = await db.query("SELECT github_user, is_valid FROM github_tokens ORDER BY github_user")
    return { rows: Object.fromEntries(rows.map((r) => [r.github_user, r.is_valid])), stats: await pool.getPoolStats() }
  },
})

interface State {
  donated: Record<string, { token: string; valid: boolean }>
  /** The pool was changed through its own API, so the next pick has to reread it. */
  changed: boolean
}

export default test<Act, State, { tokens: typeof tokens }>({
  id: "token-pool",
  description: "a revoked token is never handed out again",
  maxSteps: 12,
  hosts: { tokens },
  state: () => ({ donated: {}, changed: true }),
  choices: (w): Choice<Act>[] => [
    choice<Act>({ op: "pick" }, 5),
    choice<Act>({ op: "invalidate", token: "never-donated" }),
    ...USERS.flatMap((user) => [
      choice<Act>({ op: "add", user, token: `t${w.step}` }, 2),
      ...(w.state.donated[user] ? [] : [choice<Act>({ op: "addLegacy", user, token: `t${w.step}` })]),
      choice<Act>({ op: "remove", user }),
      choice<Act>({ op: "invalidate", token: w.state.donated[user]?.token ?? "never-donated" }, 2),
    ]),
  ],
  act(w, a) {
    const { donated } = w.state
    if (a.op === "add" || a.op === "addLegacy") donated[a.user] = { token: a.token, valid: true }
    if (a.op === "remove") delete donated[a.user]
    if (a.op === "add" || a.op === "remove") w.state.changed = true
    if (a.op === "invalidate") {
      for (const d of Object.values(donated)) if (d.token === a.token) d.valid = false
    }
    w.hosts.tokens.send(a)
  },
  reply(w, sent, picked) {
    if (sent.action.op !== "pick") return
    const valid = Object.values(w.state.donated).filter((d) => d.valid).map((d) => d.token)
    assert(picked === FALLBACK || valid.some((token) => token === picked), "only a valid donated token is handed out", `${picked} isn't in the pool`)
    if (w.state.changed && valid.length > 0) assert(picked !== FALLBACK, "the pool is used while it has a token")
    w.state.changed = false
  },
  check(w) {
    const { donated } = w.state
    const valid = Object.values(donated).filter((d) => d.valid).length
    const total = Object.keys(donated).length
    const rows = Object.fromEntries(USERS.filter((u) => donated[u]).map((u) => [u, donated[u].valid]))
    expect(w.snapshots.tokens.rows, "each donor has one token, valid until revoked").toEqual(rows)
    expect(w.snapshots.tokens.stats, "the stats count the pool").toEqual({ total, valid, invalid: total - valid })
  },
})
