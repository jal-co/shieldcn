/**
 * shieldcn
 * lib/studio-test-gens
 *
 * tear generators for Studio documents, shared by the Studio tests.
 */

import { gen, type Gen } from "@anomaly/tear/pbt"
import {
  BUILDER_DEFAULTS,
  FONTS,
  FORMATS,
  MODES,
  SIZES,
  THEMES,
  VARIANTS,
} from "./badge-builder-shared"
import { HEADER_DEFAULTS, HEADER_FONTS, HEADER_PRESETS, HEADER_SIZES, HEADER_THEMES } from "./header-builder-shared"
import { SPONSORS_DEFAULTS } from "./sponsors-builder-shared"
import { CONTRIBUTORS_DEFAULTS } from "./contributors-builder-shared"
import {
  CHART_DEFAULTS,
  makeBadgeItem,
  makeBadgesBlock,
  makeChartBlock,
  makeGroupBlock,
  makeHeaderBlock,
  makeContributorsBlock,
  makeImageBlock,
  makeMarkdownBlock,
  makeSponsorsBlock,
  makeTableBlock,
  type Alignment,
  type BadgeItem,
  type BadgesBlock,
  type Block,
  type ChartBlock,
  type ContributorsBlock,
  type GroupBlock,
  type HeaderBlock,
  type ImageBlock,
  type MarkdownBlock,
  type SponsorsBlock,
  type TableBlock,
} from "./studio-shared"

export const align: Gen<Alignment> = gen.constantFrom("left", "center", "right")
const themeAware = gen.option(gen.constant(true), { nil: undefined })
const alt = gen.constantFrom("badge", "My Header", "npm version", "a & b")
const link = gen.constantFrom("", "https://example.com", "https://example.com/?a=1&b=2")
const maybeText = gen.constantFrom("", "hi there", "a&b=c", "50% + más")
const maybeColor = gen.constantFrom("", "ff0000", "abc")
const name = gen.constantFrom("vercel", "next.js", "a-b", "zod")

export const badgeItem: Gen<BadgeItem> = gen
  .record({
    path: gen.constantFrom("/npm/react", "/github/stars/vercel/next.js", "/badge/build-passing-green"),
    format: gen.constantFrom(...FORMATS),
    variant: gen.constantFrom(...VARIANTS),
    size: gen.constantFrom(...SIZES),
    theme: gen.constantFrom(...THEMES),
    mode: gen.constantFrom(...MODES),
    font: gen.constantFrom(...FONTS),
    split: gen.bool(),
    logo: gen.constantFrom("", "react", "ri:FaReact"),
    label: maybeText,
    color: maybeColor,
    labelColor: maybeColor,
    gradient: gen.constantFrom("", "ff6b6b,4ecdc4,135"),
    brand: gen.constantFrom("", "acme"),
    linkUrl: link,
    alt,
  })
  .map(({ alt: text, ...state }) =>
    makeBadgeItem({ ...BUILDER_DEFAULTS, ...state, path: `${state.path}.${state.format}` }, text),
  )

export const badgesBlock: Gen<BadgesBlock> = gen
  .record({ align, themeAware, badges: gen.array(badgeItem, { minLength: 1, maxLength: 3 }) })
  .map((b) => ({ ...makeBadgesBlock(), ...b }))

export const groupBlock: Gen<GroupBlock> = gen
  .record({
    align,
    themeAware,
    alt,
    link: gen.option(gen.constant("https://example.com"), { nil: undefined }),
    variant: gen.constantFrom("default", "secondary", "outline", "ghost"),
    size: gen.constantFrom(...SIZES),
    theme: gen.constantFrom(...THEMES),
    font: gen.constantFrom(...FONTS),
    mode: gen.constantFrom(...MODES),
    format: gen.constantFrom(...FORMATS),
    paths: gen.array(gen.constantFrom("/npm/react.svg", "/github/stars/vercel/next.js.svg", "/npm/zod.svg"), { minLength: 1, maxLength: 4 }),
  })
  .map(({ paths, ...g }) => ({ ...makeGroupBlock(), ...g, badges: paths.map((path) => makeBadgeItem({ path })) }))

export const headerBlock: Gen<HeaderBlock> = gen
  .record({
    alt,
    themeAware,
    preset: gen.constantFrom(...HEADER_PRESETS),
    size: gen.constantFrom(...HEADER_SIZES),
    mode: gen.constantFrom(...MODES),
    theme: gen.constantFrom("", ...HEADER_THEMES),
    align: gen.constantFrom("center", "left"),
    font: gen.constantFrom(...HEADER_FONTS),
    title: maybeText,
    subtitle: maybeText,
    border: gen.bool(),
    watermark: gen.bool(),
  })
  .map(({ alt: text, themeAware: aware, ...state }) => ({
    ...makeHeaderBlock(),
    alt: text,
    themeAware: aware,
    state: { ...HEADER_DEFAULTS, ...state },
  }))

export const chartBlock: Gen<ChartBlock> = gen
  .record({
    alt,
    align,
    themeAware,
    target: gen.oneOf(
      gen.record({ kind: gen.constantFrom("stars", "issues"), owner: name, repo: name }),
      gen.record({ kind: gen.constant("commits"), user: gen.constantFrom("torvalds", "a,b"), aligned: gen.bool() }),
      gen.record({ kind: gen.constant("npm"), package: gen.constantFrom("zod", "@scope/pkg"), days: gen.constantFrom("365", "30") }),
      gen.record({ kind: gen.constant("json"), values: gen.constantFrom("1", "10,25,40"), dataLabel: maybeText }),
    ),
    style: gen.record({
      format: gen.constantFrom(...FORMATS),
      mode: gen.constantFrom(...MODES),
      theme: gen.constantFrom("_none", "blue", "rose"),
      font: gen.constantFrom(...FONTS),
      color: maybeColor,
      fill: maybeColor,
      area: gen.bool(),
      transparent: gen.bool(),
      border: gen.bool(),
      logo: gen.bool(),
      width: gen.constantFrom("800", "600"),
      height: gen.constantFrom("400", "200"),
      title: maybeText,
    }),
  })
  .map(({ target, style, ...block }) => ({
    ...makeChartBlock(),
    ...block,
    state: { ...CHART_DEFAULTS, ...target, ...style },
  }))

/** What the sponsors and contributors cards have in common. */
const cardState = {
  size: gen.constantFrom("64", "96"),
  names: gen.bool(),
  titleAlign: align,
  avatarAlign: align,
  limit: gen.constantFrom("", "20"),
  mode: gen.constantFrom(...MODES),
  font: gen.constantFrom(...FONTS),
  theme: gen.constantFrom("", "blue"),
  border: gen.bool(),
  watermark: gen.bool(),
}

export const sponsorsBlock: Gen<SponsorsBlock> = gen
  .record({
    align,
    alt,
    themeAware,
    state: gen.record({
      ...cardState,
      login: gen.constantFrom("shadcn", "vercel"),
      title: gen.constantFrom("Sponsors", "", "Thanks!"),
      special: gen.constantFrom("", "alice,bob"),
      backers: gen.constantFrom("", "carol"),
      separator: gen.constantFrom("label", "line", "none"),
      tierFeatured: gen.bool(),
      tierSponsors: gen.bool(),
      tierBackers: gen.bool(),
    }),
  })
  .map((b) => ({ ...makeSponsorsBlock(), ...b, state: { ...SPONSORS_DEFAULTS, ...b.state } as SponsorsBlock["state"] }))

export const contributorsBlock: Gen<ContributorsBlock> = gen
  .record({
    align,
    alt,
    themeAware,
    state: gen.record({
      ...cardState,
      owner: name,
      repo: name,
      title: gen.constantFrom("Contributors", "", "Thanks!"),
      bots: gen.bool(),
      min: gen.constantFrom("", "5"),
    }),
  })
  .map((b) => ({ ...makeContributorsBlock(), ...b, state: { ...CONTRIBUTORS_DEFAULTS, ...b.state } as ContributorsBlock["state"] }))

export const imageBlock: Gen<ImageBlock> = gen
  .record({
    align,
    alt,
    src: gen.constantFrom("https://cdn.example.com/x.png", "https://example.com/logo.gif?a=1&b=2"),
    width: gen.option(gen.constant("200"), { nil: undefined }),
    link: gen.option(gen.constant("https://example.com"), { nil: undefined }),
  })
  .map((b) => ({ ...makeImageBlock(), ...b }))

const cell = gen.constantFrom("", "1", "**bold**", "a b", "✅")

export const tableBlock: Gen<TableBlock> = gen
  .int({ min: 1, max: 3 })
  .flatMap((cols) => {
    const row = gen.array(cell, { minLength: cols, maxLength: cols })
    return gen.record({
      headers: gen.array(gen.constantFrom("A", "Feature"), { minLength: cols, maxLength: cols }),
      aligns: gen.array(align, { minLength: cols, maxLength: cols }),
      rows: gen.array(row, { maxLength: 3 }),
    })
  })
  .map((b) => ({ ...makeTableBlock(), ...b, align: "left" }))

export const markdownBlock: Gen<MarkdownBlock> = gen
  .constantFrom("Hello **world**", "## Title\n\nText with [a link](https://example.com).", "- one\n- two", "```sh\nnpm i\n```")
  .map((content) => makeMarkdownBlock(content))

export const block: Gen<Block> = gen.oneOf<Block>([
  markdownBlock,
  headerBlock,
  badgesBlock,
  groupBlock,
  chartBlock,
  tableBlock,
  imageBlock,
  sponsorsBlock,
  contributorsBlock,
])
