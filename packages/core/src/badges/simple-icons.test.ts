/**
 * shieldcn
 * badges/simple-icons.test
 *
 * Icons are looked up for every badge with a logo, and a React icon has to be
 * rendered to get its path. Each is rendered once, whatever order they come in.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect, vi } from "vitest"

const rendered = vi.hoisted(() => vi.fn())
vi.mock("react-dom/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-dom/server")>()
  return {
    ...actual,
    renderToStaticMarkup: (...args: Parameters<typeof actual.renderToStaticMarkup>) => {
      rendered()
      return actual.renderToStaticMarkup(...args)
    },
  }
})

import { getSimpleIcon } from "./simple-icons"

const RENDERED = ["ri:FaReact", "ri:FaVuejs", "ri:MdHome", "lu:Check", "lu:Star"]
const BUNDLED = ["react", "github", "npm"]
const MISSING = ["ri:NotARealComponentXyz", "lu:NotARealIconXyz", "definitely-not-a-real-icon"]

/** The path each slug has had since the file started: the cache outlives a run. */
const paths = new Map<string, string | null>()

propTest("an icon is rendered once and never mixed up with another", property(
  gen.array(gen.constantFrom(...RENDERED, ...BUNDLED, ...MISSING), { minLength: 1, maxLength: 8 }),
  async (slugs) => {
    for (const slug of slugs) {
      rendered.mockClear()
      const icon = await getSimpleIcon(slug)
      const path = icon ? icon.icon.path || JSON.stringify(icon.icon) : null

      expect(path === null, `${slug} exists`).toBe(MISSING.includes(slug))
      if (BUNDLED.includes(slug)) expect(icon!.defaultColor).toMatch(/^[0-9A-Fa-f]{6}$/)
      expect(rendered).toHaveBeenCalledTimes(RENDERED.includes(slug) && !paths.has(slug) ? 1 : 0)
      if (paths.has(slug)) expect(path).toBe(paths.get(slug))
      else if (path) expect([...paths.values()]).not.toContain(path)
      paths.set(slug, path)
    }
  },
))
