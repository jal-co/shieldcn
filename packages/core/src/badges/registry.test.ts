/**
 * shieldcn
 * badges/registry.test
 *
 * The registry says which badges exist and which variants each may use. The
 * route, the validator and the builder's dropdown all have to agree with it.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect } from "vitest"
import { ALL_VARIANTS, allowedVariants, allowedVariantsForPath, REGISTRY, resolveTopic } from "./registry"
import { resolveVariant, validateBadgeRequest } from "./validate"

const topics = REGISTRY.flatMap((provider) => provider.topics.map((topic) => ({ provider, topic })))
const anyTopic = gen.constantFrom(...topics)
const variant = gen.constantFrom<string | undefined>(...ALL_VARIANTS, undefined)
const madeUp = gen.constantFrom("sparkly", "flat", "subtle", "")
const everyTopic = { maxRuns: topics.length * 3 }

propTest("each provider names a topic once, with a real example and real variants", property(gen.constantFrom(...REGISTRY), (provider) => {
  const names = provider.topics.map((t) => t.topic)
  expect(new Set(names).size).toBe(names.length)
  for (const topic of provider.topics) {
    expect(topic.example).not.toEqual([])
    expect([...ALL_VARIANTS]).toEqual(expect.arrayContaining([...(topic.variants ?? [])]))
  }
}).withOptions({ maxRuns: REGISTRY.length * 3 }))

propTest("a topic's example leads back to it", property(anyTopic, ({ provider, topic }) => {
  if (!provider.freeform) expect(resolveTopic(provider.provider, topic.example)?.topic).toBe(topic.topic)
}).withOptions(everyTopic))

propTest("the route, the validator and the builder allow the same variants", property(anyTopic, variant, madeUp, ({ provider, topic }, v, bad) => {
  const { provider: name } = provider
  const resolved = resolveTopic(name, topic.example)!
  const allowed: readonly string[] = allowedVariants(resolved)
  const ok = v === undefined || allowed.includes(v)

  const request = validateBadgeRequest(name, topic.example, v)
  expect(request.ok).toBe(ok)
  if (!ok) expect(request).toMatchObject({ code: "unsupported-variant", message: expect.stringContaining(`${name}/${resolved.topic}`) })
  expect(resolveVariant(name, topic.example, v)).toBe(ok ? (v ?? "default") : "default")
  expect(allowedVariantsForPath(`/${[name, ...topic.example].join("/")}.svg`)).toEqual(allowed)

  expect(resolveVariant(name, topic.example, bad)).toBe("default")
}).withOptions(everyTopic))

propTest("a provider the registry doesn't know isn't held back", property(gen.int({ min: 0, max: 999 }), variant, (n, v) => {
  const provider = `not-a-provider-${n}`
  expect(resolveTopic(provider, ["x"])).toBeNull()
  expect(validateBadgeRequest(provider, ["x"], v).ok).toBe(true)
  expect(resolveVariant(provider, ["x"], v)).toBe(v ?? "default")
  expect(allowedVariantsForPath(`/${provider}/x.svg`)).toEqual(ALL_VARIANTS)
}))

const name = gen.stringOf(gen.constantFrom(..."xyz"), { minLength: 1, maxLength: 6 })
const githubTopic = gen.constantFrom("stars", "ci", "forks", "license")

propTest("a GitHub topic may come before or after the repository", property(githubTopic, name, name, (topic, owner, repo) => {
  expect(resolveTopic("github", [topic, owner, repo])?.topic).toBe(topic)
  expect(resolveTopic("github", [owner, repo, topic])?.topic).toBe(topic)
  // A status badge says pass or fail with its color, so a brand can't take it.
  expect(allowedVariantsForPath(`/github/${owner}/${repo}/${topic}.svg`).includes("branded")).toBe(topic !== "ci")
}))

propTest("a path with no topic uses the provider's default, or none", property(name, (pkg) => {
  expect(resolveTopic("npm", [pkg])?.topic).toBe("v")
  expect(resolveTopic("badge", [pkg])?.topic).toBe("*")
  expect(resolveTopic("reddit", [pkg])).toBeNull()
  expect(validateBadgeRequest("reddit", [pkg], "branded").ok).toBe(true)
  expect(allowedVariantsForPath("/flag/in.svg")).not.toContain("branded")
  expect(allowedVariantsForPath(`/group/npm/${pkg}+github/stars/a/b.svg`)).toEqual(ALL_VARIANTS)
}))
