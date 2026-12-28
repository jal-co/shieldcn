/**
 * shieldcn CLI
 * src/detect.test
 *
 * `parseGithubUrl` decides which repository the CLI inspects, and
 * `extractShieldsIoUrls` feeds the migration prompt.
 */

import { expect } from "vitest"
import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { extractShieldsIoUrls, parseGithubUrl } from "./detect.js"

const nameChar = gen.constantFrom(..."abcXYZ019-_")
const owner = gen.stringOf(nameChar, { minLength: 1, maxLength: 8 })
const repo = gen
  .tuple(owner, gen.constantFrom("", ".js", ".github"))
  .map(([name, suffix]) => name + suffix)

const WAYS_TO_WRITE_A_REPO = {
  shorthand: (o: string, r: string) => `${o}/${r}`,
  "shorthand.git": (o: string, r: string) => `${o}/${r}.git`,
  https: (o: string, r: string) => `https://github.com/${o}/${r}`,
  http: (o: string, r: string) => `http://github.com/${o}/${r}`,
  "no scheme": (o: string, r: string) => `github.com/${o}/${r}`,
  "uppercase host": (o: string, r: string) => `https://GitHub.com/${o}/${r}`,
  "trailing slash": (o: string, r: string) => `https://github.com/${o}/${r}/`,
  "https .git": (o: string, r: string) => `https://github.com/${o}/${r}.git`,
  "deep link": (o: string, r: string) => `https://github.com/${o}/${r}/tree/main/src`,
  query: (o: string, r: string) => `https://github.com/${o}/${r}?tab=readme#top`,
}

propTest(
  "parseGithubUrl finds the same repository however it is written",
  property(
    owner,
    repo,
    gen.constantFrom(...Object.entries(WAYS_TO_WRITE_A_REPO)),
    gen.constantFrom("", " ", "\n"),
    (o, r, [, write], padding) => {
      expect(parseGithubUrl(padding + write(o, r) + padding)).toEqual({
        owner: o,
        repo: r,
        url: `https://github.com/${o}/${r}`,
      })
    },
  )
    .example(["facebook", "react", ["shorthand", WAYS_TO_WRITE_A_REPO["shorthand"]], ""])
    .example(["vercel", "next.js", ["https .git", WAYS_TO_WRITE_A_REPO["https .git"]], ""]),
)

propTest(
  "parseGithubUrl rejects every host that isn't github.com",
  property(
    gen.constantFrom("gitlab.com", "github.com.evil.dev", "notgithub.com", "raw.github.com", "github.co"),
    owner,
    repo,
    (host, o, r) => {
      expect(parseGithubUrl(`https://${host}/${o}/${r}`)).toEqual({
        error: "URL must be a github.com repository",
      })
    },
  ),
)

propTest(
  "parseGithubUrl rejects a github.com URL without a repository",
  property(owner, gen.constantFrom("", "/"), (o, slash) => {
    expect(parseGithubUrl(`https://github.com/${o}${slash}`)).toEqual({
      error: "Could not parse owner/repo from URL",
    })
  }),
)

propTest(
  "parseGithubUrl asks for a URL when the input is blank",
  property(gen.stringOf(gen.constantFrom(" ", "\t", "\n"), { maxLength: 5 }), (blank) => {
    expect(parseGithubUrl(blank)).toEqual({ error: "URL is required" })
  }),
)

propTest(
  "parseGithubUrl answers any input with a repository or an error, never a throw",
  property(gen.string({ maxLength: 40, charset: "unicode" }), (input) => {
    const result = parseGithubUrl(input)
    if ("error" in result) expect(result.error).not.toBe("")
    else expect(result.url).toBe(`https://github.com/${result.owner}/${result.repo}`)
  }).example(["not a url"]),
)

const shieldsUrl = gen
  .tuple(gen.constantFrom("npm/v", "github/stars/a", "badge"), owner, gen.constantFrom("", "?style=flat"))
  .map(([path, name, query]) => `https://img.shields.io/${path}/${name}${query}`)

const WAYS_TO_EMBED: ((url: string) => string)[] = [
  (url) => `![b](${url})`,
  (url) => `<img src="${url}">`,
  (url) => `<img src='${url}'>`,
  (url) => `plain ${url} text`,
  (url) => `<${url}>`,
]

propTest(
  "extractShieldsIoUrls returns each embedded URL once, in order, without delimiters",
  property(
    gen.array(gen.tuple(shieldsUrl, gen.constantFrom(...WAYS_TO_EMBED)), { maxLength: 6 }),
    (embeds) => {
      const readme = ["# Title", "[docs](https://example.com/x)", ...embeds.map(([url, embed]) => embed(url))].join("\n")
      expect(extractShieldsIoUrls(readme)).toEqual([...new Set(embeds.map(([url]) => url))])
    },
  ),
)
