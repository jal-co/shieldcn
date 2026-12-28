/**
 * shieldcn
 * providers/badge.test
 *
 * Static, flag and dynamic JSON badges. The static parser reads shields.io's
 * escaping straight from the URL, so what someone writes has to be what shows.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterEach, expect, vi } from "vitest"

vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "93.184.216.34", family: 4 }] }))

import { NAMED_COLORS } from "../badges/themes"
import { getDynamicJsonBadge, getFlagBadge, isKnownFlagCode, listFlagCodes, parseStaticBadgeContent } from "./badge"

afterEach(() => vi.unstubAllGlobals())

// "zz" keeps a word from being a color. Two separators in a row are ambiguous in shields.io's format too.
const word = gen.stringOf(gen.constantFrom(..."abcXYZ019.%/?é✓"), { maxLength: 6 }).map((s) => `zz${s}`)
const text = gen.tuple(word, gen.array(gen.tuple(gen.constantFrom("-", "_", " "), word), { maxLength: 2 }))
  .map(([first, rest]) => first + rest.flat().join(""))
const encode = (s: string) => encodeURIComponent(s.replaceAll("_", "__").replaceAll("-", "--").replaceAll(" ", "_"))

const color = gen.oneOf(
  gen.constantFrom(...Object.entries(NAMED_COLORS)),
  gen.stringOf(gen.constantFrom(..."0123456789abcdef"), { minLength: 6, maxLength: 6 }).map((hex): [string, string] => [hex, hex]),
  gen.stringOf(gen.constantFrom(..."0123456789abcdef"), { minLength: 3, maxLength: 3 })
    .map((hex): [string, string] => [hex, [...hex].map((c) => c + c).join("")]),
)

propTest("a static badge shows the text that was escaped into its URL", property(text, text, color, (label, value, [name, hex]) => {
  const [l, v] = [encode(label), encode(value)]
  expect(parseStaticBadgeContent(`${l}-${v}-${name}`)).toEqual({ label, value, color: hex })
  expect(parseStaticBadgeContent(`${v}-${name}`)).toEqual({ label: "", value, color: hex })
  expect(parseStaticBadgeContent(`${l}-${v}`)).toEqual({ label, value, color: undefined })
  expect(parseStaticBadgeContent(v)).toEqual({ label: "", value, color: undefined })
}))

propTest("single dashes left inside a message stay in it", property(
  gen.array(word.map(encode), { minLength: 2, maxLength: 5 }),
  color,
  (parts, [name, hex]) => {
    const [label, ...message] = parts.map(decodeURIComponent)
    const value = message.join("-")
    expect(parseStaticBadgeContent([...parts, name].join("-"))).toEqual({ label, value, color: hex })
    expect(parseStaticBadgeContent(parts.join("-"))).toEqual({ label, value, color: undefined })
  },
))

propTest("any text at all parses to a badge", property(gen.string({ maxLength: 30, charset: "ascii_printable" }), (content) => {
  const badge = parseStaticBadgeContent(content)
  expect([typeof badge.label, typeof badge.value]).toEqual(["string", "string"])
  expect(["string", "undefined"]).toContain(typeof badge.color)
}).example(["bad%-value-green"]).example([""])
  .xfailExample(["build-constructor"])) // resolveColor finds Object.prototype's own names

const code = gen.constantFrom(...listFlagCodes())

propTest("a flag code works in any case, with spaces around it", property(code, gen.bool(), async (c, lower) => {
  const typed = ` ${lower ? c.toLowerCase() : c} `
  expect(isKnownFlagCode(typed)).toBe(true)
  const badge = await getFlagBadge(typed)
  expect(badge).toMatchObject({ label: "built in", link: expect.stringMatching(new RegExp(`/${c}\\.svg$`)) })
  expect(badge!.color).toBeUndefined()
}).example(["US", true]))

propTest("an unknown place is still a readable badge, without a flag", property(
  gen.array(gen.stringOf(gen.constantFrom(..."abcdefgh"), { minLength: 4, maxLength: 8 }), { maxLength: 3 }),
  async (words) => {
    const place = words.join(" ")
    expect(isKnownFlagCode(place)).toBe(false)
    const value = words.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ")
    expect(await getFlagBadge(place)).toEqual(words.length ? { label: "built in", value, color: "red" } : null)
  },
))

let request = 0
/** Results are cached by query, so each run asks for a file of its own. */
const jsonParams = (query: string, extra: Record<string, string> = {}) =>
  new URLSearchParams({ url: `https://example.com/${request++}.json`, query, ...extra })

const affix = gen.constantFrom("", "v", "!", "%")
const found = gen.oneOf<unknown>([
  gen.string({ maxLength: 10, charset: "unicode" }), gen.int({ min: -99, max: 99 }), gen.bool(), gen.constant(null),
  gen.record({ a: gen.int({ min: 0, max: 9 }) }),
])

propTest("a dynamic badge shows the value its query finds", property(found, affix, affix, gen.constantFrom("", "ver"), async (value, prefix, suffix, label) => {
  vi.stubGlobal("fetch", async () => Response.json({ nested: { value } }))
  const shown = typeof value === "object" && value !== null ? JSON.stringify(value) : String(value)
  expect(await getDynamicJsonBadge(jsonParams("$.nested.value", { prefix, suffix, label }))).toEqual({
    label: label || "custom",
    value: `${prefix}${shown}${suffix}`,
  })
}))

propTest("a dynamic badge that can't be read says why in red", property(
  gen.constantFrom<[() => Promise<Response>, string]>(
    [async () => Response.json({ other: 1 }), "not found"],
    [async () => new Response("", { status: 404 }), "404"],
    [async () => new Response("", { status: 500 }), "500"],
    [async () => new Response("<html>"), "fetch failed"],
    [async () => { throw new Error("ECONNRESET") }, "fetch failed"],
  ),
  async ([respond, value]) => {
    vi.stubGlobal("fetch", respond)
    expect(await getDynamicJsonBadge(jsonParams("$.version"))).toMatchObject({ value, color: "red", error: true })
  },
))

propTest("a dynamic badge never calls a private address", property(
  gen.constantFrom("http://169.254.169.254/latest/meta-data", "http://localhost/", "http://10.0.0.1/"),
  async (url) => {
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    const badge = await getDynamicJsonBadge(new URLSearchParams({ url, query: "$.x" }))
    expect(badge).toEqual({ label: "error", value: "blocked url", color: "red", error: true })
    expect(fetch).not.toHaveBeenCalled()
    expect(await getDynamicJsonBadge(new URLSearchParams({ url }))).toBeNull()
  },
))
