/**
 * shieldcn
 * badges/chart-action.test
 *
 * The GitHub Action keeps a chart up to date through a pull request. It runs
 * again and again while people merge, close and tidy up, so this plays such
 * histories against a GitHub that keeps real commits, branches and pulls.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterAll, beforeAll, expect, vi } from "vitest"
import { publishChartPullRequest } from "../../../action/src/pull-request"
import { getStarHistory } from "../../../action/src/starhistory"

const BRANCH = "chore/shieldcn-star-chart"
const TOKEN = "test-token"
let directory: string

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), "shieldcn-action-"))
  vi.spyOn(process, "cwd").mockReturnValue(directory)
})
afterAll(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  rmSync(directory, { recursive: true, force: true })
})

interface Commit { chart: string; parents: string[]; message: string }
interface Commits { [sha: string]: Commit }
interface Refs { [branch: string]: string }
interface Pull { number: number; open: boolean }

/** A repository on GitHub. A commit's tree is only its chart: nothing else changes here. */
class FakeGitHub {
  commits: Commits = { c0: { chart: "none", parents: [], message: "init" } }
  refs: Refs = { main: "c0" }
  pulls: Pull[] = []
  requests: { method: string; path: string }[] = []
  private treeBase = ""

  get openPull() {
    return this.pulls.find((pull) => pull.open)
  }

  commit(commit: Commit) {
    const sha = `c${Object.keys(this.commits).length}`
    this.commits[sha] = commit
    return sha
  }

  private descends(sha: string, from: string): boolean {
    return sha === from || this.commits[sha].parents.some((parent) => this.descends(parent, from))
  }

  fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input)
    const path = url.pathname.replace("/repos/destination/repo", "")
    const method = init.method ?? "GET"
    const body = init.body ? JSON.parse(String(init.body)) : undefined
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${TOKEN}` })
    expect(`${input}${init.body ?? ""}`).not.toContain(TOKEN)
    this.requests.push({ method, path })

    const [, area, kind, ...rest] = path.split("/")
    const name = rest.join("/")
    if (path === "") return Response.json({ default_branch: "main" })
    if (area === "pulls" && method === "GET") {
      expect(url.searchParams.get("head")).toBe(`destination:${BRANCH}`)
      return Response.json(this.openPull ? [this.pullJson(this.openPull)] : [])
    }
    if (area === "pulls") {
      expect(body).toMatchObject({ head: BRANCH, base: "main" })
      if (this.openPull) return new Response("{}", { status: 422 })
      this.pulls.push({ number: this.pulls.length + 1, open: true })
      return Response.json(this.pullJson(this.pulls.at(-1)!))
    }
    if (kind === "matching-refs") return Response.json(this.refs[BRANCH] ? [{ ref: `refs/${name}`, object: { sha: this.refs[BRANCH] } }] : [])
    if (kind === "ref") return Response.json({ object: { sha: this.refs[name.replace("heads/", "")] } })
    if (kind === "commits" && method === "GET") return Response.json({ tree: { sha: `tree:${this.commits[name].chart}` } })
    if (kind === "trees") {
      expect(body.tree).toEqual([{ path: "chart.svg", mode: "100644", type: "blob", content: expect.any(String) }])
      this.treeBase = body.base_tree
      return Response.json({ sha: `tree:${body.tree[0].content}` })
    }
    if (kind === "commits") {
      expect(this.treeBase, "every other file is kept").toBe(`tree:${this.commits[body.parents.at(-1)].chart}`)
      return Response.json({ sha: this.commit({ chart: body.tree.replace("tree:", ""), parents: body.parents, message: body.message }) })
    }
    if (kind === "refs") {
      const branch = (method === "PATCH" ? name : body.ref.replace("refs/", "")).replace("heads/", "")
      expect(branch, "only the chart's own branch is written").toBe(BRANCH)
      expect(body.force ?? false, "history is never overwritten").toBe(false)
      if (method === "PATCH" && !this.descends(body.sha, this.refs[branch])) return new Response("{}", { status: 422 })
      this.refs[branch] = body.sha
      return Response.json({})
    }
    throw new Error(`unexpected request: ${method} ${path}`)
  }

  private pullJson = ({ number }: Pull) => ({ html_url: `https://github.com/destination/repo/pull/${number}`, head: { sha: this.refs[BRANCH] } })
}

const step = gen.oneOf<{ do: "publish" | "elsewhere"; chart: string } | { do: "merge"; tidy: boolean } | { do: "close"; tidy: boolean }>([
  gen.constantFrom("a", "b", "c").map((chart) => ({ do: "publish" as const, chart })),
  gen.constantFrom("a", "b").map((chart) => ({ do: "elsewhere" as const, chart })),
  gen.tuple(gen.constantFrom<"merge" | "close">("merge", "close"), gen.bool()).map(([d, tidy]) => ({ do: d, tidy })),
])

propTest("whatever happened to the last pull request, the next chart gets one", property(gen.array(step, { minLength: 1, maxLength: 10 }), async (steps) => {
  const github = new FakeGitHub()
  vi.stubGlobal("fetch", github.fetch)
  for (const s of steps) {
    if (s.do === "elsewhere") {
      github.refs.main = github.commit({ chart: s.chart, parents: [github.refs.main], message: "by hand" })
    } else if (s.do === "merge" || s.do === "close") {
      if (!github.openPull) continue
      if (s.do === "merge") github.refs.main = github.commit({ ...github.commits[github.refs[BRANCH]], parents: [github.refs.main] })
      github.openPull.open = false
      if (s.tidy) delete github.refs[BRANCH]
    } else {
      const main = github.refs.main
      const before = github.openPull
      const published = github.commits[before ? github.refs[BRANCH] : main].chart
      github.requests = []
      writeFileSync(join(directory, "chart.svg"), s.chart)
      const result = await publishChartPullRequest("destination/repo", TOKEN, [join(directory, "chart.svg")], "chore: update star chart [skip ci]")

      expect(github.refs.main, "the default branch is left alone").toBe(main)
      expect(result.committed).toBe(s.chart !== published)
      expect(result.url).toBe(github.openPull ? `https://github.com/destination/repo/pull/${github.openPull.number}` : "")
      if (before) expect(github.openPull, "an open pull request is reused").toBe(before)
      if (result.committed) {
        expect(github.commits[github.refs[BRANCH]]).toMatchObject({ chart: s.chart, message: "chore: update star chart" })
      } else {
        expect(github.requests.filter((r) => r.method !== "GET").map((r) => r.path), "nothing is written").toEqual(["/git/trees"])
      }
    }
  }
}))

propTest("a refused request says what to do without showing the token", property(gen.constantFrom(401, 403, 404, 500), async (status) => {
  vi.stubGlobal("fetch", async () => Response.json({}, { status }))
  writeFileSync(join(directory, "chart.svg"), "a")
  const error: Error = await publishChartPullRequest("destination/repo", TOKEN, [join(directory, "chart.svg")], "update").then(() => null, (e) => e)
  expect(error.message).toContain(String(status))
  expect(error.message.includes("pull-requests: write")).toBe(status === 403)
  expect(error.message).not.toContain(TOKEN)
}))

propTest("a file outside the checkout is refused before GitHub hears of it", property(gen.constantFrom("../outside.svg", "/etc/passwd", "a/../../b.svg", ".."), async (path) => {
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  const absolute = path.startsWith("/") ? path : join(directory, path)
  await expect(publishChartPullRequest("destination/repo", TOKEN, [absolute], "update")).rejects.toThrow("inside the checked-out repository")
  expect(fetch).not.toHaveBeenCalled()
}))

propTest("the Action reads star history with its own token", property(gen.int({ min: 0, max: 99 }), async (stars) => {
  const requests: [string, RequestInit][] = []
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    requests.push([url, init])
    return Response.json([{ week: 1609632000, total: stars, days: [stars, 0, 0, 0, 0, 0, 0] }])
  })
  expect((await getStarHistory("public", "repo", TOKEN)).total).toBe(stars)
  expect(requests).toEqual([[
    "https://api.github.com/repos/public/repo/stargazers/history?per_page=30&page=1",
    { headers: expect.objectContaining({ "X-GitHub-Api-Version": "2026-03-10", Authorization: `Bearer ${TOKEN}` }) },
  ]])
}))
