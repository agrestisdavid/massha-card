// Chooses phone, tablet or wide layout from card width with hysteresis at the breakpoints.

import type { LayoutSetting } from "../../types.ts";

/** Card width (px) from which the columns take their full widths. */
export const WIDE_MIN_PX = 1200;
/** Card width (px) from which `auto` shows three columns instead of the phone layout. */
export const TABLET_MIN_PX = 720;
/** A mode is left only this far (px) below its threshold. */
export const MODE_HYSTERESIS_PX = 24;

export type LayoutMode = "phone" | "tablet" | "wide";

const RANK: Record<LayoutMode, number> = { phone: 0, tablet: 1, wide: 2 };

/** Mode for `width` without hysteresis. */
export function modeForWidth(width: number): LayoutMode {
  if (width >= WIDE_MIN_PX) return "wide";
  if (width >= TABLET_MIN_PX) return "tablet";
  return "phone";
}

/**
 * Mode for `width` given the current mode: up at the plain thresholds, down only below
 * threshold − MODE_HYSTERESIS_PX.
 */
export function modeWithHysteresis(width: number, previous: LayoutMode | undefined): LayoutMode {
  const plain = modeForWidth(width);
  if (!previous || RANK[plain] >= RANK[previous]) return plain;
  const lowered = modeForWidth(width + MODE_HYSTERESIS_PX);
  return RANK[lowered] < RANK[previous] ? lowered : previous;
}

/**
 * Mode of the card for its `layout` setting and measured width (undefined or 0: not measured
 * yet, e.g. a card in a hidden view).
 * - `phone`: always the phone layout.
 * - `auto`: by width; unmeasured = the previous mode, else phone.
 * - `wide`: wide or tablet by width (narrower than a tablet stays tablet); unmeasured = the
 *   previous mode, else wide.
 */
export function pickMode(setting: LayoutSetting, width: number | undefined, previous: LayoutMode | undefined): LayoutMode {
  if (setting === "phone") return "phone";
  const measured = typeof width === "number" && Number.isFinite(width) && width > 0;
  if (setting === "wide") {
    if (!measured) return previous && previous !== "phone" ? previous : "wide";
    const mode = modeWithHysteresis(width, previous === "phone" ? undefined : previous);
    return mode === "phone" ? "tablet" : mode;
  }
  if (!measured) return previous ?? "phone";
  return modeWithHysteresis(width, previous);
}

/** True for the two three-column modes. */
export function isColumnsMode(mode: LayoutMode | undefined): mode is "tablet" | "wide" {
  return mode === "wide" || mode === "tablet";
}
