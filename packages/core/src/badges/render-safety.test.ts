/**
 * shieldcn
 * badges/render-safety.test
 *
 * No size override may reach Satori out of bounds, and a Satori failure has to
 * end in an error badge or an error, never a loop.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect, vi } from "vitest"

const satori = vi.hoisted(() => vi.fn())
vi.mock("satori", () => ({ default: satori }))

import { BADGE_DIM_BOUNDS, clampBadgeDim, renderBadge } from "./render"
import type { BadgeConfig } from "./types"

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>'
const config: BadgeConfig = {
  label: "test", value: "42", style: "default",
  colors: { labelBg: "#000000", labelFg: "#ffffff", valueBg: "#000000", valueFg: "#ffffff", border: "#000000" },
}
const key = gen.constantFrom(...Object.keys(BADGE_DIM_BOUNDS))
const anyNumber = gen.oneOf<number>([gen.int({ min: -300, max: 300 }), gen.constantFrom(1e9, -1e9, 0.5, NaN, Infinity, -Infinity)])

propTest("a size is moved to the nearest bound, and nonsense to the smallest", property(key, anyNumber, (k, n) => {
  const [min, max] = BADGE_DIM_BOUNDS[k]
  const clamped = clampBadgeDim(k, n)
  if (n >= min && n <= max) expect(clamped).toBe(n)
  else expect(clamped).toBe(Number.isFinite(n) && n > max ? max : min)
}))

propTest("no height gets to Satori out of bounds", property(anyNumber, async (height) => {
  satori.mockReset().mockResolvedValue(SVG)
  await renderBadge({ ...config, height })
  const [min, max] = BADGE_DIM_BOUNDS.height
  const drawn = satori.mock.calls[0][1].height
  expect(drawn).toBeGreaterThanOrEqual(min)
  expect(drawn).toBeLessThanOrEqual(max)
}))

propTest("a failed render is tried once more as an error badge", property(gen.int({ min: 0, max: 3 }), async (failures) => {
  satori.mockReset().mockResolvedValue(SVG)
  for (let i = 0; i < failures; i++) satori.mockRejectedValueOnce(new Error("satori exploded"))
  const rendered = renderBadge(config)
  if (failures < 2) expect(await rendered).toContain("<svg")
  else await expect(rendered).rejects.toThrow("satori exploded")
  expect(satori).toHaveBeenCalledTimes(Math.min(failures + 1, 2))
}))
