/**
 * shieldcn
 * brand-logo-mode.test
 *
 * A brand uploads one mark, and it has to read on light and dark badges. So the
 * mark is redrawn in the badge's own ink, and the color it was uploaded in must
 * never show.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect, vi } from "vitest"

const assets = vi.hoisted((): Record<string, string> => ({}))
vi.mock("./brands", async (original) => ({
  ...(await original<typeof import("./brands")>()),
  getBrand: async (slug: string) =>
    slug === "acme" ? { id: 1, slug, ownerId: "test", name: "Acme", config: {}, profile: {}, brandMd: null } : null,
  getBrandAsset: async (_slug: string, kind: string) =>
    assets[kind] ? { contentType: "image/svg+xml", data: Buffer.from(assets[kind]), fileName: null } : null,
  getBrandFont: async () => null,
}))
vi.mock("./badge-stats", () => ({ recordBadgeStat: async () => {} }))

import { getSvg, hex, mode } from "./test-route"

/** A square mark, so its path tells which mark was drawn. */
const mark = (inset: number, fill: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#${fill}" d="M${inset} ${inset}h${24 - 2 * inset}v${24 - 2 * inset}H${inset}z"/></svg>`
const drawn = (inset: number) => new RegExp(`d="M${inset} ${inset}(H${24 - inset}V${24 - inset}|h${24 - 2 * inset}v${24 - 2 * inset})H${inset}z"`, "i")

const page = gen.constantFrom("/badge/build-passing.svg?brand=acme", "/header/minimal.svg?title=Hi&brand=acme")

propTest("a mark looks the same whatever color it was uploaded in", property(page, mode, hex, hex, async (path, m, one, other) => {
  assets.mark = mark(2, one)
  const first = await getSvg(`${path}&logo=brand&mode=${m}`)
  assets.mark = mark(2, other)
  expect(await getSvg(`${path}&logo=brand&mode=${m}`)).toBe(first)
  expect(first).toMatch(drawn(2))
}).withOptions({ maxRuns: 30 }).example(["/badge/build-passing.svg?brand=acme", "dark", "000000", "ffffff"]))

propTest("the badge picks the mark, and draws it for both modes", property(hex, hex, async (ink, altInk) => {
  Object.assign(assets, { mark: mark(2, ink), "mark-alt": mark(4, altInk) })
  const badge = "/badge/build-passing.svg?brand=acme"
  const dark = await getSvg(`${badge}&logo=brand`)
  expect(dark).toMatch(drawn(2))
  expect(await getSvg(badge), "the brand's mark is the default logo").toMatch(drawn(2))
  expect(await getSvg(`${badge}&logo=brand-alt`)).toMatch(drawn(4))
  const light = await getSvg(`${badge}&logo=brand&mode=light`)
  expect(light).toMatch(drawn(2))
  expect(light).not.toBe(dark)
}).withOptions({ maxRuns: 15 }))
