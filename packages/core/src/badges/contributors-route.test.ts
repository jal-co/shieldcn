/**
 * shieldcn
 * badges/contributors-route.test
 *
 * /contributors/{owner}/{repo}: who is shown, and that their avatars are inside
 * the image, since an image in a README can't load others.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterEach, expect, vi } from "vitest"
import { getGitHubContributorsList } from "../providers/github"
import { AVATAR, get, getSvg } from "../test-route"

afterEach(() => vi.unstubAllGlobals())

// Lists are cached by repository, so each run asks about one of its own.
let run = 0
const newRepo = () => `acme/repo${run++}`

interface Person { login: string; contributions: number; type: "User" | "Bot" }

/** GitHub, where the list of contributors is whatever `list` answers. */
function stubGitHub(list: () => Response) {
  vi.stubGlobal("fetch", async (url: string) => {
    const repo = /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/?]+)$/.exec(url)
    if (repo) return repo[1].startsWith("missing/") ? new Response("", { status: 404 }) : Response.json({ full_name: repo[1] })
    if (url.includes("/contributors?")) return list()
    if (url.startsWith("https://avatars.githubusercontent.com/")) return new Response(AVATAR, { headers: { "content-type": "image/png" } })
    return new Response("", { status: 404 })
  })
}
const stubPeople = (people: Person[]) =>
  stubGitHub(() => Response.json(people.map((p, i) => ({ ...p, avatar_url: `https://avatars.githubusercontent.com/u/${i}?v=4`, html_url: `https://github.com/${p.login}` }))))

const people = gen.array(gen.tuple(gen.int({ min: 1, max: 500 }), gen.bool()), { maxLength: 12 }).map((all) =>
  all.map(([contributions, bot], i): Person => (bot ? { login: `bot${i}[bot]`, contributions, type: "Bot" } : { login: `dev${i}`, contributions, type: "User" }))
    .sort((a, b) => b.contributions - a.contributions),
)

propTest("the people shown are the ones the URL asks for, most active first", property(
  people, gen.bool(), gen.option(gen.int({ min: 1, max: 500 }), { nil: null }), gen.option(gen.int({ min: 1, max: 12 }), { nil: null }),
  async (all, bots, min, limit) => {
    stubPeople(all)
    const repo = newRepo()
    const query = new URLSearchParams({ bots: String(bots) })
    if (min) query.set("min", String(min))
    if (limit) query.set("limit", String(limit))
    const shown = all.filter((p) => (bots || p.type === "User") && p.contributions >= (min ?? 0)).slice(0, limit ?? 60)

    const res = await get(`/contributors/${repo}.json?${query}`)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ type: "contributors", owner: "acme", repo: repo.split("/")[1], totalShown: shown.length })
    expect(body.contributors.map((c: Person) => c.login)).toEqual(shown.map((p) => p.login))

    const svg = await getSvg(`/contributors/${repo}.svg?${query}`)
    expect(svg.match(/<a href=/g) ?? []).toHaveLength(shown.length)
    expect(svg.includes("data:image/png;base64,")).toBe(shown.length > 0)
    expect(svg).not.toContain("https://avatars.githubusercontent.com/")
    expect(svg).toContain('aria-label="Contributors — GitHub contributors"')
    expect(svg.includes("No contributors to show")).toBe(shown.length === 0)
  },
).withOptions({ maxRuns: 40 }))

propTest("a repository with nobody to show is a calm card, not a red badge", property(
  gen.constantFrom<[string, () => Response]>(
    ["missing", () => Response.json([])],
    ["acme", () => new Response("oops", { status: 500 })],
    ["acme", () => new Response("<<not json>>")],
  ),
  async ([owner, list]) => {
    stubGitHub(list)
    const repo = `${owner}/none${run++}`
    const svg = await getSvg(`/contributors/${repo}.svg`)
    expect(svg).toContain("No contributors to show")
    expect(svg.toLowerCase()).not.toContain("#dc2626")
    expect((await get(`/contributors/${repo}.json`)).status).toBe(404)
    // A failure mustn't look like an empty list, or it would replace the last good one.
    expect(await getGitHubContributorsList(...(repo.split("/") as [string, string]))).toBeNull()
  },
).withOptions({ maxRuns: 15 }))

propTest("a path without a repository is a bad request", property(gen.constantFrom("/contributors", "/contributors/onlyowner"), async (path) => {
  expect((await get(`${path}.json`)).status).toBe(400)
  expect(await getSvg(`${path}.svg`)).toContain("Provide a GitHub owner and repo")
}))
