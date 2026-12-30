/**
 * shieldcn
 * src/providers/edge.test
 *
 * Verifies the Microsoft Edge Add-ons provider (version, users, rating).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { clearBackoff } from "../cache"
import { getEdgeRating, getEdgeUsers, getEdgeVersion } from "./edge"

const EXT_VALID = "lcgdmfjofmcblocogcabdpfidfbkblcd"
const EXT_NO_COUNT = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
const EXT_MISSING = "missingextensionid00000000000000"

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes(EXT_VALID)) {
        return new Response(
          JSON.stringify({
            version: "1.77.4",
            activeInstallCount: 14590573,
            averageRating: 4.5,
            ratingCount: 2708,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )
      }
      if (url.includes(EXT_NO_COUNT)) {
        return new Response(
          JSON.stringify({
            version: "1.2.2",
            activeInstallCount: 1,
            averageRating: 5,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )
      }
      return new Response("Not found", { status: 404 })
    }),
  )
})

afterEach(async () => {
  vi.unstubAllGlobals()
  await clearBackoff("edge")
})

describe("edge provider", () => {
  it("returns version, users, and rating with count", async () => {
    const v = await getEdgeVersion(EXT_VALID)
    expect(v).toEqual({
      label: "edge add-on",
      value: "v1.77.4",
      link: `https://microsoftedge.microsoft.com/addons/detail/${EXT_VALID}`,
    })

    const u = await getEdgeUsers(EXT_VALID)
    expect(u?.label).toBe("users")
    expect(u?.value).toBeTruthy()

    const r = await getEdgeRating(EXT_VALID)
    expect(r?.label).toBe("rating")
    expect(r?.value).toContain("4.5/5")
  })

  it("handles missing ratingCount gracefully", async () => {
    const r = await getEdgeRating(EXT_NO_COUNT)
    expect(r?.value).toBe("5.0/5")
  })

  it("returns null on 404", async () => {
    expect(await getEdgeVersion(EXT_MISSING)).toBeNull()
    expect(await getEdgeUsers(EXT_MISSING)).toBeNull()
    expect(await getEdgeRating(EXT_MISSING)).toBeNull()
  })
})
