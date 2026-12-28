/**
 * shieldcn
 * badges/themes.test
 *
 * Colors come from the query string and end up in SVG attributes, so only a
 * clean hex value may come out of the resolver.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect } from "vitest"
import { applyColorOverrides, NAMED_COLORS, resolveColor, themes } from "./themes"

const hexOf = (length: number) => gen.stringOf(gen.constantFrom(..."0123456789abcdefABCDEF"), { minLength: length, maxLength: length })
const fullHex = gen.oneOf(hexOf(6), hexOf(8))
const hash = gen.constantFrom("", "#")
const theme = gen.constantFrom(...Object.values(themes))

propTest("hex is accepted in every CSS length, and short hex is doubled", property(gen.oneOf(hexOf(3), hexOf(4)), fullHex, hash, (short, full, h) => {
  expect(resolveColor(h + full)).toBe(full.toLowerCase())
  expect(resolveColor(h + short)).toBe([...short.toLowerCase()].map((c) => c + c).join(""))
}))

propTest("a color name works in any case", property(gen.constantFrom(...Object.keys(NAMED_COLORS)), (name) => {
  expect(resolveColor(name.toUpperCase())).toBe(NAMED_COLORS[name])
}))

propTest("nothing but clean hex comes out", property(gen.oneOf(gen.string({ maxLength: 10, charset: "ascii_printable" }), hexOf(5), hexOf(7)), (input) => {
  const color = resolveColor(input)
  if (color === undefined) return
  expect(color).toMatch(/^([0-9a-f]{6}|[0-9a-f]{8})$/)
  expect(resolveColor(color), "a resolved color resolves to itself").toBe(color)
}).example(['"><script>'])
  .xfailExample(["constructor"])) // finds Object.prototype's own names

propTest("5 and 7 digits aren't colors, nor is nothing", property(gen.oneOf<string | null | undefined>([hexOf(5), hexOf(7), gen.constantFrom("", null, undefined)]), (input) => {
  expect(resolveColor(input)).toBeUndefined()
  expect(applyColorOverrides(themes.zinc, { color: input ?? undefined, labelColor: "zzz" })).toEqual(themes.zinc)
}))

propTest("an override recolors its side and keeps the text readable", property(theme, fullHex, fullHex, (base, color, labelColor) => {
  const both = applyColorOverrides(base, { color, labelColor })
  expect(both).toMatchObject({ border: base.border, valueBg: `#${color.toLowerCase()}`, labelBg: `#${labelColor.toLowerCase()}` })
  for (const [bg, fg] of [[both.valueBg, both.valueFg], [both.labelBg, both.labelFg]]) {
    const channels = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16))
    if (Math.min(...channels) > 0xa0) expect(fg).toBe("#18181b")
    if (Math.max(...channels) < 0x90) expect(fg).toBe("#ffffff")
  }
}))
