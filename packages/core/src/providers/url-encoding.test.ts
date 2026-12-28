/**
 * shieldcn
 * providers/url-encoding.test
 *
 * A package name or username comes from the badge URL and goes into an upstream
 * one. Whatever it holds, it must stay one piece of that URL: it can't add a
 * path segment, a query param or a fragment. One provider per kind is checked.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterEach, beforeEach, expect, vi } from "vitest"

vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "93.184.216.34", family: 4 }] }))

import type { BadgeData } from "../badges/types"
import { getDockerPulls } from "./docker"
import { getGitHubStars } from "./github"
import { getHNKarma } from "./hackernews"
import { getNpmVersion } from "./npm"
import { getPyPIVersion } from "./pypi"
import { getRedditKarma } from "./reddit"
import { getWeblateTranslation } from "./weblate"

// Providers have a rate budget that refills with time, so each request gets its own hour.
let hour = 0
beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }))
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const PROVIDERS = new Map<string, { call: (name: string) => Promise<BadgeData | null>; body: unknown }>(Object.entries({
  npm: { call: getNpmVersion, body: { version: "1.0.0" } },
  pypi: { call: getPyPIVersion, body: { info: { version: "1.0.0" } } },
  reddit: { call: (name: string) => getRedditKarma(name, "karma"), body: { data: { link_karma: 1, comment_karma: 1 } } },
  hackernews: { call: getHNKarma, body: { karma: 42 } },
  github: { call: (name: string) => getGitHubStars(name, "repo"), body: { stargazers_count: 5 } },
  weblate: { call: (name: string) => getWeblateTranslation("weblate.example.com", name, name), body: { translated_percent: 50 } },
  // A slash separates a Docker namespace from its image, so it isn't part of a name.
  docker: { call: (name: string) => getDockerPulls(`${name.replaceAll("/", "")}/image`), body: { pull_count: 1 } },
}))

/** What a URL is made of, without its values. */
function outline(raw: string) {
  const url = new URL(raw)
  return { origin: url.origin, segments: url.pathname.split("/").length, params: [...url.searchParams.keys()], hash: url.hash }
}

let run = 0

propTest("a name can't change where an upstream request or a link goes", property(
  gen.constantFrom(...PROVIDERS.keys()),
  gen.stringOf(gen.constantFrom(..."ab/?&=#%+ .:@\\\""), { minLength: 1, maxLength: 12 }),
  async (provider, hostile) => {
    const { call, body } = PROVIDERS.get(provider)!
    const ask = async (name: string) => {
      vi.setSystemTime(hour++ * 3600_000)
      const urls: string[] = []
      vi.stubGlobal("fetch", async (url: string) => {
        urls.push(url)
        return Response.json(body)
      })
      const badge = await call(name)
      expect(urls, "the upstream was asked").not.toEqual([])
      const all = [...urls, ...(badge?.link ? [badge.link] : [])]
      const sent = provider === "docker" ? name.replaceAll("/", "") : name
      for (const url of all) expect(decodeURIComponent(url), "the name arrives as typed").toContain(sent)
      return all.map(outline)
    }
    const id = run++
    expect(await ask(`x${id}${hostile}z`)).toEqual(await ask(`y${id}z`))
  },
).example(["npm", "foo/../bar?evil=1&x=2#frag"]).example(["docker", "evil?x=1&y=2#z"]))
