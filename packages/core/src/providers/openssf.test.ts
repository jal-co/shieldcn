/**
 * shieldcn
 * providers/openssf.test
 *
 * OpenSSF Scorecard and Best Practices. A score of zero is a real result, and a
 * repository nobody has scanned or registered has none.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterEach, beforeEach, expect, vi } from "vitest"
import { statusColors } from "../badges/themes"
import { getOpenSSFBestPractices, getOpenSSFScorecard, scorecardColor } from "./openssf"

afterEach(() => vi.unstubAllGlobals())

let run = 0
beforeEach(() => {
  run += 1000
})
/** Answers are cached by repository, so each run asks about a new one. */
const newRepo = () => `repo${run++}`

/** The upstream, giving one answer. Returns the URLs it was asked for. */
function stubUpstream(answer: () => Response) {
  const urls: string[] = []
  vi.stubGlobal("fetch", async (url: string) => {
    urls.push(url)
    return answer()
  })
  return urls
}

const score = gen.int({ min: 0, max: 100 }).map((n) => n / 10)

propTest("a better score never gets a worse color, and the renderer knows them all", property(score, score, (a, b) => {
  const rank = ["failure", "pending", "success"]
  const [low, high] = [Math.min(a, b), Math.max(a, b)].map(scorecardColor)
  expect(rank.indexOf(low)).toBeLessThanOrEqual(rank.indexOf(high))
  expect(statusColors).toHaveProperty(low)
}).example([7.9, 8]).example([4.9, 5]))

propTest("a score shows one decimal, the color of its band and a link", property(score, async (s) => {
  const repo = newRepo()
  const urls = stubUpstream(() => Response.json({ score: s, date: "2026-08-04" }))
  expect(await getOpenSSFScorecard("acme", repo)).toEqual({
    label: "scorecard",
    value: s.toFixed(1),
    color: s >= 8 ? "success" : s >= 5 ? "pending" : "failure",
    link: `https://scorecard.dev/viewer/?uri=github.com/acme/${repo}`,
  })
  expect(urls).toEqual([`https://api.scorecard.dev/projects/github.com/acme/${repo}`])
}).example([0]).example([9]))

propTest("a level is shown in words and leaves the color to the caller", property(
  gen.constantFrom("in_progress", "passing", "silver", "gold"), gen.option(gen.int({ min: 1, max: 99999 }), { nil: undefined }),
  async (level, id) => {
    const repo = newRepo()
    const urls = stubUpstream(() => Response.json([{ id, badge_level: level }]))
    const badge = await getOpenSSFBestPractices("acme", repo)
    expect(badge).toEqual({
      label: "openssf",
      value: level.replace("_", " "),
      link: `https://www.bestpractices.dev${id === undefined ? "" : `/projects/${id}`}`,
    })
    expect(new URL(urls[0]).searchParams.get("url")).toBe(`https://github.com/acme/${repo}`)
  },
))

propTest("an answer without a result is no badge", property(
  gen.constantFrom<() => Response>(
    () => new Response("not found", { status: 404 }),
    () => new Response("oops", { status: 500 }),
    () => new Response("<html>"),
    () => Response.json([]),
    () => Response.json([{ id: 99 }]),
    () => Response.json({ date: "2026-08-04" }),
    () => Response.json({ score: "9" }),
  ),
  async (answer) => {
    stubUpstream(answer)
    expect(await getOpenSSFScorecard("acme", newRepo())).toBeNull()
    expect(await getOpenSSFBestPractices("acme", newRepo())).toBeNull()
  },
))
