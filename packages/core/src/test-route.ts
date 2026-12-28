/**
 * shieldcn
 * test-route
 *
 * What the route and renderer tests share: asking for a path the way Next.js
 * would, and checking that an answer is an image a browser can show.
 */

import { gen } from "@anomaly/tear/pbt"
import { optimize } from "svgo"
import { expect } from "vitest"
import { createBadgeHandlers } from "./route-handler"

/** GET a path through the handlers the apps mount. */
export function get(path: string, headers: Record<string, string> = {}, options = {}): Promise<Response> {
  const url = new URL(path, "https://x.dev")
  return createBadgeHandlers(options).GET(new Request(url, { headers }), {
    params: Promise.resolve({ slug: url.pathname.slice(1).split("/") }),
  })
}

/** GET an image that must be well-formed SVG, and return its source. */
export async function getSvg(path: string): Promise<string> {
  const res = await get(path)
  expect(res.status).toBe(200)
  expect(res.headers.get("Content-Type")).toBe("image/svg+xml")
  return validSvg(await res.text())
}

/** Fails on markup a browser would reject, and on a value that wasn't there. */
export function validSvg(svg: string): string {
  expect(svg).toMatch(/^<svg[\s>]/)
  expect(() => optimize(svg, { plugins: [] }), svg.slice(0, 300)).not.toThrow()
  expect(svg).not.toMatch(/NaN|undefined|Infinity/)
  return svg
}

/** A valid PNG's width and height. */
export async function pngSize(res: Response): Promise<[number, number]> {
  expect(res.headers.get("Content-Type")).toBe("image/png")
  const bytes = Buffer.from(await res.arrayBuffer())
  expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a")
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
}

export const escapeXml = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")

/** One word of anything someone may type, markup included. */
export const typedWord = gen.stringOf(gen.constantFrom(..."abcXYZ09<>&\"'/é✓-"), { minLength: 1, maxLength: 10 })

export const mode = gen.constantFrom<"dark" | "light">("dark", "light")
export const hex = gen.stringOf(gen.constantFrom(..."0123456789abcdef"), { minLength: 6, maxLength: 6 })

/** The smallest PNG an avatar can be. */
export const AVATAR = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
)
