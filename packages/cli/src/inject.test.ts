/**
 * shieldcn CLI
 * src/inject.test
 *
 * `injectBadges` rewrites a user's README, so the rule is that nothing they
 * wrote is lost and a second run never adds a second block. The file tests use
 * a real temporary directory.
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect } from "vitest"
import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { INJECT_END, INJECT_START } from "./constants.js"
import { findReadme, hasMarkers, injectBadges, injectIntoFile } from "./inject.js"

const badges = gen.array(gen.constantFrom("![a](a.svg)", "![b](b.svg)", "$& $1", "badges"), { minLength: 1, maxLength: 3 })
  .map((lines) => lines.join("\n"))

const proseLine = gen.constantFrom("", "Some text.", "Not a heading # here", "#nospace", "- item", "$1 $&")
const sectionLine = gen.constantFrom("## Section", "### Deep one")
/** A README body with no h1, the only heading that counts as a title. */
const untitled = gen.array(gen.oneOf(proseLine, sectionLine), { maxLength: 4 })
const lines = gen.array(gen.oneOf(proseLine, sectionLine, gen.constant("# Title")), { maxLength: 6 })

const block = (content: string) => `${INJECT_START}\n${content}\n${INJECT_END}`

propTest(
  "injecting only adds the block: cutting it out gives the README back",
  property(lines, badges, (body, content) => {
    const readme = body.join("\n")
    const [before, after, ...rest] = injectBadges(readme, content).split(block(content))
    expect(rest).toEqual([])
    if (before) expect(before.replace(/\n\n$/, "") + after!.replace(/^\n/, "")).toBe(readme)
    else expect(after).toBe(`\n\n${readme}`)
  }),
)

propTest(
  "the block goes right after the first title",
  property(untitled, lines, badges, (intro, rest, content) => {
    const readme = [...intro, "# Title", ...rest].join("\n")
    const lead = [...intro, "# Title"].join("\n")
    expect(injectBadges(readme, content).startsWith(`${lead}\n\n${block(content)}\n`)).toBe(true)
  }),
)

propTest(
  "without a title the block goes first",
  property(untitled, badges, (body, content) => {
    const readme = body.join("\n")
    expect(injectBadges(readme, content)).toBe(`${block(content)}\n\n${readme}`)
  }),
)

propTest(
  "an existing block is replaced and everything around it is untouched",
  property(lines, badges, lines, badges, (before, old, after, content) => {
    const head = before.join("\n")
    const tail = after.join("\n")
    expect(injectBadges(head + block(old) + tail, content)).toBe(head + block(content) + tail)
  }),
)

propTest(
  "the last of any number of injections wins, with one block in the file",
  property(lines, gen.array(badges, { minLength: 1, maxLength: 4 }), (body, runs) => {
    const readme = body.join("\n")
    const last = runs.at(-1)!
    const result = runs.reduce(injectBadges, readme)
    expect(result).toBe(injectBadges(readme, last))
    expect(result.split(INJECT_START)).toHaveLength(2)
    expect(result.split(INJECT_END)).toHaveLength(2)
  }),
)

propTest(
  "hasMarkers needs both markers",
  property(gen.bool(), gen.bool(), untitled, (start, end, body) => {
    const content = [start ? INJECT_START : "", ...body, end ? INJECT_END : ""].join("\n")
    expect(hasMarkers(content)).toBe(start && end)
  }),
)

function inTempDir(run: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "shieldcn-inject-test-"))
  try {
    run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

propTest(
  "findReadme finds a README in any supported casing, and only a README",
  property(gen.option(gen.constantFrom("README.md", "readme.md", "Readme.md", "README.MD")), (name) => {
    inTempDir((dir) => {
      writeFileSync(join(dir, "CHANGELOG.md"), "# Changes\n")
      if (name) writeFileSync(join(dir, name), "# Hi\n")
      const found = findReadme(dir)
      if (name) expect(readFileSync(found!, "utf-8")).toBe("# Hi\n")
      else expect(found).toBeNull()
    })
  }),
)

propTest(
  "injectIntoFile leaves on disk what injectBadges returns",
  property(lines, gen.array(badges, { minLength: 1, maxLength: 3 }), (body, runs) => {
    inTempDir((dir) => {
      const path = join(dir, "README.md")
      const readme = body.join("\n")
      writeFileSync(path, readme)
      for (const content of runs) injectIntoFile(path, content)
      expect(readFileSync(path, "utf-8")).toBe(runs.reduce(injectBadges, readme))
    })
  }),
)
