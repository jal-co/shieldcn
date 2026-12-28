/**
 * shieldcn
 * lib/studio-import.test
 *
 * `markdownToDocument` is the inverse of `documentToMarkdown`: pasting an
 * exported README back into Studio has to give the same document.
 */

import { expect } from "vitest"
import { gen, property, type Gen } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { markdownToDocument } from "./studio-import"
import {
  blockToMarkdown,
  documentToMarkdown,
  makeStarterDocument,
  type Block,
} from "./studio-shared"
import {
  badgesBlock,
  block,
  chartBlock,
  contributorsBlock,
  groupBlock,
  headerBlock,
  imageBlock,
  markdownBlock,
  sponsorsBlock,
  tableBlock,
} from "./studio-test-gens"

const BASE = "https://shieldcn.dev"

/** What Markdown can carry: a theme-aware block has no mode of its own, and ids are made on import. */
function comparable(value: Block) {
  return JSON.parse(
    JSON.stringify(value, function (key, v) {
      if (key === "id") return undefined
      if (key === "mode" && "themeAware" in value && value.themeAware) return undefined
      return v
    }),
  )
}

const reimport = (original: Block) => markdownToDocument(blockToMarkdown(original, BASE), BASE).map(comparable)

const BLOCKS: Record<Block["type"], Gen<Block>> = {
  markdown: markdownBlock,
  header: headerBlock,
  badges: badgesBlock,
  group: groupBlock,
  chart: chartBlock,
  table: tableBlock,
  image: imageBlock,
  sponsors: sponsorsBlock,
  contributors: contributorsBlock,
}

for (const [type, blocks] of Object.entries(BLOCKS)) {
  propTest(
    `an exported ${type} block imports as the same block`,
    property(blocks, (original) => {
      expect(reimport(original)).toEqual([comparable(original)])
    }),
  )
}

propTest(
  "a document keeps its blocks in order",
  property(gen.array(block, { maxLength: 5 }), (blocks) => {
    const original = blocks
      .map((b) => b.type)
      // Neighbouring prose has nothing between it in Markdown, so it imports as one block.
      .filter((type, i, all) => type !== "markdown" || all[i - 1] !== "markdown")
    expect(markdownToDocument(documentToMarkdown(blocks, BASE), BASE).map((b) => b.type)).toEqual(original)
  }).example([makeStarterDocument()]),
)

propTest(
  "text next to an HTML image stays text",
  property(gen.constantFrom("See <img src=\"/npm/react.svg\">", "<b>bold</b>", "<kbd>K</kbd> opens <img src=\"x.png\">"), (md) => {
    expect(markdownToDocument(md, BASE)).toMatchObject([{ type: "markdown", content: md }])
  }),
)

const picture = (dark: string, light: string) => `<picture><source media="(prefers-color-scheme: dark)" srcset="${dark}"><img src="${light}"></picture>`

propTest(
  "HTML that no block can hold stays Markdown",
  property(gen.constantFrom(
    '<img src="/npm/react.svg"><br><img src="/npm/zod.svg">',
    '<img src="/npm/react.svg">\\\n<img src="/npm/zod.svg">',
    picture("https://example.com/dark.png", "https://example.com/light.png"),
    picture("/npm/react.svg?mode=dark", "/npm/zod.svg?mode=light"),
    picture("/npm/react.svg?mode=dark&color=red", "/npm/react.svg?mode=light&color=blue"),
    picture("/header/surface.svg?title=a&mode=dark", "/header/surface.svg?title=b&mode=light"),
    `<p align="center">\n  ${picture("https://example.com/dark.png", "https://example.com/light.png")}\n</p>`,
  ), (md) => {
    expect(markdownToDocument(md, BASE)).toMatchObject([{ type: "markdown", content: md }])
  }),
)

propTest(
  "inline HTML images import only when a block can hold their attributes",
  property(gen.constantFrom("/npm/react.svg", "https://example.com/logo.png"), gen.constantFrom("", 'width="100"', 'height="20"', 'srcset="/x.png 2x"', 'style="float:right"'), (src, attribute) => {
    const md = `<img src="${src}" ${attribute}><img src="${src}">`
    const isBadge = src.startsWith("/")
    const fits = attribute === "" || (attribute.startsWith("width") && !isBadge)
    const types = markdownToDocument(md, BASE).map((b) => b.type)
    expect(types).toEqual(!fits ? ["markdown"] : isBadge ? ["badges"] : ["image", "image"])
  }),
)

propTest(
  "a row of badges keeps its order, and stays Markdown when only some follow the theme",
  property(gen.array(gen.tuple(gen.constantFrom("react", "zod", "next"), gen.bool()), { minLength: 1, maxLength: 5 }), gen.bool(), (images, wrapped) => {
    const html = images.map(([name, themed]) => (themed ? picture(`/npm/${name}.svg?mode=dark`, `/npm/${name}.svg?mode=light`) : `<img src="/npm/${name}.svg">`)).join("\n")
    const md = wrapped ? `<p>\n${html}\n</p>` : html
    const themed = images.filter(([, t]) => t).length
    const badges = images.map(([name]) => ({ state: { path: `/npm/${name}.svg` } }))
    const row = { type: "badges", badges, themeAware: themed > 0 || undefined }
    expect(markdownToDocument(md, BASE)).toMatchObject([themed > 0 && themed < images.length ? { type: "markdown", content: md } : row])
  }),
)

propTest(
  "a picture and another kind of image keep their order",
  property(gen.bool(), (pictureFirst) => {
    const parts = [picture("/npm/react.svg?mode=dark", "/npm/react.svg?mode=light"), '<img src="https://example.com/logo.png">']
    const types = ["badges", "image"]
    const html = (pictureFirst ? parts : parts.toReversed()).join("\n")
    expect(markdownToDocument(`<p>\n${html}\n</p>`, BASE).map((b) => b.type)).toEqual(pictureFirst ? types : types.toReversed())
  }),
)

propTest(
  "an image whose path can't be decoded is kept as it is",
  property(gen.constantFrom("/chart/github/stars/%/repo.svg", "/sponsors/%.svg", "/contributors/a/%zz.svg"), gen.bool(), (src, html) => {
    expect(markdownToDocument(html ? `<a><img src="${src}"></a>` : `![](${src})`, BASE)).toMatchObject([{ type: "image", src }])
  }),
)

propTest(
  "a blank document has no blocks",
  property(gen.stringOf(gen.constantFrom(" ", "\n"), { maxLength: 8 }), (blank) => {
    expect(markdownToDocument(blank, BASE)).toEqual([])
  }),
)

const image = gen.record({
  origin: gen.constantFrom(BASE, "https://www.shieldcn.dev", "", "https://example.com", "https://notshieldcn.dev"),
  path: gen.constantFrom("/npm/react.svg", "/logo.png", "/demo.gif"),
})

propTest(
  "a shieldcn image is a badge and any other image stays an image",
  property(image, ({ origin, path }) => {
    const src = origin + path
    const [imported] = markdownToDocument(`![alt](${src})`, BASE)
    const ours = origin === "" || /^https:\/\/(www\.)?shieldcn\.dev$/.test(origin)
    if (ours && !path.endsWith(".gif")) expect(imported).toMatchObject({ type: "badges", badges: [{ state: { path } }] })
    else expect(imported).toMatchObject({ type: "image", src })
  }),
)

propTest(
  "any text imports without a throw, and none of its words are lost",
  property(gen.array(gen.constantFrom("word", "# Hi", "| a | b |", "|---|---|", "<p align=", "![x](", "</p>", "\n", "`", "- x"), { maxLength: 12 }), (parts) => {
    const md = parts.join("\n")
    const kept = JSON.stringify(markdownToDocument(md, BASE))
    if (parts.includes("word")) expect(kept).toContain("word")
  }),
)
