/**
 * shieldcn
 * badges/sponsors-route.test
 *
 * /sponsors/{login}: which sponsors are shown and in which tier. The list comes
 * from GitHub's API, or from the public page when there is no token for it; the
 * featured ones are only ever on the page.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterEach, beforeEach, expect, vi } from "vitest"
import { parseFeaturedSponsors, parseSponsorsWall } from "../providers/github"
import { AVATAR, get, getSvg } from "../test-route"

beforeEach(() => {
  vi.stubEnv("SPONSORS_GITHUB_TOKEN", "ghp_test")
  vi.stubEnv("GITHUB_TOKEN", "")
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

// Lists are cached by account, so each run asks about one of its own.
let run = 0

const avatar = (login: string, i = 0) => `<img src="https://avatars.githubusercontent.com/u/${i}?${i % 2 ? "s=60&v=4" : "v=4"}" alt="@${login}">`
const page = ({ featured = [], current = [], past = [] }: Record<string, string[]>) =>
  [
    avatar("maintainer"),
    featured.length ? `<h4>Featured sponsors</h4>${featured.map(avatar).join("")}` : "",
    current.length ? `<h4>Current sponsors ${current.length}</h4>${current.map(avatar).join("")}` : "",
    past.length ? `<h4>Past sponsors</h4>${past.map(avatar).join("")}` : "",
    `<h4>Featured work</h4>${avatar("notasponsor")}`,
  ].join("")

interface Account { logins: string[] | null; featured?: string[]; total?: number }

/** GitHub for one account. `logins: null` is an account that doesn't exist. */
function stubGitHub({ logins, featured = [], total }: Account) {
  const listTokens: string[] = []
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "https://api.github.com/graphql") {
      listTokens.push((init!.headers as Record<string, string>).Authorization)
      return Response.json({ data: { repositoryOwner: logins && {
        __typename: "User",
        sponsors: {
          totalCount: total ?? logins.length,
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: logins.map((login, i) => ({ __typename: "User", login, name: null, avatarUrl: `https://avatars.githubusercontent.com/u/${i}?s=160`, url: `https://github.com/${login}` })),
        },
      } } })
    }
    if (url.startsWith("https://github.com/sponsors/")) {
      return logins ? new Response(page({ featured, current: logins }), { headers: { "content-type": "text/html" } }) : new Response("", { status: 404 })
    }
    if (url.startsWith("https://avatars.githubusercontent.com/")) return new Response(AVATAR, { headers: { "content-type": "image/png" } })
    return new Response("", { status: 404 })
  })
  return { login: `acct${run++}`, listTokens }
}

const linked = (svg: string) => [...svg.matchAll(/<a href="https:\/\/github\.com\/([^"]+)"/g)].map((match) => match[1])
const logins = gen.int({ min: 1, max: 8 }).map((n) => Array.from({ length: n }, (_, i) => `sponsor${i}`))
/** A choice from the sponsors, by position. */
const some = gen.array(gen.int({ min: 0, max: 7 }), { maxLength: 3 }).map((at) => [...new Set(at)])
const pick = (all: string[], at: number[]) => at.filter((i) => i < all.length).map((i) => all[i])

propTest("every public sponsor is listed, and private ones only counted", property(logins, gen.int({ min: 0, max: 5 }), gen.bool(), async (all, hidden, at) => {
  const { login, listTokens } = stubGitHub({ logins: all, total: all.length + hidden })
  const res = await get(`/sponsors/${at ? "@" : ""}${login}.json`)
  expect(res.status).toBe(200)
  const body = await res.json()
  expect(body).toMatchObject({ type: "sponsors", login, totalCount: all.length + hidden, publicCount: all.length })
  expect(body.sponsors.map((s: { login: string }) => s.login)).toEqual(all)
  expect(listTokens).toEqual(["Bearer ghp_test"])

  const svg = await getSvg(`/sponsors/${login}.svg`)
  expect(linked(svg)).toEqual(all)
  expect(svg).toContain("data:image/png;base64,")
  expect(svg).not.toContain("https://avatars.githubusercontent.com/")
}).withOptions({ maxRuns: 30 }))

propTest("each sponsor is drawn once, in the tier it was given", property(logins, some, some, gen.option(gen.constantFrom("featured", "sponsors", "featured,sponsors"), { nil: null }), async (all, featuredAt, specialAt, tiers) => {
  const featured = pick(all, featuredAt)
  const special = pick(all, specialAt)
  const { login } = stubGitHub({ logins: all, featured })
  const query = new URLSearchParams()
  if (special.length) query.set("special", special.join(","))
  if (tiers) query.set("tiers", tiers)

  // Sponsors pinned in the URL replace the ones featured on GitHub.
  const top = special.length ? special : featured
  const rest = all.filter((l) => !top.includes(l))
  const showsTop = !tiers || tiers.includes("featured")
  const showsRest = !tiers || tiers.includes("sponsors")
  expect((await (await get(`/sponsors/${login}.json?${query}`)).json()).featured).toEqual(top)

  const svg = await getSvg(`/sponsors/${login}.svg?${query}`)
  expect(linked(svg)).toEqual([...(showsTop ? top : []), ...(showsRest ? rest : [])])
  expect(svg.includes("Special Sponsors")).toBe(showsTop && special.length > 0)
  expect(svg.includes("Featured Sponsors")).toBe(showsTop && !special.length && featured.length > 0)

  const line = await getSvg(`/sponsors/${login}.svg?${query}&separator=line`)
  expect(linked(line)).toEqual(linked(svg))
  expect(line).not.toMatch(/(Special|Featured) Sponsors/)
}).withOptions({ maxRuns: 40 }))

propTest("the title is on the side asked for", property(gen.constantFrom(["left", "start"], ["center", "middle"], ["right", "end"]), async ([side, anchor]) => {
  const { login } = stubGitHub({ logins: ["a"] })
  expect(await getSvg(`/sponsors/${login}.svg?titleAlign=${side}`)).toMatch(new RegExp(`<text[^>]*text-anchor="${anchor}"[^>]*font-size="26"`))
}).withOptions({ maxRuns: 9 }))

propTest("nobody to show is a calm card, not a red badge", property(gen.constantFrom<string[] | null>(null, []), async (none) => {
  const { login } = stubGitHub({ logins: none })
  const svg = await getSvg(`/sponsors/${login}.svg`)
  expect(svg).toContain("No public sponsors")
  expect(svg.toLowerCase()).not.toContain("#dc2626")
  expect(linked(svg)).toEqual([])
}).withOptions({ maxRuns: 6 }))

propTest("without a token the list comes from the public page", property(logins, async (all) => {
  vi.stubEnv("SPONSORS_GITHUB_TOKEN", "")
  const { login, listTokens } = stubGitHub({ logins: all })
  const body = await (await get(`/sponsors/${login}.json`)).json()
  expect(body.sponsors.map((s: { login: string }) => s.login)).toEqual(all)
  expect(listTokens).toEqual([])
}).withOptions({ maxRuns: 15 }))

const name = gen.stringOf(gen.constantFrom(..."abAB0-"), { minLength: 1, maxLength: 6 }).map((s) => `x${s}`)
const names = gen.array(gen.frequency([[5, name], [1, gen.constantFrom("maintainer", "Maintainer")]]), { maxLength: 8 })
/** GitHub logins ignore case: the first spelling of each, without the account itself. */
const distinct = (all: string[]) =>
  all.filter((l, i) => l.toLowerCase() !== "maintainer" && all.findIndex((other) => other.toLowerCase() === l.toLowerCase()) === i)

propTest("each section of the page is read on its own", property(names, names, names, (featured, current, past) => {
  const html = page({ featured, current, past })
  const wall = parseSponsorsWall(html, "maintainer")
  expect(wall.sponsors.map((s) => s.login)).toEqual(distinct(current))
  expect(wall.totalCount).toBe(distinct(current).length)
  for (const { avatarUrl } of wall.sponsors) expect(new URL(avatarUrl).searchParams.get("s")).toBe("160")
  expect(parseFeaturedSponsors(html, "maintainer")).toEqual(distinct(featured).map((l) => l.toLowerCase()))
}))
