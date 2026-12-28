/**
 * shieldcn
 * branded-brand-bridge.test
 *
 * A branded badge takes its color from the managed brand named after its
 * provider, so editing that brand restyles them all. Only branded badges do, and
 * a color in the URL still wins.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterEach, beforeEach, expect, vi } from "vitest"

const brand = vi.hoisted(() => ({ color: "", size: "" }))
vi.mock("./brands", async (original) => ({
  ...(await original<typeof import("./brands")>()),
  getBrand: async (slug: string) =>
    slug === "github" ? { id: 1, slug, ownerId: "test", name: "GitHub", config: { color: brand.color }, profile: {}, brandMd: null }
    : slug === "sized" ? { id: 2, slug, ownerId: "test", name: "Sized", config: { size: brand.size }, profile: {}, brandMd: null }
    : null,
  getBrandAsset: async () => null,
  getBrandFont: async () => null,
}))
vi.mock("./badge-stats", () => ({ recordBadgeStat: async () => {} }))

import { getSvg, hex } from "./test-route"

beforeEach(() => vi.stubGlobal("fetch", async () => Response.json({ stargazers_count: 5, full_name: "a/b" })))
afterEach(() => vi.unstubAllGlobals())

const variant = gen.constantFrom("branded", "default", "secondary", "outline", null)
const path = gen.constantFrom("/github/stars/a/b.svg", "/badge/build-passing.svg")

propTest("only a branded badge of the brand's provider takes its color", property(path, variant, hex, gen.option(hex, { nil: null }), async (p, v, brandColor, own, cx) => {
  // Near-black, near-white and gray colors are also the badges' own.
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(brandColor.slice(i, i + 2), 16))
  cx.assume(Math.max(r, g, b) - Math.min(r, g, b) > 60 && own !== brandColor)
  brand.color = brandColor
  const query = new URLSearchParams()
  if (v) query.set("variant", v)
  if (own) query.set("color", own)
  const svg = (await getSvg(`${p}?${query}`)).toLowerCase()

  const adopts = p.startsWith("/github") && v === "branded" && own === null
  expect(svg.includes(`fill="#${brandColor}"`)).toBe(adopts)
  if (own && v === "branded") expect(svg).toContain(`fill="#${own}"`)
}).withOptions({ maxRuns: 60 }))

const HEIGHTS = { xs: 24, sm: 32, md: 36, lg: 40 }
const size = gen.constantFrom("xs", "sm", "md", "lg")

propTest("a brand's size applies until the URL sets one, even the default", property(size, gen.option(size, { nil: null }), async (brandSize, own) => {
  brand.size = brandSize
  const svg = await getSvg(`/badge/a-b-blue.svg?brand=sized${own ? `&size=${own}` : ""}`)
  expect(svg).toMatch(new RegExp(`^<svg[^>]* height="${HEIGHTS[own ?? brandSize]}"`))
}).withOptions({ maxRuns: 30 }))
