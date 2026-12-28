/**
 * shieldcn CLI
 * src/migrate.test
 *
 * `shieldcn migrate` rewrites shields.io URLs inside a user's README.
 */

import { expect } from "vitest"
import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { SHIELDCN_BASE } from "./constants.js"
import { convertShieldsUrl, migrateAll, replaceShieldsUrls } from "./migrate.js"

const SHIELDS = "https://img.shields.io"

const name = gen.stringOf(gen.constantFrom(..."abcxyz019-"), { minLength: 1, maxLength: 8 })

/** shields.io path, the shieldcn path it becomes, its provider, and whether that provider has a brand color. */
const ROUTES: { from: string; to: string; provider: string; branded: boolean }[] = [
  { from: "npm/v/", to: "npm/", provider: "npm", branded: true },
  { from: "npm/dm/", to: "npm/dm/", provider: "npm", branded: true },
  { from: "npm/l/", to: "npm/license/", provider: "npm", branded: true },
  { from: "github/stars/owner/", to: "github/stars/owner/", provider: "github", branded: true },
  { from: "discord/", to: "discord/", provider: "discord", branded: true },
  { from: "pypi/v/", to: "pypi/", provider: "pypi", branded: true },
  { from: "crates/v/", to: "crates/", provider: "crates", branded: true },
  { from: "docker/pulls/library/", to: "docker/pulls/library/", provider: "docker", branded: true },
  { from: "twitter/follow/", to: "x/follow/", provider: "x", branded: true },
  { from: "x/follow/", to: "x/follow/", provider: "x", branded: true },
  { from: "some-unknown-provider/", to: "some-unknown-provider/", provider: "some-unknown-provider", branded: false },
]
const route = gen.constantFrom(...ROUTES)

const convert = (path: string, query: Record<string, string> = {}) => {
  const qs = new URLSearchParams(query).toString()
  const migration = convertShieldsUrl(`${SHIELDS}/${path}${qs ? `?${qs}` : ""}`)
  expect(migration).not.toBeNull()
  return { ...migration!, url: new URL(migration!.converted), params: new URL(migration!.converted).searchParams }
}

propTest(
  "each provider path maps to its shieldcn path, branded when it has a brand color",
  property(route, name, (r, id) => {
    const { provider, converted } = convert(r.from + id)
    expect(provider).toBe(r.provider)
    expect(converted).toBe(`${SHIELDCN_BASE}/${r.to}${id}.svg${r.branded ? "?variant=branded" : ""}`)
  }),
)

propTest(
  "a static badge keeps its content and its extension, or gets .svg",
  property(name, name, gen.constantFrom("", ".svg", ".png"), (label, message, ext) => {
    const path = `badge/${label}-${message}-green`
    expect(convert(path + ext).converted).toBe(`${SHIELDCN_BASE}/${path}${ext || ".svg"}`)
  }),
)

const STYLE_TO_VARIANT = {
  "flat-square": "secondary",
  flat: "secondary",
  "for-the-badge": "default",
  social: "ghost",
  plastic: "outline",
} as const

propTest(
  "an explicit style picks the variant, even for a branded provider",
  property(route, name, gen.constantFrom(...Object.entries(STYLE_TO_VARIANT)), (r, id, [style, variant]) => {
    expect(convert(r.from + id, { style }).params.get("variant")).toBe(variant)
  }),
)

const color = gen.stringOf(gen.constantFrom(..."0123456789abcdef"), { minLength: 6, maxLength: 6 })

propTest(
  "text, logo and colors survive, with colors losing only their leading #",
  property(gen.string({ minLength: 1, maxLength: 12, charset: "unicode" }), color, color, gen.bool(), (label, a, b, hash) => {
    const prefix = hash ? "#" : ""
    const { params } = convert("badge/a-b-green", {
      label,
      logo: "acme",
      color: prefix + a,
      labelColor: prefix + b,
      logoColor: prefix + a,
    })
    expect(Object.fromEntries(params)).toEqual({ label, logo: "acme", color: a, labelColor: b, logoColor: a })
  }),
)

propTest(
  "a branded badge drops logoColor, which its brand decides",
  property(route, name, color, (r, id, logoColor) => {
    const { params } = convert(r.from + id, { logoColor })
    expect(params.get("variant")).toBe(r.branded ? "branded" : null)
    expect(params.get("logoColor")).toBe(r.branded ? null : logoColor)
  }),
)

propTest(
  "a static badge is branded only when its logo is a known brand",
  property(gen.constantFrom(["npm", true], ["docker", true], ["not-a-brand", false], [undefined, false]), ([logo, branded]) => {
    const { params } = convert("badge/a-b-green", logo ? { logo } : {})
    expect(params.get("variant")).toBe(branded ? "branded" : null)
  }),
)

propTest(
  "anything that isn't a shields.io URL is left alone",
  property(
    gen.oneOf(
      gen.string({ maxLength: 30, charset: "unicode" }),
      name.map((id) => `https://example.com/badge/${id}`),
      name.map((id) => `https://img.shields.io.evil.dev/${id}`),
    ),
    (input) => expect(convertShieldsUrl(input)).toBeNull(),
  ).example([`${SHIELDS}/twitter/follow/`]),
)

const badgeUrl = gen.tuple(route, name).map(([r, id]) => `${SHIELDS}/${r.from}${id}`)
const embed = gen.constantFrom<(url: string) => string>(
  (url) => `![b](${url})`,
  (url) => `<img src="${url}">`,
  (url) => `plain ${url} text`,
)

propTest(
  "migrating a README converts every badge and changes nothing else",
  property(gen.array(gen.tuple(badgeUrl, embed), { maxLength: 6 }), (embeds, cx) => {
    const urls = embeds.map(([url]) => url)
    cx.assume(!urls.some((a) => urls.some((b) => a !== b && b.startsWith(a))))
    const readme = (rewrite: (url: string) => string) =>
      ["# Title", "[docs](https://example.com/foo)", ...embeds.map(([url, wrap]) => wrap(rewrite(url)))].join("\n")

    const migrations = migrateAll(readme((url) => url))
    expect(migrations.map((m) => m.original)).toEqual([...new Set(urls)])
    expect(replaceShieldsUrls(readme((url) => url), migrations)).toBe(
      readme((url) => convertShieldsUrl(url)!.converted),
    )
  }),
)

const migrateText = property(gen.array(badgeUrl, { maxLength: 1 }), (urls) => {
  const text = urls.join(" ")
  expect(replaceShieldsUrls(text, migrateAll(text))).toBe(
    urls.map((url) => convertShieldsUrl(url)!.converted).join(" "),
  )
})

propTest(
  "known bug: a URL that starts with another one is corrupted",
  migrateText.xfailExample([[`${SHIELDS}/npm/v/react`, `${SHIELDS}/npm/v/react-dom`]]),
)
