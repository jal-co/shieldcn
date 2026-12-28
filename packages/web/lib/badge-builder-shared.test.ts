/**
 * shieldcn
 * lib/badge-builder-shared.test
 *
 * A badge URL has to say everything the builder's state says, and nothing that
 * is already the default.
 */

import { expect } from "vitest"
import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import {
  BUILDER_DEFAULTS,
  FONTS,
  MODES,
  SIZES,
  THEMES,
  VARIANTS,
  buildBadgePath,
  buildBadgeUrl,
  type BuilderState,
} from "./badge-builder-shared"

const BASE = "https://shieldcn.dev"
const text = gen.string({ maxLength: 8, charset: "unicode" })

const TEXT_PARAMS = [
  "logo", "logoColor", "label", "color", "labelColor", "valueColor",
  "labelTextColor", "labelOpacity", "gradient",
] as const satisfies (keyof BuilderState)[]

const state: ReturnType<typeof gen.constant<BuilderState>> = gen
  .tuple(
    gen.record({
      path: gen.constantFrom("/npm/react", "npm/react.svg", " /npm/react.png "),
      format: gen.constantFrom("svg", "png"),
      variant: gen.constantFrom(...VARIANTS),
      size: gen.constantFrom(...SIZES),
      theme: gen.constantFrom(...THEMES),
      mode: gen.constantFrom(...MODES),
      font: gen.constantFrom(...FONTS),
      split: gen.bool(),
      brand: gen.constantFrom("", "acme", "  acme  ", "   "),
    }),
    gen.array(text, { minLength: TEXT_PARAMS.length, maxLength: TEXT_PARAMS.length }),
  )
  .map(([choices, texts]) => ({
    ...BUILDER_DEFAULTS,
    ...choices,
    ...Object.fromEntries(TEXT_PARAMS.map((key, i) => [key, texts[i]])),
  }))

propTest(
  "a badge URL carries exactly the settings that differ from the defaults",
  property(state, (s) => {
    const url = new URL(buildBadgeUrl(s, BASE))
    expect(url.pathname).toBe(`/npm/react.${s.format}`)

    const expected: Record<string, string> = {}
    for (const key of ["variant", "size", "theme", "mode", "font"] as const) {
      if (s[key] && s[key] !== BUILDER_DEFAULTS[key]) expected[key] = s[key]
    }
    for (const key of TEXT_PARAMS) if (s[key]) expected[key] = s[key]
    if (s.split) expected.split = "true"
    if (s.brand.trim()) expected.brand = s.brand.trim()
    expect(Object.fromEntries(url.searchParams)).toEqual(expected)
  }),
)

propTest(
  "the submitted path is the badge URL without its origin",
  property(state, (s) => {
    expect(BASE + buildBadgePath(s)).toBe(buildBadgeUrl(s, BASE))
  }),
)

propTest(
  "a blank path has no URL",
  property(state, gen.constantFrom("", " ", "\n"), (s, path) => {
    expect(buildBadgeUrl({ ...s, path }, BASE)).toBe("")
  }),
)
