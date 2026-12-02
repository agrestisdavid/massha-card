// Resolves card height and grid options for panel, sections and masonry dashboards.

import { isColumnsMode, type LayoutMode } from "./mode.ts";

/** Phone layout: height per width (portrait phone; 390 px wide → 761 px high). */
export const PHONE_HEIGHT_PER_WIDTH = 1.95;
/** Three columns: width per height (16:10; 1280 px wide → 800 px high). */
export const COLUMNS_WIDTH_PER_HEIGHT = 1.6;
/**
 * Lower bound of the card's height, and of the phone layout's own height: 6 rows of a sections
 * view (6 × 64 − 8 px), the same as `min_rows`. Phone: home link 52 + mini player 64 +
 * navigation bar 56 px = 172 px of bars, 204 px for the content (search field and two to three
 * rows).
 */
export const MIN_HEIGHT_PX = 376;
/**
 * Lower bound of the three-column layout's own height: the side column with the home link
 * (73 px) and all six entries (332 px), the player bar (89 px) and the card's border (2 px)
 * need 496 px (measured in the preview); 504 px = 8 rows of a sections view. Below it the side
 * column would scroll (with a fixed number of rows that is the dashboard's choice).
 */
export const MIN_HEIGHT_COLUMNS_PX = 504;
/** Height of Home Assistant's toolbar when it cannot be measured (`--header-height`). */
export const HEADER_HEIGHT_FALLBACK_PX = 56;
/**
 * Kept free of the window besides the toolbar: a sections view keeps 24 px above its first row and
 * 24 px below its last one (`--ha-view-sections-row-gap`, hui-sections-view `.container`), so a
 * view with only this card does not scroll.
 */
export const VIEWPORT_MARGIN_PX = 48;
/** Width assumed before the card could measure itself (layout editor, masonry before layout). */
export const REFERENCE_WIDTH_PHONE_PX = 390;
export const REFERENCE_WIDTH_COLUMNS_PX = 1280;
/** Width changes below this keep the height (see above). */
export const SIZE_WIDTH_TOLERANCE_PX = 24;

/**
 * Sections view (hui-grid-section, frontend 20261028.8): a row is 56 px plus an 8 px gap; a card
 * with a number of rows is `rows × 64 − 8` px high (`.card.fit-rows`).
 */
const GRID_ROW_PX = 64;
const GRID_GAP_PX = 8;
/** At least 6 rows (376 px, MIN_HEIGHT_PX) when the dashboard sets rows. */
export const GRID_MIN_ROWS = 6;
/**
 * At least one column of a sections view (12 grid columns per `column_span`): such a column is at
 * least 320 px wide (`--ha-view-sections-column-min-width`), the narrowest width the phone layout
 * supports. Fewer columns would squeeze it below that.
 */
export const GRID_MIN_COLUMNS = 12;
/** Masonry view: rows of 50 px (getCardSize()). */
export const CARD_SIZE_ROW_PX = 50;

/** Grid options of the card (LovelaceGridOptions of the frontend). */
export interface GridOptions {
  columns?: number | "full";
  rows?: number | "auto";
  min_columns?: number;
  max_columns?: number;
  min_rows?: number;
  max_rows?: number;
}

/** The card's own grid options: full width, height of its own (rows "auto"). */
export function cardGridOptions(): GridOptions & { columns: "full"; rows: "auto" } {
  return { columns: "full", min_columns: GRID_MIN_COLUMNS, rows: "auto", min_rows: GRID_MIN_ROWS };
}

const multiply = (value: unknown, by: number): number | string | undefined =>
  typeof value === "number" ? value * by : typeof value === "string" ? value : undefined;

/**
 * Grid options of the dashboard config: `grid_options`, else the older `layout_options`
 * (grid_columns × 3, grid_rows), like hui-card.getConfigGridOptions().
 */
export function configGridOptions(config: { grid_options?: unknown; layout_options?: unknown } | undefined): GridOptions {
  const grid = config?.grid_options;
  if (grid && typeof grid === "object") return grid as GridOptions;
  const legacy = config?.layout_options as Record<string, unknown> | undefined;
  if (!legacy || typeof legacy !== "object") return {};
  const out: Record<string, unknown> = {
    columns: multiply(legacy.grid_columns, 3),
    max_columns: multiply(legacy.grid_max_columns, 3),
    min_columns: multiply(legacy.grid_min_columns, 3),
    rows: legacy.grid_rows,
    max_rows: legacy.grid_max_rows,
    min_rows: legacy.grid_min_rows,
  };
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  return out as GridOptions;
}

function clamp(value: number, min: number | undefined, max: number | undefined): number {
  let v = value;
  if (typeof min === "number") v = Math.max(v, min);
  if (typeof max === "number") v = Math.min(v, max);
  return v;
}

/**
 * What a section makes of the options, as hui-grid-section does: hui-card mixes
 * `{ ...card options, ...dashboard options }`, computeCardGridSize() clamps numbers to their
 * min/max ("full" and "auto" stay). Defaults: 12 columns, rows "auto".
 */
export function computeGridSize(card: GridOptions, dashboard: GridOptions): { columns: number | "full"; rows: number | "auto" } {
  const merged = { ...card, ...dashboard };
  const rows = merged.rows ?? "auto";
  const columns = merged.columns ?? 12;
  return {
    rows: typeof rows === "number" ? clamp(rows, merged.min_rows, merged.max_rows) : rows,
    columns: typeof columns === "number" ? clamp(columns, merged.min_columns, merged.max_columns) : columns,
  };
}

/** Height (px) of a section card with `rows` rows. */
export function rowsHeight(rows: number): number {
  return rows * GRID_ROW_PX - GRID_GAP_PX;
}

/** "720px" / "720" → 720; anything else (80vh, calc(…)) → undefined. */
export function parsePx(value: string | undefined): number | undefined {
  const match = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/.exec(value ?? "");
  return match ? Number(match[1]) : undefined;
}

/**
 * Highest height that fits the window below Home Assistant's toolbar; undefined while the window
 * height is unknown.
 */
export function viewportCap(viewportHeight: number | undefined, headerHeight: number | undefined): number | undefined {
  if (typeof viewportHeight !== "number" || !Number.isFinite(viewportHeight) || viewportHeight <= 0) return undefined;
  const header = typeof headerHeight === "number" && Number.isFinite(headerHeight) && headerHeight >= 0 ? headerHeight : HEADER_HEIGHT_FALLBACK_PX;
  return viewportHeight - header - VIEWPORT_MARGIN_PX;
}

/**
 * Height (px, whole) that follows the width: 1.95 × width (phone) or width / 1.6 (columns), at
 * most the window below the toolbar, at least MIN_HEIGHT_PX (phone) or MIN_HEIGHT_COLUMNS_PX.
 * Unmeasured width: a typical one of the mode (390 or 1280 px).
 */
export function autoHeight(mode: LayoutMode, width: number | undefined, viewportHeight?: number, headerHeight?: number): number {
  const columns = isColumnsMode(mode);
  const measured = typeof width === "number" && Number.isFinite(width) && width > 0;
  const w = measured ? width : columns ? REFERENCE_WIDTH_COLUMNS_PX : REFERENCE_WIDTH_PHONE_PX;
  const proportional = columns ? w / COLUMNS_WIDTH_PER_HEIGHT : w * PHONE_HEIGHT_PER_WIDTH;
  const cap = viewportCap(viewportHeight, headerHeight);
  const capped = cap === undefined ? proportional : Math.min(proportional, cap);
  return Math.round(Math.max(columns ? MIN_HEIGHT_COLUMNS_PX : MIN_HEIGHT_PX, capped));
}

export interface SizeInputs {
  mode: LayoutMode;
  /** Width the height follows (px); undefined or 0: not measured yet. */
  width?: number;
  /** window.innerHeight (px). */
  viewportHeight?: number;
  /** Height of Home Assistant's toolbar (px); undefined: HEADER_HEIGHT_FALLBACK_PX. */
  headerHeight?: number;
  /** In a panel view (hui-card `layout` "panel", older releases `isPanel`). */
  panelView?: boolean;
  /** In a section (hui-card `layout` "grid"): its rows after computeGridSize(). */
  rows?: number | "auto";
  /** `panel_height` of the config (normalized CSS length). */
  panelHeight?: string;
}

type HeightSource = "panel-view" | "rows" | "panel_height" | "auto";

export interface CardHeight {
  source: HeightSource;
  /** The dashboard gives the height (panel view, fixed rows): the card fills it. */
  fill: boolean;
  /** Height in px where known (rows, own px heights); undefined: panel view, panel_height like 80vh. */
  px: number | undefined;
  /** The card's own height as a CSS length (`--massha-card-height`); undefined when it fills. */
  css: string | undefined;
}

/** Height of the card from its width, the window, the mode, the rows of a section or the panel view. */
export function cardHeight(input: SizeInputs): CardHeight {
  if (input.panelView) return { source: "panel-view", fill: true, px: undefined, css: undefined };
  if (typeof input.rows === "number") return { source: "rows", fill: true, px: rowsHeight(input.rows), css: undefined };
  if (input.panelHeight) return { source: "panel_height", fill: false, px: parsePx(input.panelHeight), css: input.panelHeight };
  const px = autoHeight(input.mode, input.width, input.viewportHeight, input.headerHeight);
  return { source: "auto", fill: false, px, css: `${px}px` };
}

/**
 * getCardSize() (masonry view, layout editor): the height in rows of 50 px; where the height is
 * not known in px (panel view, panel_height like 80vh) the height that follows the width.
 */
export function cardSize(height: CardHeight, input: SizeInputs): number {
  const px = height.px ?? autoHeight(input.mode, input.width, input.viewportHeight, input.headerHeight);
  return Math.max(1, Math.ceil(Math.max(px, MIN_HEIGHT_PX) / CARD_SIZE_ROW_PX));
}

/**
 * Width the height follows, given the previous one: the first measurement, then only changes of
 * at least SIZE_WIDTH_TOLERANCE_PX (or `force`, e.g. on a mode switch). Unmeasured keeps it.
 */
export function nextSizeWidth(previous: number | undefined, width: number | undefined, force = false): number | undefined {
  if (typeof width !== "number" || !Number.isFinite(width) || width <= 0) return previous;
  if (previous === undefined || force) return width;
  return Math.abs(width - previous) >= SIZE_WIDTH_TOLERANCE_PX ? width : previous;
}
