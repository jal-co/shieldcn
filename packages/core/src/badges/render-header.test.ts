/**
 * shieldcn
 * badges/render-header.test
 *
 * Repository headers: every mix of preset, override and text has to give a
 * valid banner whose text can be read on its background.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect } from "vitest"
import { escapeXml, hex, mode, typedWord, validSvg } from "../test-route"
import { DEFAULT_HEADER_PRESET, HEADER_PRESET_NAMES, resolveHeaderBackground, type HeaderMode } from "./header-backgrounds"
import { renderHeader } from "./render-header"

type Background = Partial<Parameters<typeof resolveHeaderBackground>[0]>
const background = (opts: Background = {}) =>
  resolveHeaderBackground({ preset: null, mode: "dark", width: 1280, height: 400, radius: 24, theme: null, bg: null, gradient: null, pattern: null, glow: null, accent: null, ...opts })
const header = (over: Partial<Parameters<typeof renderHeader>[0]> = {}) =>
  validSvg(renderHeader({ title: "My Project", width: 1280, height: 400, mode: "dark", align: "center", radius: 24, background: background(), ...over }))

const preset = gen.constantFrom(...HEADER_PRESET_NAMES)
const maybe = <T,>(g: import("@anomaly/tear/pbt").Gen<T>) => gen.option(g, { nil: null })

propTest("every preset draws in both modes with ink that suits it", property(
  preset, mode, maybe(gen.constantFrom("dots", "grid", "none")), maybe(hex), maybe(gen.constantFrom("blue", "rose", "zinc")),
  (name, m, pattern, glow, theme) => {
    const bg = background({ preset: name, mode: m as HeaderMode, pattern, glow, theme })
    expect(bg.isLight).toBe(m === "light")
    expect(bg.layers.includes("<rect")).toBe(name !== "transparent" || bg.defs.includes("<pattern") || glow !== null)
    if (pattern) expect(bg.defs.includes("<pattern")).toBe(pattern !== "none")
    if (glow) expect(bg.defs).toContain("radialGradient")
    expect(header({ background: bg, mode: m })).toContain(m === "light" ? "#18181b" : "#fafafa")
  },
))

propTest("a solid background picks its ink by its own brightness, not the mode's", property(hex, mode, (color, m) => {
  const bg = background({ bg: color, mode: m })
  expect(bg.layers).toContain(`#${color}`)
  const channels = [0, 2, 4].map((i) => parseInt(color.slice(i, i + 2), 16))
  if (Math.min(...channels) > 0xb4) expect(bg.isLight).toBe(true)
  if (Math.max(...channels) < 0x60) expect(bg.isLight).toBe(false)
}))

propTest("a gradient uses the colors it was given", property(hex, hex, gen.int({ min: 0, max: 360 }), (a, b, angle) => {
  const { defs } = background({ gradient: `${a},${b},${angle}` })
  expect(defs).toContain("linearGradient")
  expect(defs).toContain(`#${a}`)
  expect(defs).toContain(`#${b}`)
}))

propTest("an unknown preset is the default one, and a theme changes the accent", property(typedWord, (word) => {
  expect(background({ preset: `no-${word}` })).toEqual(background({ preset: DEFAULT_HEADER_PRESET }))
  expect(background()).toEqual(background({ preset: DEFAULT_HEADER_PRESET }))
  expect(background({ theme: "blue" }).accent).not.toBe(background({ theme: "zinc" }).accent)
}))

propTest("text is shown as typed, on the side asked for", property(typedWord, typedWord, gen.constantFrom<"center" | "left">("center", "left"), gen.int({ min: 0, max: 120 }), gen.bool(), (title, subtitle, align, radius, watermark) => {
  const svg = header({ title, subtitle, align, radius, watermark })
  expect(svg).toContain(escapeXml(title))
  expect(svg).toContain(escapeXml(subtitle))
  expect(svg).toContain(`text-anchor="${align === "left" ? "start" : "middle"}"`)
  expect(svg).toContain(`rx="${radius}"`)
  expect(svg.includes("shieldcn.dev")).toBe(watermark && !title.includes("shieldcn.dev"))
}).example(["A & B", "<x>", "center", 0, false]))

propTest("a title too long for its banner is cut with an ellipsis", property(gen.int({ min: 1, max: 80 }), (words) => {
  const svg = header({ title: "word ".repeat(words).trim(), width: 600, height: 300 })
  if (words <= 2) expect(svg).not.toContain("…")
  if (words >= 40) expect(svg).toContain("…")
}))

propTest("a logo is drawn in its color, or embedded as it is", property(hex, (color) => {
  const icon = header({ logo: { icon: { viewBox: "0 0 24 24", path: "M0 0h24v24H0z" }, color } })
  expect(icon).toContain("M0 0h24v24H0z")
  expect(icon).toContain(`#${color}`)
  expect(header({ logo: { imageDataUri: "data:image/png;base64,AAAA" } })).toMatch(/<image[^>]*data:image\/png;base64,AAAA/)
}))
