/**
 * shieldcn
 * token-pool.test
 *
 * Which key donated tokens are encrypted with. The pool itself is tested on a
 * real Postgres in token-pool.tear.ts.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterEach, expect, vi } from "vitest"
import { decryptToken, encryptToken } from "./token-pool"

afterEach(() => vi.unstubAllEnvs())

const text = gen.string({ minLength: 1, maxLength: 40, charset: "unicode" })
// Few enough that two setups often share a key.
const secret = gen.constantFrom("key-a", "key-b", undefined)
const keys = gen.record({ TOKEN_ENCRYPTION_KEY: secret, GITHUB_OAUTH_CLIENT_SECRET: secret, GITHUB_TOKEN: secret })
type Keys = Record<"TOKEN_ENCRYPTION_KEY" | "GITHUB_OAUTH_CLIENT_SECRET" | "GITHUB_TOKEN", string | undefined>

function setKeys(all: Keys, env: string) {
  for (const [name, value] of Object.entries({ ...all, NODE_ENV: env })) vi.stubEnv(name, value)
}
const configured = (all: Keys) => all.TOKEN_ENCRYPTION_KEY ?? all.GITHUB_OAUTH_CLIENT_SECRET

propTest("a token comes back as it was, and is never stored readable or the same twice", property(text, keys, (token, all) => {
  setKeys(all, "test")
  const stored = encryptToken(token)
  expect(stored).toMatch(/^[0-9a-f]{32}:[0-9a-f]+$/)
  expect(encryptToken(token)).not.toBe(stored)
  expect(decryptToken(stored)).toBe(token)
}))

propTest("a stored token opens with the key that locked it and no other", property(text, keys, keys, (token, before, after) => {
  setKeys(before, "test")
  const stored = encryptToken(token)
  setKeys(after, "test")
  const keyOf = (all: Keys) => configured(all) ?? all.GITHUB_TOKEN ?? "shieldcn-dev-key"
  let opened: string | null = null
  try {
    opened = decryptToken(stored)
  } catch {}
  if (keyOf(before) === keyOf(after)) expect(opened).toBe(token)
  else expect(opened).not.toBe(token)
}))

propTest("production refuses to store a token without a configured key", property(text, keys, (token, all) => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  setKeys(all, "production")
  if (configured(all)) expect(decryptToken(encryptToken(token))).toBe(token)
  else expect(() => encryptToken(token)).toThrow(/encryption key is not configured/i)
}))
