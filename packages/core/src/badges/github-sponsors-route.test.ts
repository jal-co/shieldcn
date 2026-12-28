/**
 * shieldcn
 * badges/github-sponsors-route.test
 *
 * /github/sponsors/{login}: the count badge, pink unless told otherwise.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterEach, expect, vi } from "vitest"
import { formatCount } from "../format"
import { get, getSvg } from "../test-route"
import { ALL_VARIANTS } from "./registry"

afterEach(() => vi.unstubAllGlobals())

const PINK = "#bf3989"
let run = 0

function stubSponsors(count: number) {
  vi.stubGlobal("fetch", async () => Response.json({ data: { repositoryOwner: { __typename: "User", sponsors: { totalCount: count } } } }))
  return `user${run++}`
}

propTest("the badge gives the count and links to the sponsors page", property(gen.int({ min: 0, max: 100_000 }), async (count) => {
  const login = stubSponsors(count)
  const res = await get(`/github/sponsors/${login}.json`)
  expect(res.status).toBe(200)
  expect(await res.json()).toMatchObject({ label: "Sponsors", value: formatCount(count), link: `https://github.com/sponsors/${login}` })
}))

propTest("it is GitHub's pink with white text, until another look is chosen", property(
  gen.option(gen.constantFrom(...ALL_VARIANTS.filter((v) => v !== "branded" && v !== "default")), { nil: null }),
  async (variant) => {
    const login = stubSponsors(42)
    const svg = (await getSvg(`/github/sponsors/${login}.svg${variant ? `?variant=${variant}` : ""}`)).toLowerCase()
    expect(svg.includes(PINK)).toBe(variant === null)
    if (variant) return
    expect(svg).toContain("#fff")
    expect(svg).not.toContain("#18181b")
    expect(svg).not.toContain("#dc2626")
  },
).withOptions({ maxRuns: 15 }))
