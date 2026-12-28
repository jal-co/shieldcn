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
