/**
 * shieldcn
 * providers/skills.test
 *
 * skills.sh installs, and a skill's place on each leaderboard. A place is
 * counted over the pages before it, up to the tenth.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterEach, expect, vi } from "vitest"
import { formatCount } from "../format"

vi.mock("@vercel/oidc", () => ({ getVercelOidcToken: async () => null }))

afterEach(() => vi.unstubAllGlobals())

interface Skill { source: string; skillId: string; installs: number }

const API_VERSIONS = {
  v1: (data: Skill[], hasMore: boolean) => ({ data, pagination: { hasMore } }),
  legacy: (skills: Skill[], hasMore: boolean) => ({ skills, hasMore }),
}

/** The provider with an empty cache, asking a skills.sh with `pages` on one board, nothing on the others, and direct lookups if `direct`. */
function stubSkills(view: string, pages: Skill[][], { version = "v1", direct = false }: { version?: keyof typeof API_VERSIONS; direct?: boolean } = {}) {
  vi.stubGlobal("fetch", async (raw: string) => {
    const url = new URL(raw)
    if (url.pathname !== "/api/v1/skills") {
      const skill = pages.flat().find((s) => url.pathname === `/api/v1/skills/${s.source}/${s.skillId}`)
      return direct && skill ? Response.json(skill) : Response.json({ error: "not_found" }, { status: 404 })
    }
    const page = Number(url.searchParams.get("page"))
    const board = url.searchParams.get("view") === view ? pages : []
    return Response.json(API_VERSIONS[version](board[page] ?? [], page < board.length - 1))
  })
  vi.resetModules()
  return import("./skills")
}

const sizes = gen.array(gen.int({ min: 1, max: 4 }), { minLength: 1, maxLength: 12 })
/** Pages of skills, no two alike, though some share a name or a source. */
const board = (pageSizes: number[]): Skill[][] => {
  let n = 0
  return pageSizes.map((size) =>
    Array.from({ length: size }, () => ({ source: `owner/repo${n % 3}`, skillId: `skill${Math.floor(n / 3)}`, installs: 1234 * n++ })),
  )
}
const BOARDS = [
  ["all-time", "skill rank", "getSkillsRank"],
  ["trending", "trending", "getSkillsTrending"],
  ["hot", "hot", "getSkillsHot"],
] as const

propTest("a skill's place counts everyone before it, on its own board", property(
  gen.constantFrom(...BOARDS), sizes, gen.int({ min: 0, max: 47 }), gen.constantFrom<keyof typeof API_VERSIONS>("v1", "legacy"),
  async ([view, label, badge], pageSizes, pick, version) => {
    const pages = board(pageSizes)
    const { [badge]: place } = await stubSkills(view, pages, { version })
    const all = pages.flat()
    const at = pick % all.length
    const { source, skillId } = all[at]
    const [owner, repo] = source.split("/")
    const reachable = at < pages.slice(0, 10).flat().length

    expect(await place(owner, repo, skillId)).toEqual(
      reachable ? { label, value: `#${at + 1}`, link: `https://www.skills.sh/${source}/${skillId}` } : null,
    )
    expect(await place(owner, "elsewhere", skillId)).toBeNull()
  },
))

propTest("installs come from the skill itself, or from the leaderboard without it", property(sizes, gen.int({ min: 0, max: 47 }), gen.bool(), async (pageSizes, pick, direct) => {
  // Ten requests are allowed at once, and the direct lookup is the first of them.
  const pages = board(pageSizes.slice(0, 9))
  const { getSkillsInstalls } = await stubSkills("all-time", pages, { direct })
  const { source, skillId, installs } = pages.flat()[pick % pages.flat().length]
  const [owner, repo] = source.split("/")
  expect(await getSkillsInstalls(owner, repo, skillId)).toEqual({
    label: "installs", value: formatCount(installs), link: `https://www.skills.sh/${source}/${skillId}`,
  })
  expect(await getSkillsInstalls(owner, repo, "missing")).toBeNull()
}))
