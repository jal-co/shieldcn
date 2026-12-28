/**
 * shieldcn
 * lib/context-dev.test.ts
 *
 * The mapping from a Context.dev brand to ours, and brand.md. Never calls the API.
 */

import { expect } from "vitest"
import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { brandProfileToMarkdown, normalizeBrand } from "./context-dev"

const word = gen.constantFrom("Airbnb", "Belong Anywhere", "Radical Red", "x")
const maybe = gen.option(word, { nil: undefined })
const url = gen.int({ min: 0, max: 9 }).map((n) => `https://cdn.test/${n}.png`)

const logo = gen.record({
  url: gen.option(url, { nil: undefined }),
  mode: gen.constantFrom(undefined, "light", "dark", "has_opaque_background"),
  type: gen.constantFrom(undefined, "icon", "logo"),
})
const rawBrand = gen.record({
  domain: maybe,
  title: maybe,
  description: maybe,
  slogan: maybe,
  colors: gen.array(gen.record({ hex: gen.constantFrom(undefined, "", "#fc3c5c", "#fb5c74"), name: maybe }), { maxLength: 4 }),
  logos: gen.array(logo, { maxLength: 5 }),
  socials: gen.array(gen.record({ type: maybe, url: gen.option(url, { nil: undefined }) }), { maxLength: 3 }),
  primary_language: maybe,
})

propTest(
  "text is kept, and entries missing a required field are dropped in order",
  property(rawBrand, (raw) => {
    const profile = normalizeBrand(raw)
    expect(profile).toMatchObject({
      domain: raw.domain,
      title: raw.title,
      description: raw.description,
      slogan: raw.slogan,
      primaryLanguage: raw.primary_language,
    })
    expect(profile.colors).toEqual(raw.colors.filter((c) => c.hex))
    expect(profile.socials).toEqual(raw.socials.filter((s) => s.type && s.url))
  }),
)

propTest(
  "each mode gets its own wordmark when there is one, before an icon",
  property(rawBrand, gen.constantFrom("light", "dark"), (raw, mode) => {
    const usable = raw.logos.filter((l) => l.url && l.mode === mode)
    const wordmarks = usable.filter((l) => l.type === "logo")
    const best = (wordmarks[0] ?? usable[0])?.url
    const profile = normalizeBrand(raw)
    const chosen = mode === "light" ? profile.lightLogoUrl : profile.darkLogoUrl
    if (best) expect(chosen).toBe(best)
    expect(profile.iconUrl).toBe(raw.logos.find((l) => l.url && l.type === "icon")?.url)
  }),
)

propTest(
  "a logo is never offered for dark backgrounds when it was made only for light ones",
  property(rawBrand, (raw) => {
    const onlyLight = raw.logos.map((l) => ({ ...l, mode: "light" as const }))
    expect(normalizeBrand({ ...raw, logos: onlyLight }).darkLogoUrl).toBeUndefined()
  }),
)

propTest(
  "a lone logo with a URL is used for light backgrounds whatever its kind",
  property(logo, url, (only, src) => {
    expect(normalizeBrand({ logos: [{ ...only, url: src }] }).lightLogoUrl).toBe(src)
  }),
)

propTest(
  "brand.md states every known fact and leaves no empty section",
  property(rawBrand, (raw) => {
    const profile = normalizeBrand(raw)
    const md = brandProfileToMarkdown(profile)
    expect(md.startsWith(`# ${profile.title ?? profile.domain ?? "Brand"}\n`)).toBe(true)
    expect(md).toMatch(/[^\n]\n$/)

    const lines = md.split("\n")
    if (profile.slogan) expect(lines).toContain(`> ${profile.slogan}`)
    if (profile.description) expect(lines).toContain(profile.description)
    if (profile.lightLogoUrl) expect(lines).toContain(`- **Light background:** ${profile.lightLogoUrl}`)
    if (profile.darkLogoUrl) expect(lines).toContain(`- **Dark background:** ${profile.darkLogoUrl}`)
    for (const c of profile.colors) expect(lines).toContain(`- \`${c.hex}\`${c.name ? ` — ${c.name}` : ""}`)
    for (const s of profile.socials) expect(lines).toContain(`- **${s.type}:** ${s.url}`)
    expect(lines.includes("## Palette")).toBe(profile.colors.length > 0)
    expect(lines.includes("## Socials")).toBe(profile.socials.length > 0)
  }),
)
