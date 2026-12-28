/**
 * shieldcn
 * lib/builder-output.test
 */

import { expect } from "vitest"
import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { formatImageOutput } from "./builder-output"
import { markdownToDocument } from "./studio-import"

const word = gen.stringOf(gen.constantFrom(..."abc XYZ09-"), { minLength: 1, maxLength: 8 })
  .map((s) => s.trim() || "alt")
const url = gen.url().map(String)
const link = gen.option(url, { nil: undefined })

propTest(
  "copied Markdown reads back as the same image, alt text and link",
  property(url, word, link, (src, alt, href) => {
    const [block] = markdownToDocument(formatImageOutput(src, "markdown", alt, href), "https://shieldcn.dev")
    expect(block).toMatchObject({ type: "image", src, alt, link: href })
  }),
)

propTest(
  "copied HTML holds the same image, alt text and link",
  property(url, word, link, (src, alt, href) => {
    const { body } = new DOMParser().parseFromString(formatImageOutput(src, "html", alt, href), "text/html")
    const img = body.querySelector("img")!
    expect([img.getAttribute("src"), img.alt]).toEqual([src, alt])
    expect(img.closest("a")?.getAttribute("href")).toBe(href)
    expect(body.textContent).toBe("")
  }),
)

propTest(
  "a copied URL is the URL alone",
  property(url, word, link, (src, alt, href) => {
    expect(formatImageOutput(src, "url", alt, href)).toBe(src)
  }),
)
