/**
 * shieldcn
 * lib/studio-shared.test
 *
 * `documentToMarkdown` writes the README a user copies out of Studio. Its HTML
 * is read back with the DOM, so a value that breaks out of an attribute shows.
 */

import { expect } from "vitest"
import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { buildBadgeUrl } from "./badge-builder-shared"
import { buildHeaderUrl } from "./header-builder-shared"
import {
  CHART_DEFAULTS,
  blockToMarkdown,
  buildChartUrl,
  buildGroupUrl,
  deserializeProject,
  documentToMarkdown,
  makeBadgeItem,
  makeMarkdownBlock,
  makeStarterDocument,
  normalizeBlocks,
  serializeProject,
  tableToGfm,
  type BadgeItem,
  type Block,
} from "./studio-shared"
import {
  align,
  badgesBlock,
  block,
  chartBlock,
  contributorsBlock,
  groupBlock,
  headerBlock,
  imageBlock,
  sponsorsBlock,
  tableBlock,
} from "./studio-test-gens"

const BASE = "https://shieldcn.dev"
const hostileText = gen.stringOf(gen.constantFrom("a", " ", '"', "'", "<", ">", "&", "</p>", "<script>"), { maxLength: 8 })

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html").body
const image = (body: HTMLElement) => body.querySelector("img")!

propTest(
  "text is trimmed, and wrapped only to align it",
  property(gen.constantFrom("", "Hello **world**", "a\n\nb"), gen.constantFrom("", " ", "\n"), align, (content, pad, a) => {
    const md = blockToMarkdown({ ...makeMarkdownBlock(pad + content + pad), align: a }, BASE)
    const wrapped = a === "left" ? content : `<div align="${a}">\n\n${content}\n\n</div>`
    expect(md).toBe(content && wrapped)
  }),
)

propTest(
  "a header is an aligned image whose alt text can't break out",
  property(headerBlock, hostileText, (header, alt) => {
    const body = parse(blockToMarkdown({ ...header, alt }, BASE))
    expect(body.querySelector("p")!.getAttribute("align")).toBe(header.state.align)
    expect(image(body).alt).toBe(alt)
    expect(body.querySelectorAll("img, script")).toHaveLength(1)
    const mode = header.themeAware ? "light" : header.state.mode
    expect(image(body).getAttribute("src")).toBe(buildHeaderUrl({ ...header.state, mode }, BASE))
  }),
)

propTest(
  "a theme-aware block offers its dark image to dark readers and light to everyone else",
  property(
    gen.oneOf<Block>([headerBlock, badgesBlock, groupBlock, chartBlock, sponsorsBlock, contributorsBlock]),
    gen.bool(),
    (b, documentWide) => {
      const aware = documentWide || ("themeAware" in b && b.themeAware === true)
      const body = parse(blockToMarkdown(b, BASE, documentWide))
      expect(body.querySelectorAll("picture").length > 0).toBe(aware)
      for (const picture of body.querySelectorAll("picture")) {
        const dark = new URL(picture.querySelector("source")!.srcset)
        const light = new URL(picture.querySelector("img")!.src)
        expect(picture.querySelector("source")!.media).toBe("(prefers-color-scheme: dark)")
        expect(dark.searchParams.get("mode") ?? "dark").toBe("dark")
        expect(light.searchParams.get("mode")).toBe("light")
        for (const url of [dark, light]) url.searchParams.delete("mode")
        expect(light.href).toBe(dark.href)
      }
    },
  ),
)

propTest(
  "a badge row holds every badge in order, each with its own link",
  property(badgesBlock, (row) => {
    const plain = { ...row, themeAware: false }
    const urls = row.badges.map((b) => buildBadgeUrl(b.state, BASE))
    const md = blockToMarkdown(plain, BASE)
    if (row.align === "left") {
      const expected = row.badges.map((b, i) => {
        const img = `![${b.alt}](${urls[i]})`
        return b.state.linkUrl ? `[${img}](${b.state.linkUrl})` : img
      })
      expect(md.split("\n")).toEqual(expected)
    } else {
      const images = [...parse(md).querySelectorAll(`p[align="${row.align}"] img`)]
      expect(images.map((img) => img.getAttribute("src"))).toEqual(urls)
      expect(images.map((img) => img.closest("a")?.getAttribute("href") ?? "")).toEqual(row.badges.map((b) => b.state.linkUrl))
    }
    expect(blockToMarkdown({ ...row, badges: [] }, BASE)).toBe("")
  }),
)

propTest(
  "an image keeps its source, link, width and alignment",
  property(imageBlock, (img) => {
    const md = blockToMarkdown(img, BASE)
    if (img.align === "left" && !img.width) {
      const plain = `![${img.alt}](${img.src})`
      expect(md).toBe(img.link ? `[${plain}](${img.link})` : plain)
      return
    }
    const out = image(parse(md))
    expect(out.getAttribute("src")).toBe(img.src)
    expect(out.getAttribute("width") ?? undefined).toBe(img.width)
    expect(out.closest("a")?.getAttribute("href")).toBe(img.link)
    expect(out.closest("p")?.getAttribute("align") ?? "left").toBe(img.align)
    expect(blockToMarkdown({ ...img, src: "" }, BASE)).toBe("")
  }),
)

const cell = gen.stringOf(gen.constantFrom("a", "b c", "|", "\\", "\n"), { maxLength: 6 })
const SEPARATOR = { left: "---", center: ":---:", right: "---:" }

/** Splits a GFM row on its unescaped pipes and undoes the escapes. */
const readRow = (line: string) =>
  [...line.matchAll(/ ((?:\\.|[^|\\])*) \|/g)].map((m) => m[1]!.replace(/\\(.)/g, "$1"))

propTest(
  "a table keeps every cell in its column, whatever the cell holds and however short the row",
  property(
    gen.array(gen.tuple(cell, align), { minLength: 1, maxLength: 3 }),
    gen.array(gen.array(cell, { maxLength: 3 }), { maxLength: 3 }),
    (columns, rows) => {
      const headers = columns.map(([header]) => header)
      const aligns = columns.map(([, a]) => a)
      const [head, separator, ...body] = tableToGfm({ id: "t", type: "table", headers, aligns, rows }).split("\n")
      const text = (s = "") => s.replace(/\n/g, " ").trim()
      expect(readRow(head!)).toEqual(headers.map(text))
      expect(readRow(separator!)).toEqual(aligns.map((a) => SEPARATOR[a]))
      expect(body.map(readRow)).toEqual(rows.map((row) => headers.map((_, i) => text(row[i]))))
    },
  ),
)

propTest(
  "a table is wrapped only to align it, and one without columns is dropped",
  property(tableBlock, align, (table, a) => {
    const gfm = tableToGfm(table)
    expect(blockToMarkdown({ ...table, align: a }, BASE)).toBe(a === "left" ? gfm : `<div align="${a}">\n\n${gfm}\n\n</div>`)
    expect(blockToMarkdown({ ...table, headers: [], align: a }, BASE)).toBe("")
  }),
)

propTest(
  "a group URL joins its badge paths and says only what isn't default",
  property(groupBlock, gen.constantFrom("", " "), (group, blank) => {
    const url = new URL(buildGroupUrl({ ...group, badges: [...group.badges, makeBadgeItem({ path: blank })] }, BASE)!)
    const paths = group.badges.map((b) => b.state.path.slice(1, -".svg".length))
    expect(url.pathname).toBe(`/group/${paths.join("+")}.${group.format}`)
    const defaults = new Map(Object.entries({ variant: "default", size: "xs", theme: "_none", font: "inter", mode: "dark" }))
    const { variant, size, theme, font, mode } = group
    const said = Object.entries({ variant, size, theme, font, mode }).filter(([key, value]) => defaults.get(key) !== value)
    expect(Object.fromEntries(url.searchParams)).toEqual(
      Object.fromEntries(said),
    )
    expect(buildGroupUrl({ ...group, badges: [makeBadgeItem({ path: blank })] }, BASE)).toBeNull()
  }),
)

propTest(
  "a chart names its source in the path, whatever characters the name has",
  property(gen.string({ minLength: 1, maxLength: 6, charset: "ascii_printable" }), gen.constantFrom("stars", "issues"), (name, kind) => {
    const segments = (state: Partial<typeof CHART_DEFAULTS>) =>
      new URL(buildChartUrl({ ...CHART_DEFAULTS, ...state }, BASE)!).pathname.slice(1, -".svg".length).split("/").map(decodeURIComponent)
    const owner = `o${name}`
    expect(segments({ kind, owner, repo: name + "r" })).toEqual(["chart", "github", kind, owner, name + "r"])
    const unscoped = owner.replaceAll("/", "")
    for (const pkg of [unscoped, `@${unscoped}/${unscoped}`]) {
      expect(segments({ kind: "npm", package: pkg }).slice(2).join("/")).toBe(pkg)
    }
  }),
)

propTest(
  "a chart without its source has no URL",
  property(
    gen.constantFrom<Partial<typeof CHART_DEFAULTS>>(
      { kind: "stars", owner: "" },
      { kind: "issues", repo: "" },
      { kind: "npm", package: "" },
      { kind: "commits", user: "  ,  " },
      { kind: "json", values: " , " },
    ),
    (missing) => {
      expect(buildChartUrl({ ...CHART_DEFAULTS, ...missing }, BASE)).toBeNull()
    },
  ),
)

propTest(
  "a document is its non-empty blocks, a blank line apart",
  property(gen.array(gen.oneOf<Block>([block, gen.constantFrom(" ", "").map(makeMarkdownBlock)]), { maxLength: 5 }), gen.bool(), (blocks, aware) => {
    const parts = blocks.map((b) => blockToMarkdown(b, BASE, aware)).filter((md) => md !== "")
    expect(documentToMarkdown(blocks, BASE, aware)).toBe(`${parts.join("\n\n")}\n`)
  }).example([makeStarterDocument(), false]),
)

propTest(
  "a saved project loads back exactly",
  property(gen.array(block, { minLength: 1, maxLength: 4 }), gen.bool(), (blocks, themeAware) => {
    expect(deserializeProject(serializeProject(blocks, themeAware))).toEqual({ version: 1, blocks, themeAware })
  }),
)

const notAProject = gen.oneOf(
  gen.string({ maxLength: 12 }),
  gen
    .oneOf<unknown>([
      gen.constantFrom(null, 1, [], {}),
      gen.record({ version: gen.constantFrom(0, 2, "1", undefined), blocks: gen.constant([{ id: "x", type: "markdown" }]) }),
      gen.record({
        version: gen.constant(1),
        blocks: gen.constantFrom<unknown>(undefined, [], "x", [null], [{ type: "markdown" }], [{ id: 1, type: "markdown" }], [{ id: "x", type: "nope" }], [{ id: "a", type: "markdown" }, {}]),
      }),
    ])
    .map((value) => JSON.stringify(value)),
)

propTest(
  "a file that isn't a project is refused, never a throw",
  property(notAProject, (json) => {
    expect(deserializeProject(json)).toBeNull()
  }),
)

propTest(
  "a project is theme-aware only when it says so",
  property(gen.constantFrom<unknown>(undefined, null, 1, "true", false, true), (themeAware) => {
    const json = JSON.stringify({ version: 1, blocks: [{ id: "x", type: "markdown" }], themeAware })
    expect(deserializeProject(json)?.themeAware).toBe(themeAware === true)
  }),
)

propTest(
  "a badge saved before a setting existed gets its default and renders the same",
  property(badgesBlock, gen.array(gen.constantFrom("brand", "gradient", "linkUrl", "labelOpacity"), { maxLength: 3 }), (row, missing) => {
    const strip = (item: BadgeItem): BadgeItem => {
      const old = structuredClone(item)
      for (const key of missing) Reflect.deleteProperty(old.state, key)
      return old
    }
    const [normalized] = normalizeBlocks([{ ...row, badges: row.badges.map(strip) }])
    const defaulted = row.badges.map((b) => ({ ...b, state: { ...b.state, ...Object.fromEntries(missing.map((key) => [key, ""])) } }))
    expect(normalized).toEqual({ ...row, badges: defaulted })
    expect(documentToMarkdown([normalized!], BASE)).toBe(documentToMarkdown([{ ...row, badges: defaulted }], BASE))
  }),
)

propTest(
  "a block without badges isn't touched when a document is loaded",
  property(gen.oneOf<Block>([headerBlock, chartBlock, tableBlock, imageBlock]), (b) => {
    expect(normalizeBlocks([b])[0]).toBe(b)
  }),
)
