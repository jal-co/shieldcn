/**
 * shieldcn
 * lib/brand-assets.test
 *
 * A single-ink logo is invisible on one of the two badge modes, so its ink is
 * flipped. Colored marks must come through untouched.
 */

import { expect } from "vitest"
import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { recolorSvgForOppositeMode } from "./brand-assets"

const DARK_INKS = ["#000000", "#000", "#111", "#0a0A0a", "black", "rgb(10, 10, 10)", "rgb(0,0,0)"]
const LIGHT_INKS = ["#ffffff", "#FFFFFF", "#fff", "#fafafa", "white", "rgb(250, 250, 250)"]
const COLORS = ["#e11d48", "#2563eb", "rgb(225, 29, 72)", "#16a34a"]

const dark = gen.constantFrom(...DARK_INKS)
const light = gen.constantFrom(...LIGHT_INKS)
const color = gen.constantFrom(...COLORS)
const prop = gen.constantFrom("fill", "stroke", "stop-color")
const drawing = (ink: typeof color) => gen.record({ prop, ink })

type Drawing = { prop: string; ink: string }
const draw = (drawings: Drawing[]) =>
  `<svg viewBox="0 0 24 24">${drawings.map((s) => `<path ${s.prop}="${s.ink}" d="M1 1"/>`).join("")}</svg>`

propTest(
  "ink that would vanish is flipped and every other color is kept",
  property(
    gen.array(gen.oneOf(drawing(dark), drawing(light), drawing(color), drawing(gen.constantFrom("none"))), { minLength: 1, maxLength: 5 }),
    gen.constantFrom("to-light", "to-dark"),
    (drawings, target) => {
      const [vanishing, flipped] = target === "to-light" ? [DARK_INKS, "#ffffff"] : [LIGHT_INKS, "#000000"]
      const affected = drawings.some((s) => vanishing.includes(s.ink))
      const expected = draw(drawings.map((s) => (vanishing.includes(s.ink) ? { ...s, ink: flipped } : s)))
      const inkless = drawings.every((s) => s.ink === "none")
      if (affected) expect(recolorSvgForOppositeMode(draw(drawings), target)).toBe(expected)
      else if (!inkless) expect(recolorSvgForOppositeMode(draw(drawings), target)).toBeNull()
    },
  ),
)

propTest(
  "inks in a style attribute are flipped too",
  property(dark, (ink) => {
    const out = recolorSvgForOppositeMode(`<svg><path style="fill:${ink};stroke:none"/></svg>`, "to-light")
    expect(out).toBe(`<svg><path style="fill: #ffffff;stroke:none"/></svg>`)
  }),
)

propTest(
  "a logo with no ink is black by default, so only the light version needs one",
  property(gen.array(gen.constantFrom("M1 1", "M2 2L3 3"), { minLength: 1, maxLength: 3 }), (paths) => {
    const body = ` viewBox="0 0 24 24">${paths.map((d) => `<path d="${d}"/>`).join("")}</svg>`
    expect(recolorSvgForOppositeMode(`<svg${body}`, "to-light")).toBe(`<svg fill="#ffffff"${body}`)
    expect(recolorSvgForOppositeMode(`<svg${body}`, "to-dark")).toBeNull()
  }),
)

propTest(
  "text that isn't an SVG is refused",
  property(gen.string({ maxLength: 20 }), gen.constantFrom("to-light", "to-dark"), (input, target) => {
    expect(recolorSvgForOppositeMode(input, target)).toBeNull()
  }),
)
