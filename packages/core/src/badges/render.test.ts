/**
 * shieldcn
 * badges/render.test
 *
 * Badge text from outside is capped before it is drawn, and a badge without a
 * background has to be readable on the page behind it.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect } from "vitest"
import { hex, mode, validSvg } from "../test-route"
import { renderBadge, sanitizeBadgeText } from "./render"

propTest("text is kept whole up to 256 characters, then cut", property(gen.string({ maxLength: 40, charset: "ascii_printable" }), gen.int({ min: 1, max: 300 }), (s, times) => {
  const text = s.repeat(times)
  const shown = sanitizeBadgeText(text)
  expect(shown).toBe(text.length <= 256 ? text : `${text.slice(0, 255)}…`)
}).example(["a", 256]).example(["a", 257]))

propTest("a value that isn't text never shows as undefined", property(gen.oneOf<unknown>([gen.int({ min: -99, max: 99 }), gen.bool(), gen.constantFrom(null, undefined)]), (value) => {
  expect(sanitizeBadgeText(value)).toBe(value == null ? "" : String(value))
}))

function contrast(a: string, b: string): number {
  const light = (color: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

propTest("a transparent badge is readable on its page, whatever its accent", property(
  gen.constantFrom<"outline" | "ghost">("outline", "ghost"), mode, gen.option(hex, { nil: null }),
  async (style, m, accent) => {
    const color = `#${accent ?? "facc15"}`
    const svg = validSvg(await renderBadge({
      label: "license", value: "MIT", style, size: "sm", mode: m, hasThemeOverride: accent !== null,
      colors: { labelBg: color, labelFg: "#ffffff", valueBg: color, valueFg: "#18181b", border: color },
    }))
    const fills = new Set([...svg.matchAll(/fill="(#[0-9a-f]{6})"/gi)].map((match) => match[1].toLowerCase()))
    const ink = m === "light" ? "#18181b" : "#fafafa"

    expect(fills, "the label uses the mode's own ink").toContain(ink)
    fills.delete(ink)
    if (accent === null) expect([...fills], "no accent, no other color").toEqual([])
    if (m === "light") for (const fill of fills) expect(contrast(fill, "#ffffff"), fill).toBeGreaterThanOrEqual(4.5)
  },
).withOptions({ maxRuns: 40 }).example(["outline", "light", "facc15"]).example(["ghost", "light", "ffffff"]))
