/**
 * shieldcn
 * badges/png-route.test
 *
 * PNGs are drawn from the SVG by resvg, which is set up once per process and
 * shared by every kind of image. In production it loads from disk.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { afterAll, beforeAll, expect, vi } from "vitest"
import { get, pngSize } from "../test-route"

beforeAll(() => vi.stubEnv("NODE_ENV", "production"))
afterAll(() => vi.unstubAllEnvs())

const word = gen.stringOf(gen.constantFrom(..."abcé✓09"), { minLength: 1, maxLength: 8 }).map(encodeURIComponent)
const image = gen.oneOf<string>([
  word.map((w) => `/badge/${w}-value-blue.png`),
  word.map((w) => `/header/surface.png?title=${w}&width=400&height=200`),
  word.map((w) => `/chart/json.png?values=1,5,3&title=${w}&width=400&height=200`),
])

propTest("every kind of image can be a PNG, one after another", property(gen.array(image, { minLength: 1, maxLength: 3 }), async (paths) => {
  for (const path of paths) {
    const [width, height] = await pngSize(await get(path))
    if (path.includes("width=400")) expect([width, height]).toEqual([400, 200])
    else expect(width).toBeGreaterThan(height)
  }
}).withOptions({ maxRuns: 12 }))
