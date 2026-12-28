/**
 * shieldcn
 * providers/github.test
 *
 * The sponsor count. Zero sponsors is an answer; an account that doesn't exist
 * and a failed request are not.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterEach, expect, vi } from "vitest"
import { clearBackoff } from "../cache"
import { formatCount } from "../format"
import { getGitHubSponsors } from "./github"

afterEach(() => vi.unstubAllGlobals())

const login = gen.stringOf(gen.constantFrom(..."abc09-"), { minLength: 1, maxLength: 12 })

/** GitHub's GraphQL API, giving one answer to every query. */
function stubGraphQL(answer: () => Response) {
  const asked: string[] = []
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    expect([url, init?.method]).toEqual(["https://api.github.com/graphql", "POST"])
    asked.push(JSON.parse(String(init!.body)).variables.login)
    return answer()
  })
  return asked
}

propTest("an account's sponsors are counted, none included", property(
  login, gen.constantFrom("User", "Organization"), gen.oneOf(gen.int({ min: 0, max: 50 }), gen.int({ min: 0, max: 5_000_000 })),
  async (name, type, count) => {
    const asked = stubGraphQL(() => Response.json({ data: { repositoryOwner: { __typename: type, sponsors: { totalCount: count } } } }))
    expect(await getGitHubSponsors(name)).toEqual({ label: "Sponsors", value: formatCount(count), link: `https://github.com/sponsors/${name}` })
    expect(asked).toEqual([name])
  },
))

propTest("no account, or no answer, is no badge", property(
  login,
  gen.constantFrom<() => Response>(
    () => Response.json({ data: { repositoryOwner: null } }),
    () => Response.json({ data: null, errors: [{ message: "boom" }] }),
    () => new Response("oops", { status: 500 }),
    () => new Response("<html>"),
  ),
  async (name, answer) => {
    stubGraphQL(answer)
    expect(await getGitHubSponsors(name)).toBeNull()
    await clearBackoff("github")
  },
))

// GraphQL reports a used-up quota as a 200, so the status alone doesn't show it.
propTest("a used-up quota stops further requests", property(login, gen.int({ min: 1, max: 5 }), async (name, more) => {
  await clearBackoff("github")
  const asked = stubGraphQL(() =>
    Response.json({ data: null, errors: [{ type: "RATE_LIMITED" }] }, { headers: { "x-ratelimit-remaining": "0" } }),
  )
  for (let i = 0; i <= more; i++) expect(await getGitHubSponsors(name)).toBeNull()
  expect(asked).toHaveLength(1)
  await clearBackoff("github")
}))
