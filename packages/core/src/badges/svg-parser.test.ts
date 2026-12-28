/**
 * shieldcn
 * badges/svg-parser.test
 *
 * Anyone can pass an SVG as a logo. Its drawings have to come through, and
 * nothing else in it may: no handler, script, link or style.
 */

import { gen, property, type Gen } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect } from "vitest"
import { decodeSvgDataUri, parseSvg } from "./svg-parser"

const size = gen.int({ min: 1, max: 24 })

/** An element's markup, and the path it should become. */
interface Drawing { tag: string; attrs: string; path: string }

const drawing: Gen<Drawing> = gen.tuple(gen.constantFrom("path", "rect", "circle", "ellipse", "line", "polygon"), size, size, size, size)
  .map(([tag, a, b, c, d]) => {
    const attrsAndPath = {
      path: [`d="M${a} ${b}L${c} ${d}"`, `M${a} ${b}L${c} ${d}`],
      rect: [`x="${a}" y="${b}" width="${c}" height="${d}"`, `M${a},${b}h${c}v${d}h-${c}z`],
      circle: [`cx="${a}" cy="${b}" r="${c}"`, `M${a - c},${b}a${c},${c} 0 1,0 ${c * 2},0a${c},${c} 0 1,0 -${c * 2},0`],
      ellipse: [`cx="${a}" cy="${b}" rx="${c}" ry="${d}"`, `M${a - c},${b}a${c},${d} 0 1,0 ${c * 2},0a${c},${d} 0 1,0 -${c * 2},0`],
      line: [`x1="${a}" y1="${b}" x2="${c}" y2="${d}"`, `M${a},${b}L${c},${d}`],
      polygon: [`points="${a},${b} ${c},${d}"`, `M${a},${b}L${c},${d}Z`],
    } satisfies Record<typeof tag, [string, string]>
    const [attrs, path] = attrsAndPath[tag]
    return { tag, attrs, path }
  })

const drawings = gen.array(drawing, { minLength: 1, maxLength: 4 })
const viewBox = gen.tuple(size, size).map(([w, h]) => `0 0 ${w} ${h}`)
const draw = (box: string, drawn: Drawing[], extra: { attr?: string; element?: string } = {}) =>
  `<svg viewBox="${box}">${drawn.map((s) => `<${s.tag} ${s.attrs} ${extra.attr ?? ""}/>${extra.element ?? ""}`).join("")}</svg>`
const sorted = (paths: string[]) => [...paths].sort()

propTest("every shape becomes the path it draws", property(viewBox, drawings, (box, drawn) => {
  const { icon, isStroke } = parseSvg(draw(box, drawn))!
  expect(icon.viewBox).toBe(box)
  expect(sorted(icon.paths ?? [icon.path])).toEqual(sorted(drawn.map((s) => s.path)))
  expect(icon.path).toBe((icon.paths ?? [icon.path]).join(" "))
  expect(isStroke).toBe(false)
}))

propTest("a path keeps its shape whatever attributes come first", property(gen.constantFrom<string>('fill="red"', 'class="a"', "transform='none'", 'id="logo"', 'data-id="M0 0L9 9"'), (attr) => {
  expect(parseSvg(`<svg viewBox="0 0 24 24"><path ${attr} d="M1 1L2 2"/></svg>`)?.icon.path).toBe("M1 1L2 2")
}))

propTest("a rectangle keeps its size and place whatever attributes come first", property(gen.constantFrom('stroke-width="9"', 'rx="0"', 'data-x="9"', 'data-height="9"'), (attr) => {
  const parsed = parseSvg(`<svg ${attr} width="10" height="20"><rect ${attr} width="4" height="5"/></svg>`)
  expect(parsed?.icon).toMatchObject({ viewBox: "0 0 10 20", path: "M0,0h4v5h-4z" })
}))

const EVIL = "alert(document.cookie)"
const evilAttr = gen.constantFrom(
  `onload="${EVIL}"`, `onclick='${EVIL}'`, `style="fill:url(javascript:${EVIL})"`, `href="javascript:${EVIL}"`, `xlink:href="javascript:${EVIL}"`,
)
const evilElement = gen.constantFrom(
  `<script>${EVIL}</script>`, `<style>*{x:url(${EVIL})}</style>`, `<a href="javascript:${EVIL}"></a>`, `<evil d="${EVIL}"/>`,
  `<foreignObject><body onload="${EVIL}"></body></foreignObject>`, `<image href="${EVIL}"/>`, `<text>${EVIL}</text>`,
)

propTest("nothing but the shapes gets through", property(viewBox, drawings, evilAttr, evilElement, (box, drawn, attr, element) => {
  expect(parseSvg(draw(box, drawn, { attr, element }))).toEqual(parseSvg(draw(box, drawn)))
  expect(parseSvg(`<svg viewBox="${box}">${element}</svg>`)).toBeNull()
}))

propTest("a number followed by anything else is only the number", property(size, size, size, (x, y, r) => {
  const circle = (cx: string) => parseSvg(`<svg><circle cx="${cx}" cy="${y}" r="${r}"/></svg>`)
  expect(circle(`${x}) ${EVIL}; (`)).toEqual(circle(String(x)))
  expect(circle(EVIL)).toBeNull()
}))

propTest("an icon counts as line art only when nothing in it is filled", property(
  drawings.map((all) => all.filter((s) => s.tag !== "rect")), size, gen.option(gen.constantFrom("currentColor", "#e11d48"), { nil: null }),
  (drawn, width, fill, cx) => {
    cx.assume(drawn.length > 0)
    const attr = `stroke="currentColor" stroke-width="${width}" ${fill ? `fill="${fill}"` : ""}`
    const parsed = parseSvg(draw("0 0 24 24", drawn, { attr }).replace("<svg", '<svg fill="none"'))!
    expect(parsed.isStroke).toBe(fill === null)
    expect(parsed.icon.strokeWidth).toBe(fill === null ? width : undefined)
    expect(parsed.icon.path).toBe(parseSvg(draw("0 0 24 24", drawn))!.icon.path)
  },
))

const text = gen.string({ minLength: 1, maxLength: 30, charset: "unicode" }).map((s) => `<svg><text>${s.replace(/[\n\r\u2028\u2029]/g, "")}</text></svg>`)

propTest("a data URI decodes to the SVG in it", property(text, (svg, cx) => {
  cx.assume(svg.isWellFormed())
  expect(decodeSvgDataUri(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`)).toBe(svg)
  expect(decodeSvgDataUri(`data:image/svg+xml,${encodeURIComponent(svg)}`)).toBe(svg)
  expect(decodeSvgDataUri(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`)).toBe(svg)
}))

propTest("broken data and other image types never throw", property(gen.string({ maxLength: 20, charset: "ascii_printable" }), (junk) => {
  expect(() => decodeSvgDataUri(`data:image/svg+xml;base64,${junk}`)).not.toThrow()
  expect(() => decodeSvgDataUri(`data:image/svg+xml,${junk}`)).not.toThrow()
  expect(decodeSvgDataUri(`data:image/png;base64,${junk}`)).toBeNull()
  expect(() => parseSvg(junk)).not.toThrow()
}))
