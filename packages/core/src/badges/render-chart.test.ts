/**
 * shieldcn
 * badges/render-chart.test
 *
 * A chart has to be a valid image for whatever data it gets: one point, equal
 * values, no dates, a log scale over zero.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect } from "vitest"
import { escapeXml, hex, mode, typedWord, validSvg } from "../test-route"
import { renderChart, resolveAccent, type ChartPoint } from "./render-chart"
import { themes } from "./themes"

const value = gen.oneOf(gen.int({ min: 0, max: 1_000_000 }), gen.int({ min: -50, max: 50 }), gen.constantFrom(0, 0.5, 1e12))
const DAY = 86_400_000
const points = gen.tuple(gen.array(value, { maxLength: 30 }), gen.bool()).map(([values, dated]): ChartPoint[] =>
  values.map((v, i) => (dated ? { value: v, date: new Date(1.6e12 + i * 30 * DAY).toISOString() } : { value: v })),
)
const size = gen.tuple(gen.int({ min: 200, max: 2000 }), gen.int({ min: 120, max: 1200 }))
const ticks = gen.option(gen.int({ min: 2, max: 10 }), { nil: undefined })
const bound = gen.option(value, { nil: undefined })

propTest("any data draws a valid chart at the size asked for", property(
  gen.array(points, { maxLength: 3 }), size, mode, gen.bool(), gen.bool(), ticks, bound, bound,
  (all, [width, height], m, area, log, tickCount, yMin, yMax) => {
    const svg = validSvg(renderChart({
      title: "a/b", width, height, mode: m, area, yScale: log ? "log" : "linear", xTicks: tickCount, yTicks: tickCount, yMin, yMax,
      series: all.map((p, i) => ({ label: `s${i}`, points: p, color: "#3b82f6" })),
    }))
    expect(svg).toContain(`width="${width}"`)
    expect(svg).toContain(`height="${height}"`)
  },
))

propTest("titles and labels are text, never markup", property(typedWord, typedWord, typedWord, (title, subtitle, label) => {
  const series = [label, `${label}2`].map((l) => ({ label: l, points: [{ value: 1 }, { value: 2 }], color: "#3b82f6" }))
  const svg = validSvg(renderChart({ title, subtitle, series, width: 800, height: 400, mode: "dark", area: true }))
  for (const text of [title, subtitle, label]) expect(svg).toContain(escapeXml(text))
}).example(["<script>&\"", "x", "y"]))

propTest("more ticks mean more axis labels", property(gen.int({ min: 2, max: 10 }), gen.int({ min: 2, max: 12 }), (yTicks, xTicks) => {
  const pts = Array.from({ length: 30 }, (_, i) => ({ value: i * 100, date: new Date(1.6e12 + i * 30 * DAY).toISOString() }))
  const svg = renderChart({ title: "t", series: [{ label: "v", points: pts, color: "#3b82f6" }], width: 1200, height: 600, mode: "dark", area: true, yTicks, xTicks, yMin: 0, yMax: 3000 })
  expect(svg.match(/<text /g)!.length).toBeGreaterThanOrEqual(yTicks + xTicks)
}))

propTest("an accent is the color, else the theme, else blue", property(gen.constantFrom(...Object.keys(themes)), hex, (theme, color) => {
  expect(resolveAccent(theme, color)).toBe(`#${color}`)
  expect(resolveAccent(theme, null)).toMatch(/^#[0-9a-f]{6}$/)
  expect(resolveAccent(theme, "nope")).toBe(resolveAccent(theme, null))
  expect(resolveAccent(null, null)).toBe("#3b82f6")
}))
