/**
 * shieldcn
 * rate-limit.test
 *
 * Whose budget a request uses. The budgets themselves are in rate-limit.tear.ts.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect } from "vitest"
import { getClientIdentifier } from "./rate-limit"

const ip = gen.oneOf<string>([
  gen.tuple(gen.int({ min: 0, max: 255 }), gen.int({ min: 0, max: 255 })).map(([a, b]) => `203.0.${a}.${b}`),
  gen.constantFrom("::1", "2001:db8::7"),
])
const space = gen.constantFrom("", " ", "  ")

propTest("a client is the first forwarded address, else the real one, else unknown", property(
  gen.option(gen.array(ip, { maxLength: 4 }), { nil: null }), gen.option(ip, { nil: null }), space,
  (forwarded, real, pad) => {
    const headers = new Headers()
    if (forwarded) headers.set("x-forwarded-for", forwarded.map((f) => pad + f + pad).join(","))
    if (real) headers.set("x-real-ip", pad + real + pad)
    expect(getClientIdentifier(new Request("https://x.dev", { headers }))).toBe(forwarded?.[0] ?? real ?? "unknown")
  },
))
