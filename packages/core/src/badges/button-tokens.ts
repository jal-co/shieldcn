/**
 * shieldcn
 * lib/badges/button-tokens
 *
 * Exact shadcn Button design tokens resolved to hex values.
 *
 * These are the computed CSS values from the shadcn Button component for
 * each variant × size combo. By using these tokens in Satori, the rendered
 * SVG badges are pixel-identical to `<Button>` in the browser.
 *
 * Dark mode values are used by default (README badges typically appear on
 * dark backgrounds). Light mode available via `?mode=light`.
 */

import type { BadgeSize } from "./types"

// ---------------------------------------------------------------------------
// Resolved shadcn CSS variable values (oklch → hex)
// ---------------------------------------------------------------------------

export interface ModeColors {
  primary: string
  primaryForeground: string
  secondary: string
  secondaryForeground: string
  destructive: string
  destructiveForeground: string
  accent: string
  accentForeground: string
  background: string
  foreground: string
  border: string
  input: string
  muted: string
  mutedForeground: string
}

export const darkMode: ModeColors = {
  primary: "#fafafa",             // oklch(0.985 0 0)
  primaryForeground: "#18181b",   // oklch(0.205 0.025 264)
  secondary: "#27272a",           // oklch(0.27 0.025 264)
  secondaryForeground: "#fafafa", // oklch(0.985 0 0)
  destructive: "#dc2626",         // oklch(0.63 0.19 23.03) — approx
  destructiveForeground: "#ffffff",
  accent: "#27272a",              // oklch(0.27 0.025 264)
  accentForeground: "#fafafa",    // oklch(0.985 0 0)
  background: "#09090b",          // oklch(0.145 0.025 264)
  foreground: "#fafafa",          // oklch(0.985 0 0)
  border: "#27272a",              // oklch(0.27 0.025 264)
  input: "#27272a",
  muted: "#27272a",
  mutedForeground: "#a1a1aa",     // oklch(0.72 0 0)
}

export const lightMode: ModeColors = {
  primary: "#18181b",             // oklch(0.205 0.025 264)
  primaryForeground: "#fafafa",   // oklch(0.985 0 0)
  secondary: "#f4f4f5",           // oklch(0.94 0.01 264)
  secondaryForeground: "#18181b", // oklch(0.205 0.025 264)
  destructive: "#dc2626",
  destructiveForeground: "#ffffff",
  accent: "#f4f4f5",
  accentForeground: "#18181b",
  background: "#fafafa",          // oklch(0.99 0 0)
  foreground: "#18181b",          // oklch(0.145 0.025 264)
  border: "#e4e4e7",              // oklch(0.91 0.01 264)
  input: "#e4e4e7",
  muted: "#f4f4f5",
  mutedForeground: "#71717a",     // oklch(0.46 0.02 264)
}

// ---------------------------------------------------------------------------
// Button variant styles — maps variant name to resolved inline styles
// ---------------------------------------------------------------------------

export interface ButtonStyle {
  bg: string
  fg: string
  border?: string        // if set, renders a 1px border
  borderRadius: number   // px
}

/**
 * WCAG 2.1 relative luminance.
 * Returns 0 (black) to 1 (white).
 */
function wcagLuminance(hex: string): number {
  const r = parseInt(hex.substring(0, 2), 16) / 255
  const g = parseInt(hex.substring(2, 4), 16) / 255
  const b = parseInt(hex.substring(4, 6), 16) / 255
  if (isNaN(r) || isNaN(g) || isNaN(b)) return 0
  const sr = r <= 0.03928 ? r / 12.92 : ((r + 0.055) / 1.055) ** 2.4
  const sg = g <= 0.03928 ? g / 12.92 : ((g + 0.055) / 1.055) ** 2.4
  const sb = b <= 0.03928 ? b / 12.92 : ((b + 0.055) / 1.055) ** 2.4
  return 0.2126 * sr + 0.7152 * sg + 0.0722 * sb
}

/**
 * Check if a hex color (without #) needs dark text for WCAG AA contrast.
 * Uses actual WCAG contrast ratio instead of a simple luminance threshold.
 * White text (#fff) needs the bg to be dark enough; dark text (#18181b) needs it light enough.
 */
function isLightHex(hex: string): boolean {
  const bgLum = wcagLuminance(hex)
  // Contrast ratio of white text on this bg
  const whiteContrast = (1.05) / (bgLum + 0.05)
  // Contrast ratio of dark text (#18181b ≈ lum 0.033) on this bg
  const darkLum = wcagLuminance("18181b")
  const darkContrast = (bgLum + 0.05) / (darkLum + 0.05)
  // Pick whichever gives better contrast; prefer dark text on ties
  return darkContrast >= whiteContrast
}

export function getButtonStyle(
  variant: string,
  mode: ModeColors,
  brandColor?: string,
  secondaryColor?: string
): ButtonStyle {
  const r = 6 // rounded-md = 0.375rem ≈ 6px
  const isLightMode = mode.background === lightMode.background

  switch (variant) {
    case "default":
      return { bg: mode.primary, fg: mode.primaryForeground, borderRadius: r }
    case "secondary": {
      // A brand's second palette color (color2) overrides the neutral secondary
      // background, with contrast-aware text — same treatment as branded.
      if (secondaryColor) {
        return {
          bg: `#${secondaryColor}`,
          fg: isLightHex(secondaryColor) ? "#18181b" : "#ffffff",
          borderRadius: r,
        }
      }
      return { bg: mode.secondary, fg: mode.secondaryForeground, borderRadius: r }
    }
    case "destructive":
      return { bg: mode.destructive, fg: mode.destructiveForeground, borderRadius: r }
    case "outline":
      return {
        bg: "transparent",
        fg: isLightMode ? mode.foreground : mode.accentForeground,
        border: isLightMode ? "#d4d4d8" : "#3f3f46",
        borderRadius: r,
      }
    case "ghost":
      return { bg: "transparent", fg: mode.accentForeground, borderRadius: r }
    case "branded": {
      // Use brand color as background with contrast-aware text
      const brandBg = brandColor ? `#${brandColor}` : mode.primary
      const brandFg = brandColor ? (isLightHex(brandColor) ? "#18181b" : "#ffffff") : mode.primaryForeground
      return { bg: brandBg, fg: brandFg, borderRadius: r }
    }
    default:
      return { bg: mode.primary, fg: mode.primaryForeground, borderRadius: r }
  }
}

// ---------------------------------------------------------------------------
// Button size styles — maps size name to resolved inline styles
// ---------------------------------------------------------------------------

export interface ButtonSize {
  height: number         // px
  paddingX: number       // px
  fontSize: number       // px
  gap: number            // gap between icon and text, px
  iconSize: number       // px
}

export function getButtonSize(size: BadgeSize): ButtonSize {
  switch (size) {
    case "xs":
      return { height: 24, paddingX: 8, fontSize: 12, gap: 4, iconSize: 12 }
    case "sm":
      return { height: 32, paddingX: 12, fontSize: 14, gap: 6, iconSize: 16 }
    case "md":
      return { height: 36, paddingX: 16, fontSize: 14, gap: 8, iconSize: 16 }
    case "lg":
      return { height: 40, paddingX: 24, fontSize: 14, gap: 8, iconSize: 16 }
  }
}
