/**
 * @shieldcn/core
 * src/brands.test.ts
 *
 * Which slugs a brand may claim, and how its style mixes with a badge's own
 * query params. Neither touches the database.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect } from "vitest"
import { applyBrandToParams, isValidBrandSlug, RESERVED_BRAND_SLUGS, type BrandConfig } from "./brands"

const alnum = "abcdefghijklmnopqrstuvwxyz0123456789"
const slug = gen.tuple(
  gen.stringOf(gen.constantFrom(...alnum), { minLength: 1, maxLength: 1 }),
  gen.stringOf(gen.constantFrom(...alnum, "-"), { maxLength: 38 }),
  gen.stringOf(gen.constantFrom(...alnum), { minLength: 1, maxLength: 1 }),
).map((parts) => parts.join(""))

propTest("a slug is lowercase letters, digits and inner hyphens, up to 40 characters", property(slug, (s, cx) => {
  cx.assume(!RESERVED_BRAND_SLUGS.has(s))
  expect(isValidBrandSlug(s)).toBe(true)
  for (const bad of [`-${s}`, `${s}-`, `${s}A`, `${s} `, `${s}/x`, `${s}\n`, s.padEnd(41, "a")]) {
    expect(isValidBrandSlug(bad), JSON.stringify(bad)).toBe(false)
  }
}).example(["acme--corp"]))

propTest("names the site uses itself can't be claimed", property(gen.constantFrom(...RESERVED_BRAND_SLUGS), (s) => {
  expect(isValidBrandSlug(s)).toBe(false)
}))

const style = gen.record({
  theme: gen.option(gen.constantFrom("blue", "rose", ""), { nil: undefined }),
  variant: gen.option(gen.constantFrom("branded", "outline"), { nil: undefined }),
  font: gen.option(gen.constantFrom("geist", "inter"), { nil: undefined }),
})

propTest("a brand fills only the params the badge leaves out", property(style, style, (own, brand) => {
  const given = Object.entries<string | undefined>(own).filter((e): e is [string, string] => e[1] !== undefined)
  const params = new URLSearchParams(given)
  // SAFETY: the style is a brand's query params; only the three it sets are read.
  const merged = applyBrandToParams(params, brand as BrandConfig)
  for (const key of ["theme", "variant", "font"] as const) {
    expect(merged.get(key)).toBe(own[key] ?? brand[key] ?? null)
  }
  expect([...params], "the badge's own params are untouched").toEqual(given)
}))
