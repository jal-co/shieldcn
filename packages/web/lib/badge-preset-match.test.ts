/**
 * shieldcn
 * lib/badge-preset-match.test
 *
 * The reverse-matcher once treated the "+" in a Group template as a regex
 * quantifier, so values it reads back must be exactly the ones filled in.
 */

import { expect } from "vitest"
import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { BADGE_PRESETS, resolveTemplate, type BadgePreset } from "./badge-builder-shared"
import {
  PRESET_FILTERS,
  PRESET_GROUPS,
  PRESET_GROUP_NAMES,
  findMatchingPreset,
  getPresetDisplayLabel,
  getPresetService,
  presetMatchesSearch,
} from "./badge-preset-match"

const preset = gen.constantFrom<BadgePreset>(...BADGE_PRESETS)
const templatePreset = gen.constantFrom<BadgePreset>(...BADGE_PRESETS.filter((p) => p.customResolver !== "static"))

const segment = gen.stringOf(gen.constantFrom(..."abzAZ09-_"), { minLength: 1, maxLength: 6 })

/** A preset with a value for each of its params: a drawn one, or its default. */
const filledPreset = templatePreset.flatMap((p) =>
  gen
    .array(gen.option(segment), { minLength: p.params.length, maxLength: p.params.length })
    .map((drawn) => ({
      preset: p,
      values: Object.fromEntries(p.params.map((param, i) => [param.key, drawn[i] ?? param.default])),
    })),
)

propTest(
  "a path built from a preset matches back to a preset that builds the same path",
  property(filledPreset, gen.constantFrom("", "?variant=branded&theme=blue"), (filled, query) => {
    const path = resolveTemplate(filled.preset, filled.values)
    const match = findMatchingPreset(path + query, { skipStatic: true })
    expect(match).not.toBeNull()
    expect(BADGE_PRESETS[match!.idx]).toBe(match!.preset)
    expect(resolveTemplate(match!.preset, match!.values)).toBe(path)
    if (match!.preset === filled.preset) expect(match!.values).toEqual(filled.values)
  }).withOptions({ maxRuns: 300 }),
)

propTest(
  "every preset matches its own default path",
  property(preset, (p) => {
    const defaults = Object.fromEntries(p.params.map((param) => [param.key, param.default]))
    const match = findMatchingPreset(resolveTemplate(p, defaults))
    expect(match?.preset.template).toBe(p.template)
  }).withOptions({ maxRuns: 300 }),
)

propTest(
  "skipStatic never answers with the free-form custom badge",
  property(segment, segment, (label, value) => {
    const path = `/badge/${label}-${value}-green.svg`
    expect(findMatchingPreset(path)?.preset.customResolver).toBe("static")
    expect(findMatchingPreset(path, { skipStatic: true })).toBeNull()
  }),
)

propTest(
  "a path no template describes matches nothing",
  property(gen.array(segment, { minLength: 1, maxLength: 5 }), (segments) => {
    expect(findMatchingPreset(`/nonsense/${segments.join("/")}.svg`)).toBeNull()
  }),
)

propTest(
  "search finds a preset by any part of its text in any case, within the chosen service",
  property(
    preset,
    gen.constantFrom(...PRESET_FILTERS.map((f) => f.value)),
    gen.bool(),
    (p, filter, upper) => {
      const inService = filter === "all" || filter === getPresetService(p)
      const words = ["", p.label, p.group, p.template, getPresetService(p), ...(p.searchKeywords ?? [])]
      for (const word of words) {
        const query = ` ${upper ? word.toUpperCase() : word.toLowerCase()} `
        expect(presetMatchesSearch(p, query, filter)).toBe(inService)
      }
      expect(presetMatchesSearch(p, "zzz-not-a-real-token", filter)).toBe(false)
    },
  ),
)

propTest(
  "a display label leads with its service exactly once",
  property(gen.constantFrom("GitHub", "npm"), gen.constantFrom("stars", "Sponsors"), gen.bool(), (service, label, led) => {
    const p: BadgePreset = { label: led ? `${service} ${label}` : label, service, group: "x", template: "", params: [] }
    expect(getPresetDisplayLabel(p)).toBe(`${service} ${label}`)
  }),
)

propTest(
  "every preset is listed once in its group and reachable through a service filter",
  property(preset, (p) => {
    expect([...PRESET_GROUPS.values()].flat().filter((other) => other === p)).toHaveLength(1)
    expect(PRESET_GROUPS.get(p.group)).toContain(p)
    expect(PRESET_GROUP_NAMES.filter((name) => name === p.group)).toHaveLength(1)
    expect(PRESET_FILTERS.map((f) => f.value)).toContain(getPresetService(p))
    expect(PRESET_FILTERS[0]).toEqual({ value: "all", label: "All" })
  }),
)
