/**
 * shieldcn
 * badges/header-route.test
 *
 * /header/{preset}.svg, from the query string to the banner.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect } from "vitest"
import { escapeXml, get, getSvg, hex, mode, typedWord } from "../test-route"
import { HEADER_PRESET_NAMES } from "./header-backgrounds"

const path = gen.constantFrom("/header", ...HEADER_PRESET_NAMES.map((name) => `/header/${name}`))
const SIZES = { banner: [750, 260], wide: [1280, 400], social: [1280, 640], square: [640, 640] }

propTest("a header shows its text, and describes itself as JSON", property(path, typedWord, typedWord, mode, gen.constantFrom("left", "center"), async (base, title, subtitle, m, align) => {
  const query = new URLSearchParams({ title, subtitle, mode: m, align })
  const svg = await getSvg(`${base}.svg?${query}`)
  expect(svg).toContain(escapeXml(title))
  expect(svg).toContain(escapeXml(subtitle))
  expect(svg).toContain(`text-anchor="${align === "left" ? "start" : "middle"}"`)
  expect(svg).toContain(m === "light" ? "#18181b" : "#fafafa")

  const json = await (await get(`${base}.json?${query}`)).json()
  expect(json).toMatchObject({ type: "header", title, subtitle, width: 750 })
  if (base !== "/header") expect(json.preset).toBe(base.split("/")[2])
}))

const dimension = gen.option(gen.int({ min: -50, max: 5000 }), { nil: undefined })

propTest("a header is the size asked for, within limits", property(gen.constantFrom(...Object.keys(SIZES) as (keyof typeof SIZES)[]), dimension, dimension, async (size, width, height) => {
  const query = new URLSearchParams({ size })
  if (width !== undefined) query.set("width", String(width))
  if (height !== undefined) query.set("height", String(height))
  const svg = await getSvg(`/header.svg?${query}`)
  const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
  expect(svg).toContain(`width="${clamp(width ?? SIZES[size][0], 240, 2400)}"`)
  expect(svg).toContain(`height="${clamp(height ?? SIZES[size][1], 100, 1600)}"`)
}))

propTest("colors and logos given in the URL are used", property(hex, hex, gen.constantFrom("react", "github", "lu:Check"), async (a, b, logo) => {
  const gradient = await getSvg(`/header.svg?title=G&gradient=${a},${b},90`)
  expect(gradient).toContain(`#${a}`)
  expect(gradient).toContain(`#${b}`)
  expect(await getSvg(`/header.svg?title=L&logo=${logo}&logoColor=${a}`)).toMatch(new RegExp(`<g transform=.*#${a}`, "s"))
  expect(await getSvg(`/header.svg?title=T&bg=transparent`)).not.toMatch(/<rect x="0" y="0" width="750" height="260" fill="#/)
  expect(await getSvg(`/header/glow.svg?title=B&theme=blue`)).toContain("radialGradient")
}).withOptions({ maxRuns: 30 }))
