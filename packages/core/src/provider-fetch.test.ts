/**
 * shieldcn
 * provider-fetch.test
 *
 * Upstream JSON can change shape at any time. A field that isn't the expected
 * type has to read as missing, never as "[object Object]" or "NaN".
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect } from "vitest"
import { isRateLimitResponse, num, str } from "./provider-fetch"

const text = gen.string({ maxLength: 20, charset: "unicode" })
const finite = gen.oneOf(gen.int({ min: -1e9, max: 1e9 }), gen.int({ min: -1e6, max: 1e6 }).map((n) => n / 7))
const neither = gen.oneOf<unknown>([
  gen.constantFrom<unknown>(null, undefined, true, false, NaN, Infinity, -Infinity),
  gen.array(text, { maxLength: 3 }),
  gen.record({ count: finite, name: text }),
])

propTest("str and num keep their own type and drop everything else", property(text, finite, neither, (s, n, other) => {
  expect([str(s), num(s)]).toEqual([s, undefined])
  expect([str(n), num(n)]).toEqual([undefined, n])
  expect([str(other), num(other)]).toEqual([undefined, undefined])
}))

propTest("a 403 is a rate limit only when GitHub says so", property(
  gen.constantFrom(200, 401, 403, 404, 429, 500),
  gen.option(gen.int({ min: 0, max: 3 }), { nil: null }),
  gen.bool(),
  (status, remaining, retryAfter) => {
    const headers = new Headers()
    if (remaining !== null) headers.set("x-ratelimit-remaining", String(remaining))
    if (retryAfter) headers.set("retry-after", "30")
    expect(isRateLimitResponse(new Response(null, { status, headers }))).toBe(
      status === 429 || (status === 403 && (remaining === 0 || retryAfter)),
    )
  },
))
