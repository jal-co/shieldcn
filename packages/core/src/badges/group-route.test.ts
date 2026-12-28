/**
 * shieldcn
 * badges/group-route.test
 *
 * /group/{badge}+{badge}. Each badge can cost an upstream request, so a group
 * has a limit. Static badges keep these tests off the network.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect } from "vitest"
import { get, getSvg } from "../test-route"
import { ALL_VARIANTS } from "./registry"

const badge = gen.tuple(gen.int({ min: 0, max: 99 }), gen.int({ min: 0, max: 99 })).map(([a, b]) => ({ label: `label${a}`, value: `value${b}` }))
type Badge = { label: string; value: string }
const pathOf = (badges: Badge[]) => `/group/${badges.map((b) => `badge/${b.label}-${b.value}-blue`).join("+")}`

propTest("a group is its badges in order, ten at most", property(gen.array(badge, { minLength: 1, maxLength: 14 }), async (badges) => {
  const res = await get(`${pathOf(badges)}.json`)
  if (badges.length <= 10) {
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject(badges)
  } else {
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/too many badges/i)
  }
}).example([Array(10).fill({ label: "a", value: "b" })]).example([Array(11).fill({ label: "a", value: "b" })]))

propTest("a group over the limit is still an image, cached briefly", property(gen.array(badge, { minLength: 8, maxLength: 13 }), async (badges) => {
  const path = `${pathOf(badges)}.svg`
  await getSvg(path)
  expect((await get(path)).headers.get("Cache-Control")).toContain(badges.length <= 10 ? "max-age=3600" : "max-age=60")
}).withOptions({ maxRuns: 12 }))

propTest("an unknown style draws the default one", property(
  gen.array(badge, { minLength: 1, maxLength: 3 }), gen.stringOf(gen.constantFrom(..."abcxyz"), { minLength: 1, maxLength: 8 }),
  async (badges, style, cx) => {
    cx.assume(!(ALL_VARIANTS as readonly string[]).includes(style))
    const path = `${pathOf(badges)}.svg`
    expect(await getSvg(`${path}?style=${style}`)).toBe(await getSvg(path))
    expect(await getSvg(`${path}?style=outline`)).not.toBe(await getSvg(path))
  },
).withOptions({ maxRuns: 15 }))
