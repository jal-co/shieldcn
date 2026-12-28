/**
 * shieldcn
 * lib/badge-output.test
 *
 * A theme-adaptive <picture> is only right for a badge whose colors follow the
 * reader's theme. A branded or custom-colored badge looks the same in both, so
 * its Markdown must stay a plain image.
 */

import { expect } from "vitest"
import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { formatBadgeOutput, isThemeAdaptiveBadgeUrl, withBadgeMode } from "./badge-output"

const LOCKING = ["color", "labelColor", "valueColor", "labelTextColor", "gradient"] as const

const badge = gen
  .record({
    origin: gen.constantFrom("https://shieldcn.dev", "http://localhost:3000", ""),
    path: gen.constantFrom("/npm/react.svg", "/badge/React.png"),
    variant: gen.constantFrom(undefined, "default", "secondary", "outline", "ghost", "branded", "destructive"),
    lock: gen.option(gen.constantFrom(...LOCKING)),
    mode: gen.option(gen.constantFrom("dark", "light")),
    label: gen.constantFrom("", "a&b", '"quoted"'),
  })
  .map((b) => {
    const params = new URLSearchParams()
    if (b.variant) params.set("variant", b.variant)
    if (b.lock) params.set(b.lock, "ff0000")
    if (b.mode) params.set("mode", b.mode)
    if (b.label) params.set("label", b.label)
    const followsTheme = b.variant !== "branded" && b.variant !== "destructive" && !b.lock
    return { ...b, followsTheme, url: `${b.origin}${b.path}${params.size ? `?${params}` : ""}` }
  })

const alt = gen.constantFrom("badge", "React", 'a "b" <c> & d', "[x]")
const link = gen.constantFrom(undefined, "", "https://example.com/?a=1&b=2")

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html").body

propTest(
  "a badge is theme-adaptive when its colors follow the theme and no mode is pinned",
  property(badge, gen.bool(), (b, ignoreMode) => {
    expect(isThemeAdaptiveBadgeUrl(b.url, { ignoreMode })).toBe(b.followsTheme && (ignoreMode || !b.mode))
  }),
)

propTest(
  "only a theme-adaptive badge exports as <picture>, dark source first and light as the fallback",
  property(badge, alt, link, gen.constantFrom("markdown", "html"), (b, altText, linkUrl, format) => {
    const output = formatBadgeOutput(b.url, format, {
      alt: altText,
      linkUrl,
      preferPicture: true,
      ignoreModeForPicture: true,
    })
    expect(output.includes("<picture")).toBe(b.followsTheme)
    if (!b.followsTheme) return

    const body = parse(output)
    expect(body.querySelector("source")!.getAttribute("srcset")).toBe(withBadgeMode(b.url, "dark"))
    expect(body.querySelector("source")!.media).toBe("(prefers-color-scheme: dark)")
    expect(body.querySelector("img")!.getAttribute("src")).toBe(withBadgeMode(b.url, "light"))
    expect(body.querySelector("img")!.alt).toBe(altText)
    expect(body.querySelector("a")?.getAttribute("href")).toBe(linkUrl || undefined)
  }),
)

propTest(
  "a plain export keeps the badge URL exactly as it was",
  property(badge, link, (b, linkUrl) => {
    const image = `![React](${b.url})`
    const opts = { alt: "React", linkUrl }
    expect(formatBadgeOutput(b.url, "markdown", opts)).toBe(linkUrl ? `[${image}](${linkUrl})` : image)
    expect(formatBadgeOutput(b.url, "url", opts)).toBe(b.url)

    const body = parse(formatBadgeOutput(b.url, "html", opts))
    expect(body.querySelector("img")!.getAttribute("src")).toBe(b.url)
    expect(body.querySelector("a")?.getAttribute("href")).toBe(linkUrl || undefined)

    expect(formatBadgeOutput(b.url, "rst", opts)).toBe(
      `.. image:: ${b.url}\n   :alt: React${linkUrl ? `\n   :target: ${linkUrl}` : ""}`,
    )
    expect(formatBadgeOutput(b.url, "asciidoc", opts)).toBe(`image:${b.url}[React]`)
  }),
)

propTest(
  "setting a mode changes only the mode",
  property(badge, gen.constantFrom("dark", "light"), (b, mode) => {
    const read = (url: string) => {
      const { origin, pathname, searchParams } = new URL(url, "https://relative.test")
      return { origin, pathname, ...Object.fromEntries(searchParams) }
    }
    expect(read(withBadgeMode(b.url, mode))).toEqual({ ...read(b.url), mode })
  }),
)
