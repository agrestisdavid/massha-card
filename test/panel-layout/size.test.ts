// Size rules of the card (pure, src/panel/layout/size.ts): full width in a section, the height
// that follows the width (phone 1.95 × width, columns 16:10), bounded by the window and a minimum;
// fixed rows, panel view and panel_height; the grid size like Home Assistant computes it.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CARD_SIZE_ROW_PX,
  COLUMNS_WIDTH_PER_HEIGHT,
  GRID_MIN_COLUMNS,
  GRID_MIN_ROWS,
  HEADER_HEIGHT_FALLBACK_PX,
  MIN_HEIGHT_COLUMNS_PX,
  MIN_HEIGHT_PX,
  PHONE_HEIGHT_PER_WIDTH,
  REFERENCE_WIDTH_COLUMNS_PX,
  REFERENCE_WIDTH_PHONE_PX,
  SIZE_WIDTH_TOLERANCE_PX,
  VIEWPORT_MARGIN_PX,
  autoHeight,
  cardGridOptions,
  cardHeight,
  cardSize,
  computeGridSize,
  configGridOptions,
  nextSizeWidth,
  parsePx,
  rowsHeight,
  viewportCap,
  type SizeInputs,
} from "../../src/panel/layout/size.ts";

/** A window so tall that only the proportion counts. */
const TALL = 5000;

describe("size constants", () => {
  it("proportions, minimum (6 rows of a section), margin and toolbar fallback", () => {
    assert.equal(PHONE_HEIGHT_PER_WIDTH, 1.95);
    assert.equal(COLUMNS_WIDTH_PER_HEIGHT, 1.6);
    assert.equal(MIN_HEIGHT_PX, 376);
    assert.equal(MIN_HEIGHT_PX, rowsHeight(GRID_MIN_ROWS), "6 rows of a section");
    assert.equal(MIN_HEIGHT_COLUMNS_PX, rowsHeight(8), "columns: 8 rows, side column with six entries and player bar (496 px)");
    assert.equal(VIEWPORT_MARGIN_PX, 48);
    assert.equal(HEADER_HEIGHT_FALLBACK_PX, 56);
    assert.equal(SIZE_WIDTH_TOLERANCE_PX, 24);
    assert.equal(GRID_MIN_COLUMNS, 12, "one column of a sections view");
    assert.deepEqual([rowsHeight(6), rowsHeight(10), rowsHeight(12)], [376, 632, 760]);
  });
});

describe("grid options (sections view)", () => {
  it("the card: full width, at least one section column, height of its own, at least 6 rows", () => {
    assert.deepEqual(cardGridOptions(), { columns: "full", min_columns: 12, rows: "auto", min_rows: 6 });
  });

  it("like hui-card + computeCardGridSize: the dashboard wins, numbers are clamped, full/auto stay", () => {
    const card = cardGridOptions();
    assert.deepEqual(computeGridSize(card, {}), { columns: "full", rows: "auto" });
    assert.deepEqual(computeGridSize(card, { rows: 6 }), { columns: "full", rows: 6 });
    assert.deepEqual(computeGridSize(card, { rows: 12, columns: "full" }), { columns: "full", rows: 12 });
    assert.deepEqual(computeGridSize(card, { rows: 4 }), { columns: "full", rows: 6 }, "min_rows 6");
    assert.deepEqual(computeGridSize(card, { rows: 4, min_rows: 2 }), { columns: "full", rows: 4 }, "the dashboard's min_rows win");
    assert.deepEqual(computeGridSize(card, { columns: 6 }), { columns: 12, rows: "auto" }, "min_columns 12");
    assert.deepEqual(computeGridSize(card, { columns: 18 }), { columns: 18, rows: "auto" });
    assert.deepEqual(computeGridSize({}, {}), { columns: 12, rows: "auto" }, "frontend defaults");
  });

  it("dashboard options: grid_options, else the older layout_options (columns × 3)", () => {
    assert.deepEqual(configGridOptions(undefined), {});
    assert.deepEqual(configGridOptions({ grid_options: { rows: 6 } }), { rows: 6 });
    assert.deepEqual(configGridOptions({ grid_options: { rows: 6 }, layout_options: { grid_rows: 8 } }), { rows: 6 });
    assert.deepEqual(configGridOptions({ layout_options: { grid_rows: 8, grid_columns: 4, grid_min_rows: 2 } }), {
      columns: 12,
      rows: 8,
      min_rows: 2,
    });
    assert.deepEqual(configGridOptions({ layout_options: { grid_columns: "full" } }), { columns: "full" });
  });
});

describe("height that follows the width", () => {
  it("phone layout: 1.95 × width; three columns: width / 1.6 (16:10)", () => {
    assert.equal(autoHeight("phone", 320, TALL), 624);
    assert.equal(autoHeight("phone", 390, TALL), 761);
    assert.equal(autoHeight("phone", 600, TALL), 1170);
    assert.equal(autoHeight("tablet", 900, TALL), 563);
    assert.equal(autoHeight("tablet", 1100, TALL), 688);
    assert.equal(autoHeight("wide", 1280, TALL), 800);
    assert.equal(autoHeight("wide", 1500, TALL), 938);
  });

  it("never higher than the window below the toolbar (innerHeight − toolbar − 48 px)", () => {
    assert.equal(viewportCap(800, undefined), 696, "toolbar 56 px by default");
    assert.equal(viewportCap(1080, 56), 976);
    assert.equal(viewportCap(1080, 103), 929, "toolbar with a safe area on top");
    assert.equal(viewportCap(1080, 0), 1032, "no toolbar (kiosk)");
    assert.equal(viewportCap(undefined, 56), undefined);
    assert.equal(viewportCap(0, 56), undefined);
    assert.equal(autoHeight("wide", 1500, 800), 696);
    assert.equal(autoHeight("wide", 1500, 1080), 938, "fits");
    assert.equal(autoHeight("wide", 1600, 1080), 976, "1000 px would not fit");
    assert.equal(autoHeight("phone", 390, 800), 696);
    assert.equal(autoHeight("phone", 390, 844, 56), 740, "a 390 × 844 phone: the window wins");
    assert.equal(autoHeight("phone", 390, undefined), 761, "window unknown: the proportion only");
  });

  it("never lower than 376 px (phone) or 504 px (columns); the minimum wins over a very low window", () => {
    assert.equal(autoHeight("tablet", 600, TALL), MIN_HEIGHT_COLUMNS_PX, "375 px → 504");
    assert.equal(autoHeight("tablet", 720, TALL), MIN_HEIGHT_COLUMNS_PX, "450 px → 504: the navigation fits");
    assert.equal(autoHeight("tablet", 806, TALL), MIN_HEIGHT_COLUMNS_PX);
    assert.equal(autoHeight("tablet", 808, TALL), 505);
    assert.equal(autoHeight("phone", 150, TALL), MIN_HEIGHT_PX);
    assert.equal(autoHeight("phone", 193, TALL), MIN_HEIGHT_PX, "376.35 → 376");
    assert.equal(autoHeight("wide", 1500, 400), MIN_HEIGHT_COLUMNS_PX, "cap 296 px < minimum");
    assert.equal(autoHeight("wide", 1500, 608), MIN_HEIGHT_COLUMNS_PX, "cap 504 px");
    assert.equal(autoHeight("wide", 1500, 609), 505);
    assert.equal(autoHeight("phone", 390, 300), MIN_HEIGHT_PX);
  });

  it("not measured yet: a typical width of the mode (390 / 1280 px)", () => {
    assert.equal(autoHeight("phone", undefined, TALL), autoHeight("phone", REFERENCE_WIDTH_PHONE_PX, TALL));
    assert.equal(autoHeight("wide", 0, TALL), autoHeight("wide", REFERENCE_WIDTH_COLUMNS_PX, TALL));
    assert.equal(autoHeight("tablet", Number.NaN, 900), 796);
  });

  it("whole pixels", () => {
    for (const width of [333.3, 721.7, 1111.1]) {
      const h = autoHeight(width < 720 ? "phone" : "tablet", width, TALL);
      assert.equal(h, Math.round(h));
    }
  });
});

describe("cardHeight(): which rule decides", () => {
  const base: SizeInputs = { mode: "wide", width: 1280, viewportHeight: 1080 };

  it("panel view: fills the view (before rows and panel_height)", () => {
    assert.deepEqual(cardHeight({ ...base, panelView: true, rows: 6, panelHeight: "700px" }), {
      source: "panel-view",
      fill: true,
      px: undefined,
      css: undefined,
    });
  });

  it("fixed rows: exactly rows × 64 − 8 px, filled (before panel_height)", () => {
    assert.deepEqual(cardHeight({ ...base, rows: 6 }), { source: "rows", fill: true, px: 376, css: undefined });
    assert.deepEqual(cardHeight({ ...base, rows: 12, panelHeight: "700px" }), { source: "rows", fill: true, px: 760, css: undefined });
    assert.equal(cardHeight({ ...base, mode: "phone", width: 400, rows: 12 }).px, 760, "independent of the width");
  });

  it("panel_height: its own height (before the width rule)", () => {
    assert.deepEqual(cardHeight({ ...base, panelHeight: "700px" }), { source: "panel_height", fill: false, px: 700, css: "700px" });
    assert.deepEqual(cardHeight({ ...base, rows: "auto", panelHeight: "80vh" }), { source: "panel_height", fill: false, px: undefined, css: "80vh" });
  });

  it("otherwise (rows auto, no rows, masonry) the height follows the width", () => {
    assert.deepEqual(cardHeight(base), { source: "auto", fill: false, px: 800, css: "800px" });
    assert.deepEqual(cardHeight({ ...base, rows: "auto" }), { source: "auto", fill: false, px: 800, css: "800px" });
    assert.equal(cardHeight({ ...base, viewportHeight: 800 }).css, "696px");
    assert.equal(cardHeight({ mode: "phone", width: 390, viewportHeight: 1080 }).css, "761px");
  });

  it("table of the preview measurement (container widths × window 800 / 1080)", () => {
    const modeOf = (w: number) => (w >= 1200 ? "wide" : w >= 720 ? "tablet" : "phone");
    const rows = [390, 600, 800, 1100, 1500].map((w) => [w, ...[800, 1080].map((vh) => cardHeight({ mode: modeOf(w), width: w, viewportHeight: vh }).px)]);
    assert.deepEqual(rows, [
      [390, 696, 761],
      [600, 696, 976],
      [800, 504, 504],
      [1100, 688, 688],
      [1500, 696, 938],
    ]);
  });

});

describe("getCardSize(): rows of 50 px", () => {
  const size = (input: SizeInputs) => cardSize(cardHeight(input), input);

  it("follows the height; panel view and lengths like 80vh use the width rule", () => {
    assert.equal(CARD_SIZE_ROW_PX, 50);
    assert.equal(size({ mode: "phone", width: 390, viewportHeight: 1080 }), 16, "761 px");
    assert.equal(size({ mode: "wide", width: 1280, viewportHeight: 1080 }), 16, "800 px");
    assert.equal(size({ mode: "wide", width: 1500, viewportHeight: 800 }), 14, "696 px");
    assert.equal(size({ mode: "phone", rows: 6 }), 8, "376 px");
    assert.equal(size({ mode: "phone", rows: 12 }), 16, "760 px");
    assert.equal(size({ mode: "phone", panelHeight: "900px" }), 18);
    assert.equal(size({ mode: "phone", panelHeight: "100px" }), 8, "at least 376 px");
    assert.equal(size({ mode: "wide", width: 1280, viewportHeight: 1080, panelHeight: "80vh" }), 16);
    assert.equal(size({ mode: "wide", width: 1280, viewportHeight: 1080, panelView: true }), 16);
  });
});

describe("width the height follows (no swing with a page scrollbar)", () => {
  it("the first measurement, then changes of at least 24 px, or forced (new mode)", () => {
    assert.equal(nextSizeWidth(undefined, 1300), 1300);
    assert.equal(nextSizeWidth(1300, 1285), 1300, "a scrollbar (15 px) keeps the height");
    assert.equal(nextSizeWidth(1300, 1277), 1300);
    assert.equal(nextSizeWidth(1300, 1276), 1276);
    assert.equal(nextSizeWidth(1300, 1324), 1324);
    assert.equal(nextSizeWidth(1300, 1290, true), 1290);
    assert.equal(nextSizeWidth(1300, 0), 1300, "unmeasured keeps it");
    assert.equal(nextSizeWidth(undefined, undefined), undefined);
  });

  it("parsePx: px lengths and plain numbers only", () => {
    assert.equal(parsePx("720px"), 720);
    assert.equal(parsePx(" 720.5px "), 720.5);
    assert.equal(parsePx("720"), 720);
    assert.equal(parsePx("80vh"), undefined);
    assert.equal(parsePx("calc(100vh - 80px)"), undefined);
    assert.equal(parsePx(undefined), undefined);
  });
});
