/**
 * shieldcn
 * providers/memo.tear
 *
 * Who may write a memo badge, on a real Postgres. A key belongs to the first
 * token that writes it until the badge expires, even when two tokens race.
 */

import { assert, choice, expect, host, test, type Choice } from "@anomaly/tear/mbt"
import type { Pool } from "pg"
import { openTestSchema } from "../test-postgres"
import { getMemoBadge, upsertMemoBadge } from "./memo"

type Token = "alice" | "bob"
type Act =
  | { op: "write"; key: string; tokens: Token[]; value: string }
  | { op: "expire"; key: string }
type Reply = { ok: boolean; error: string | null }[]
type Snap = Record<string, string | null>

const RACES: Token[][] = [["alice"], ["bob"], ["alice", "bob"], ["alice", "alice"]]
const KEYS = ["a", "b"]
/** Each writer in a race writes its own value, so the badge shows who won. */
const valueOf = (value: string, i: number) => `${value}.${i}`

const memo = host<Pool, Act, Reply, Snap>({
  async open() {
    const pool = await openTestSchema("shieldcn_tear_memo")
    await getMemoBadge("a") // the first call makes the table
    await pool.query("TRUNCATE memo_badges")
    return pool
  },
  async act(pool, a) {
    if (a.op === "expire") {
      await pool.query("UPDATE memo_badges SET expires_at = NOW() - INTERVAL '1 day' WHERE key = $1", [a.key])
      return []
    }
    const results = await Promise.all(
      a.tokens.map((token, i) => upsertMemoBadge(a.key, "builds", valueOf(a.value, i), "green", token)),
    )
    return results.map(({ ok, error }) => ({ ok, error: error ?? null }))
  },
  async observe() {
    const badges = await Promise.all(KEYS.map(getMemoBadge))
    return Object.fromEntries(KEYS.map((key, i) => [key, badges[i]?.value ?? null]))
  },
})

interface State {
  /** The token that owns each live badge. */
  owners: Record<string, Token>
  /** The values each live badge may show: more than one after its owner raced itself. */
  values: Record<string, string[]>
}

export default test<Act, State, { memo: typeof memo }>({
  id: "memo",
  description: "a memo badge has one owner until it expires",
  maxSteps: 8,
  hosts: { memo },
  state: () => ({ owners: {}, values: {} }),
  choices: (w): Choice<Act>[] =>
    KEYS.flatMap((key) => [
      ...RACES.map((tokens) =>
        choice<Act>({ op: "write", key, tokens, value: `v${w.step}` }, 2),
      ),
      choice<Act>({ op: "expire", key }),
    ]),
  act(w, a) {
    if (a.op === "expire") {
      delete w.state.owners[a.key]
      delete w.state.values[a.key]
    }
    w.hosts.memo.send(a)
  },
  reply(w, sent, raw) {
    const a = sent.action
    if (a.op === "expire") return
    const { owners, values } = w.state
    // SAFETY: the reply is what the host's act returned.
    const reply = raw as Reply
    const winners = a.tokens.filter((_, i) => reply[i].ok)
    assert(winners.length > 0 || !a.tokens.includes(owners[a.key]), "the owner can always write")
    assert(winners.length > 0 || owners[a.key] !== undefined, "a free key can be taken")
    assert(new Set(winners).size <= 1, "two tokens never both win a key")
    if (owners[a.key]) assert(winners.every((t) => t === owners[a.key]), "only the owner writes a live badge")
    for (const { ok, error } of reply) {
      expect(error, "a refusal says why and nothing more").toEqual(
        ok ? null : "Token mismatch. This badge was created with a different token.",
      )
    }
    if (winners.length === 0) return
    owners[a.key] = winners[0]
    values[a.key] = a.tokens.flatMap((_, i) => (reply[i].ok ? [valueOf(a.value, i)] : []))
  },
  check(w) {
    for (const [key, values] of Object.entries(w.state.values)) {
      assert(values.includes(w.snapshots.memo[key]!), "a live badge shows the last accepted write", `${key} shows ${w.snapshots.memo[key]}`)
    }
  },
})
