/**
 * shieldcn
 * providers/github-star-history.test
 *
 * Star history comes in weekly pages, newest first. A chart may only show a
 * history that is complete; anything missing or odd has to give no chart.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterEach, beforeEach, expect, vi } from "vitest"
import { fetchStarHistory } from "./github-star-history"

const WEEK = 7 * 86400
const START = 1609632000
const week = (index: number, total: number) => ({ week: START + index * WEEK, total, days: [total, 0, 0, 0, 0, 0, 0] })
type Week = ReturnType<typeof week>

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: (START + 5000 * WEEK) * 1000 }))
afterEach(() => vi.useRealTimers())

/** GitHub's side: the history, newest week first, 30 to a page. */
function github(totals: number[]) {
  const weeks = totals.map((total, i) => week(i, total)).reverse()
  const urls: string[] = []
  const page = async (url: string) => {
    urls.push(url)
    const n = Number(new URL(url).searchParams.get("page"))
    return Response.json(weeks.slice((n - 1) * 30, n * 30))
  }
  return { page, urls }
}

const totals = gen.array(gen.oneOf(gen.int({ min: 0, max: 5000 }), gen.constant(0)), { maxLength: 95 })

propTest("a chart adds up every week, however many pages they take", property(totals, async (weekly) => {
  const { page, urls } = github(weekly)
  const history = (await fetchStarHistory("o", "r", page))!
  const values = history.points.map((p) => p.value)
  const times = history.points.map((p) => Date.parse(p.date))
  const total = weekly.reduce((a, b) => a + b, 0)

  expect(urls).toHaveLength(Math.floor(weekly.length / 30) + 1)
  expect(history.total).toBe(total)
  expect([values[0], values.at(-1)]).toEqual([0, total])
  expect(values).toHaveLength(Math.min(30, weekly.length + 1))
  expect(values).toEqual([...values].sort((a, b) => a - b))
  expect(times).toEqual([...new Set(times)].sort((a, b) => a - b))
  if (weekly.length < 30) expect(values.slice(1)).toEqual(weekly.map((_, i) => weekly.slice(0, i + 1).reduce((a, b) => a + b, 0)))
}).example([Array(30).fill(7)]))

propTest("the week that is still running ends now, not in the future", property(gen.int({ min: 0, max: WEEK - 1 }), gen.int({ min: 0, max: 99 }), async (elapsed, stars) => {
  vi.setSystemTime((START + elapsed) * 1000)
  const history = await fetchStarHistory("o", "r", github([stars]).page)
  expect(history!.points.at(-1)).toEqual({ date: new Date((START + elapsed) * 1000).toISOString(), value: stars })
}))

propTest("a week that hasn't begun gives no chart", property(gen.int({ min: 1, max: 5 * WEEK }), async (early) => {
  vi.setSystemTime((START - early) * 1000)
  expect(await fetchStarHistory("o", "r", github([1]).page)).toBeNull()
}))

const name = gen.stringOf(gen.constantFrom(..."ab/ ?#."), { minLength: 1, maxLength: 6 })

propTest("an owner and a repository are each one piece of the URL", property(name, name, async (owner, repo) => {
  const { page, urls } = github([1])
  await fetchStarHistory(owner, repo, page)
  expect(urls).toEqual([`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/stargazers/history?per_page=30&page=1`])
}))

const damage = gen.constantFrom<(weeks: Week[], at: number) => unknown>(
  (weeks, at) => weeks.with(at, { ...weeks[at], total: -1 }),
  (weeks, at) => weeks.with(at, { ...weeks[at], total: weeks[at].total + 1 }),
  (weeks, at) => weeks.with(at, { ...weeks[at], days: [] }),
  (weeks, at) => weeks.with(at, { ...weeks[at], week: "bad" as never }),
  (weeks, at) => weeks.toSpliced(at, 0, weeks[at]),
  (weeks) => weeks.toReversed(),
  (weeks) => ({ weeks }),
  () => [{ starred_at: "2021-01-01" }],
)

propTest("a page that makes no sense gives no chart", property(
  gen.array(gen.int({ min: 0, max: 50 }), { minLength: 2, maxLength: 20 }), damage, gen.int({ min: 0, max: 19 }),
  async (weekly, broken, at) => {
    const weeks = weekly.map((total, i) => week(i, total)).reverse()
    expect(await fetchStarHistory("o", "r", async () => Response.json(broken(weeks, at % weeks.length)))).toBeNull()
  },
))

propTest("a page that fails gives no chart, not a partial one", property(
  gen.int({ min: 1, max: 3 }),
  gen.constantFrom<() => Response | null>(
    () => null, () => new Response("not json"),
    ...[401, 403, 404, 429, 503].map((status) => () => new Response("{}", { status })),
  ),
  async (failsAt, failure) => {
    const { page, urls } = github(Array(100).fill(1))
    expect(await fetchStarHistory("o", "r", async (url) => (urls.length === failsAt - 1 ? failure() : page(url)))).toBeNull()
  },
))

propTest("a history longer than GitHub's 100 pages gives no chart", property(gen.int({ min: 2990, max: 3010 }), async (length) => {
  const { page, urls } = github(Array(length).fill(1))
  const history = await fetchStarHistory("o", "r", page)
  expect(history?.total ?? null).toBe(length < 3000 ? length : null)
  expect(urls).toHaveLength(100)
}).withOptions({ maxRuns: 10 }).example([2999]).example([3000]))
