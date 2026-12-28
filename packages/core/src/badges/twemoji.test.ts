/**
 * shieldcn
 * badges/twemoji.test
 *
 * An emoji logo has to resolve to the file name Twemoji gives its artwork.
 */

import { gen, property } from "@anomaly/tear/pbt"
import { propTest } from "@anomaly/tear/pbt/vitest"
import { expect } from "vitest"
import { isTwemojiLogo, twemojiCodepoint } from "./twemoji"

const face = gen.oneOf(gen.int({ min: 0x1f600, max: 0x1f64f }), gen.int({ min: 0x1f680, max: 0x1f6c5 }), gen.constantFrom(0x2764, 0x2615))
const letter = gen.int({ min: 0x1f1e6, max: 0x1f1ff })
const ZWJ = 0x200d
const emoji = gen.oneOf<number[]>([
  face.map((c) => [c]),
  gen.tuple(letter, letter),
  gen.tuple(face, face).map(([a, b]) => [a, ZWJ, b]),
  gen.tuple(face, face).map(([a, b]) => [a, 0xfe0f, ZWJ, b]), // inside a joined emoji the selector counts
])
const idOf = (points: number[]) => points.map((p) => p.toString(16)).join("-")

propTest("an emoji, typed or as codepoints, names its artwork", property(emoji, (points) => {
  const char = String.fromCodePoint(...points)
  for (const logo of [char, `twemoji:${char}`, `twemoji:${idOf(points)}`, `twemoji:${idOf(points).toUpperCase()}`]) {
    expect(isTwemojiLogo(logo)).toBe(true)
    expect(twemojiCodepoint(logo)).toBe(idOf(points))
  }
}).example([[0x1f468, ZWJ, 0x1f4bb]]))

propTest("the variation selector is dropped from a single emoji", property(face, (point) => {
  expect(twemojiCodepoint(String.fromCodePoint(point, 0xfe0f))).toBe(idOf([point]))
}))

const slug = gen.stringOf(gen.constantFrom(..."abcXYZ0123-."), { maxLength: 12 })

propTest("other kinds of logo aren't taken for emoji", property(gen.constantFrom("", "ri:", "lu:", "data:image/svg+xml;base64,"), slug, (prefix, name) => {
  expect(isTwemojiLogo(prefix + name)).toBe(false)
  expect(twemojiCodepoint("twemoji:")).toBeNull()
}))
