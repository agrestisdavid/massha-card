// Contrast arithmetic for the theme-derived colors of the card. Pure functions:
// sRGB color-mix() as the browser computes it (premultiplied alpha), compositing over the card
// and the WCAG contrast ratio. Used by contrast.test.ts and contrast-report.ts.

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Parses #rgb, #rrggbb, rgb(…) and rgba(…). */
export function parseColor(value: string): Rgba {
  const v = value.trim().toLowerCase();
  if (v === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
  if (hex) {
    let h = hex[1]!;
    if (h.length === 3) h = [...h].map((c) => c + c).join("");
    const n = Number.parseInt(h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const fn = /^rgba?\(([^)]+)\)$/.exec(v);
  if (fn) {
    const parts = fn[1]!.split(/[\s,/]+/).filter(Boolean).map(Number);
    return { r: parts[0]!, g: parts[1]!, b: parts[2]!, a: parts[3] ?? 1 };
  }
  throw new Error(`unsupported color ${value}`);
}

/** color-mix(in srgb, a pa%, b) with the other share for b (premultiplied, like CSS). */
export function mix(a: Rgba, pa: number, b: Rgba): Rgba {
  const wa = pa / 100;
  const wb = 1 - wa;
  const alpha = a.a * wa + b.a * wb;
  if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const ch = (x: number, y: number) => (x * a.a * wa + y * b.a * wb) / alpha;
  return { r: ch(a.r, b.r), g: ch(a.g, b.g), b: ch(a.b, b.b), a: alpha };
}

/** Paints a (possibly translucent) color over an opaque background. */
export function over(top: Rgba, bottom: Rgba): Rgba {
  const a = top.a;
  return { r: top.r * a + bottom.r * (1 - a), g: top.g * a + bottom.g * (1 - a), b: top.b * a + bottom.b * (1 - a), a: 1 };
}

function luminance(c: Rgba): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** WCAG contrast ratio of two opaque colors. */
export function contrast(a: Rgba, b: Rgba): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function hex(c: Rgba): string {
  const h = (v: number) => Math.round(v).toString(16).padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

export interface ThemeColors {
  card: string;
  secondaryBackground: string;
  primary: string;
  primaryText: string;
  secondaryText: string;
  textPrimary: string;
  divider: string;
}

export interface Shares {
  surfaceText: number;
  railText: number;
  chipTint: number;
  tabTint: number;
}

export interface ContrastRow {
  /** Surface (search field, chips, placeholders, rows, menus) against the card. */
  surfaceToCard: number;
  /** Old surface (secondary background) against the card, for comparison. */
  oldSurfaceToCard: number;
  primaryTextOnSurface: number;
  secondaryTextOnSurface: number;
  /** Rail of sliders and progress against the card, and the old divider rail. */
  railToCard: number;
  oldRailToCard: number;
  /** Pressed chip: text (--primary-text-color) on the accent tint over the surface. */
  chipTextOnTint: number;
  /** Pressed chip filled with the accent and --text-primary-color (the rejected variant). */
  chipFilledText: number;
  /** Old pressed chip text: 62 % accent mixed into the text color, on the tint. */
  oldChipText: number;
  /** Active tab: label on the tinted pill over the card; tint against the card. */
  tabLabelOnPill: number;
  tabPillToCard: number;
  /** Accent as text on the card (not used by the UI). */
  primaryAsTextOnCard: number;
  /** Secondary text on the card (menus, fields, placeholders). */
  secondaryTextOnCard: number;
  /** Secondary text on the selected speaker row (accent tint over the card). */
  secondaryTextOnSelectedRow: number;
  /** Focus indicator: the text-color ring and the accent ring against the card. */
  focusTextRingToCard: number;
  focusAccentRingToCard: number;
  /** Pressed chip: its text-color ring against the tint. */
  pressedRingOnTint: number;
}

/** Accent share of the selected speaker row (speakers/styles.ts). */
export const SELECTED_ROW_TINT_PCT = 5;

/** All contrast values of one theme for the given shares (percentages). */
export function themeContrast(theme: ThemeColors, shares: Shares): ContrastRow {
  const card = over(parseColor(theme.card), { r: 255, g: 255, b: 255, a: 1 });
  const secondary = over(parseColor(theme.secondaryBackground), card);
  const text = parseColor(theme.primaryText);
  const text2 = over(parseColor(theme.secondaryText), card);
  const primary = parseColor(theme.primary);
  const onPrimary = parseColor(theme.textPrimary);
  // --massha-surface: color-mix(in srgb, secondary-background, primary-text N%)
  const surface = over(mix(secondary, 100 - shares.surfaceText, text), card);
  const rail = over(mix(text, shares.railText, { r: 0, g: 0, b: 0, a: 0 }), card);
  const oldRail = over(parseColor(theme.divider), card);
  const chipTint = over(mix(primary, shares.chipTint, surface), card);
  const oldChipText = mix(primary, 62, text);
  const tabPill = over(mix(primary, shares.tabTint, { r: 0, g: 0, b: 0, a: 0 }), card);
  return {
    surfaceToCard: contrast(surface, card),
    oldSurfaceToCard: contrast(secondary, card),
    primaryTextOnSurface: contrast(over(text, surface), surface),
    secondaryTextOnSurface: contrast(over(text2, surface), surface),
    railToCard: contrast(rail, card),
    oldRailToCard: contrast(oldRail, card),
    chipTextOnTint: contrast(over(text, chipTint), chipTint),
    chipFilledText: contrast(over(onPrimary, primary), over(primary, card)),
    oldChipText: contrast(over(oldChipText, chipTint), chipTint),
    tabLabelOnPill: contrast(over(text, tabPill), tabPill),
    tabPillToCard: contrast(tabPill, card),
    primaryAsTextOnCard: contrast(over(primary, card), card),
    secondaryTextOnCard: contrast(text2, card),
    secondaryTextOnSelectedRow: contrast(
      over(parseColor(theme.secondaryText), over(mix(primary, SELECTED_ROW_TINT_PCT, { r: 0, g: 0, b: 0, a: 0 }), card)),
      over(mix(primary, SELECTED_ROW_TINT_PCT, { r: 0, g: 0, b: 0, a: 0 }), card),
    ),
    focusTextRingToCard: contrast(over(text, card), card),
    focusAccentRingToCard: contrast(over(primary, card), card),
    pressedRingOnTint: contrast(over(text, chipTint), chipTint),
  };
}

/** Theme colors from a dev/themes.js entry (CSS variables). */
export function fromVars(vars: Record<string, string>): ThemeColors {
  const get = (name: string) => {
    const value = vars[name];
    if (!value) throw new Error(`missing ${name}`);
    return value;
  };
  return {
    card: vars["--ha-card-background"] ?? get("--card-background-color"),
    secondaryBackground: get("--secondary-background-color"),
    primary: get("--primary-color"),
    primaryText: get("--primary-text-color"),
    secondaryText: get("--secondary-text-color"),
    textPrimary: get("--text-primary-color"),
    divider: get("--divider-color"),
  };
}
