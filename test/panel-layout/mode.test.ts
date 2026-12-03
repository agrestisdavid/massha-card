// Layout mode rules (pure), the column widths and the configuration of the layout,
// including the former values of panel version 1 and the compact card.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_HOME_PATH,
  DEFAULT_HOME_TITLE,
  DEFAULT_LAYOUT,
  homePathValue,
  isExternalPath,
  layoutSetting,
  navEntries,
  panelHeightValue,
  validateConfig,
} from "../../src/config.ts";
import {
  MODE_HYSTERESIS_PX,
  TABLET_MIN_PX,
  WIDE_MIN_PX,
  isColumnsMode,
  modeForWidth,
  modeWithHysteresis,
  pickMode,
  type LayoutMode,
} from "../../src/panel/layout/mode.ts";
import { NAV_TABLET, NAV_WIDE, QUEUE_TABLET, QUEUE_WIDE } from "../../src/panel/layout/styles.ts";

describe("layout mode by width", () => {
  it("thresholds: phone < 720 ≤ tablet < 1200 ≤ wide; 24 px hysteresis", () => {
    assert.equal(TABLET_MIN_PX, 720);
    assert.equal(WIDE_MIN_PX, 1200);
    assert.equal(MODE_HYSTERESIS_PX, 24);
    assert.equal(modeForWidth(320), "phone");
    assert.equal(modeForWidth(719), "phone");
    assert.equal(modeForWidth(720), "tablet");
    assert.equal(modeForWidth(1199), "tablet");
    assert.equal(modeForWidth(1200), "wide");
    assert.equal(modeForWidth(1920), "wide");
  });

  it("goes up at the threshold, down only 24 px below it", () => {
    const steps: [number, LayoutMode][] = [
      [710, "phone"],
      [720, "tablet"],
      [710, "tablet"], // within 24 px below 720
      [697, "tablet"],
      [695, "phone"], // 695 + 24 < 720
      [1200, "wide"], // phone → wide in one step
      [1180, "wide"],
      [1177, "wide"],
      [1175, "tablet"],
      [1199, "tablet"], // up only at 1200
      [1200, "wide"],
      [390, "phone"], // far below: straight to phone
    ];
    let mode: LayoutMode | undefined;
    for (const [width, expected] of steps) {
      mode = modeWithHysteresis(width, mode);
      assert.equal(mode, expected, `${width} px`);
    }
  });

  it("a width wobbling at a boundary does not flip the mode", () => {
    let mode: LayoutMode | undefined = "wide";
    for (const width of [1199, 1201, 1190, 1205, 1185, 1200, 1178]) {
      mode = modeWithHysteresis(width, mode);
      assert.equal(mode, "wide", `${width} px`);
    }
    mode = "tablet";
    for (const width of [719, 721, 705, 720, 697]) {
      mode = modeWithHysteresis(width, mode);
      assert.equal(mode, "tablet", `${width} px`);
    }
  });

  it("pickMode: phone forced, wide forced (never phone), auto by width; unmeasured keeps the mode", () => {
    assert.equal(pickMode("phone", 1600, "wide"), "phone");
    assert.equal(pickMode("wide", 500, undefined), "tablet", "forced wide: narrower than a tablet stays tablet");
    assert.equal(pickMode("wide", 1300, "tablet"), "wide");
    assert.equal(pickMode("wide", undefined, undefined), "wide", "unmeasured: wide");
    assert.equal(pickMode("wide", 0, "tablet"), "tablet");
    assert.equal(pickMode("wide", 900, "phone"), "tablet", "from a former phone mode without hysteresis");
    assert.equal(pickMode("auto", undefined, undefined), "phone");
    assert.equal(pickMode("auto", 0, "wide"), "wide", "a hidden card keeps its mode");
    assert.equal(pickMode("auto", 1000, undefined), "tablet");
    assert.equal(pickMode("auto", Number.NaN, "tablet"), "tablet");
  });

  it("isColumnsMode: tablet and wide", () => {
    assert.deepEqual(
      (["phone", "tablet", "wide", undefined] as const).map((m) => isColumnsMode(m)),
      [false, true, true, false],
    );
  });
});

describe("sizes", () => {
  it("tablet columns are narrower than wide ones; the middle keeps ≥ 320 px at 720 px", () => {
    assert.ok(NAV_TABLET.max < NAV_WIDE.min + 1 && QUEUE_TABLET.max <= QUEUE_WIDE.min);
    const width = TABLET_MIN_PX;
    const clamp = (c: { min: number; share: number; max: number }) => Math.min(c.max, Math.max(c.min, (width * c.share) / 100));
    assert.ok(width - clamp(NAV_TABLET) - clamp(QUEUE_TABLET) >= 320);
  });

  // Heights: test/panel-layout/size.test.ts.
});

describe("config of the layout", () => {
  it("defaults: auto, all six entries, start with Discover, home link to /", () => {
    const c = validateConfig({ type: "custom:massha-card" });
    assert.equal(c.layout, DEFAULT_LAYOUT);
    assert.deepEqual(c.tabs, ["discover", "search", "library", "favorites", "radio", "audiobooks"]);
    assert.equal(c.default_tab, "discover");
    assert.equal(c.home_title, DEFAULT_HOME_TITLE);
    assert.equal(c.home_path, DEFAULT_HOME_PATH);
    assert.equal(c.panel_height, undefined);
  });

  it("layout: auto, phone and wide; the former compact and panel map to phone and wide", () => {
    for (const [value, expected] of [
      ["auto", "auto"],
      ["phone", "phone"],
      ["wide", "wide"],
      ["compact", "phone"],
      ["panel", "wide"],
    ] as const) {
      assert.equal(validateConfig({ type: "x", layout: value }).layout, expected, value);
    }
    assert.equal(layoutSetting("nonsense"), "auto");
    for (const layout of ["medium", "", 1, "Panel"]) {
      assert.throws(() => validateConfig({ type: "x", layout }), /'layout' must be one of: auto, phone, wide/);
    }
  });

  it("tabs are the navigation entries; now_playing and speakers are ignored silently", () => {
    assert.deepEqual(validateConfig({ type: "x", tabs: ["favorites", "search"] }).tabs, ["favorites", "search"]);
    assert.deepEqual(validateConfig({ type: "x", tabs: ["library"] }).tabs, ["library"]);
    assert.deepEqual(validateConfig({ type: "x", tabs: ["radio", "discover", "audiobooks"] }).tabs, ["radio", "discover", "audiobooks"], "4d entries");
    // Former format (names now_playing/speakers, written for the compact card): library brings the
    // favorites along, as in panel v1; the entries that did not exist then are added.
    assert.deepEqual(validateConfig({ type: "x", tabs: ["now_playing", "search", "speakers", "library"] }).tabs, ["discover", "search", "library", "favorites", "radio", "audiobooks"]);
    assert.deepEqual(validateConfig({ type: "x", tabs: ["speakers", "library", "search"] }).tabs, [
      "discover",
      "library",
      "favorites",
      "search",
      "radio",
      "audiobooks",
    ]);
    assert.deepEqual(validateConfig({ type: "x", tabs: ["speakers", "search"] }).tabs, ["discover", "search", "radio", "audiobooks"]);
    // Nothing left: all of them.
    assert.deepEqual(validateConfig({ type: "x", tabs: ["now_playing", "speakers"] }).tabs, ["discover", "search", "library", "favorites", "radio", "audiobooks"]);
    assert.deepEqual(navEntries(undefined), ["discover", "search", "library", "favorites", "radio", "audiobooks"]);
    assert.deepEqual(navEntries(["library", "now_playing", "favorites"]), ["discover", "library", "favorites", "radio", "audiobooks"]);
    for (const tabs of [[], ["queue"], ["search", "search"], "search"]) {
      assert.throws(() => validateConfig({ type: "x", tabs }), /'tabs'/, JSON.stringify(tabs));
    }
  });

  it("default_tab: a visible entry or now_playing; speakers is ignored; hidden entries are an error", () => {
    assert.equal(validateConfig({ type: "x", default_tab: "favorites" }).default_tab, "favorites");
    assert.equal(validateConfig({ type: "x", default_tab: "radio" }).default_tab, "radio");
    assert.throws(() => validateConfig({ type: "x", tabs: ["search"], default_tab: "discover" }), /'default_tab'/);
    assert.equal(validateConfig({ type: "x", default_tab: "now_playing" }).default_tab, "now_playing");
    assert.equal(validateConfig({ type: "x", tabs: ["library", "search"], default_tab: "speakers" }).default_tab, "library");
    assert.throws(() => validateConfig({ type: "x", tabs: ["search"], default_tab: "library" }), /'default_tab'/);
    assert.throws(() => validateConfig({ type: "x", default_tab: "queue" }), /'default_tab'/);
  });

  it("legacy dashboard configuration still works", () => {
    const c = validateConfig({
      type: "custom:massha-card",
      entity: "media_player.office",
      players: ["media_player.office", "media_player.kitchen"],
      tabs: ["now_playing", "search", "speakers", "library"],
      default_tab: "now_playing",
      config_entry_id: "01DEMO",
      grid_options: { columns: 12, rows: 12 },
    });
    assert.deepEqual(c.tabs, ["discover", "search", "library", "favorites", "radio", "audiobooks"]);
    assert.equal(c.default_tab, "now_playing");
    assert.equal(c.layout, "auto");
    assert.deepEqual((c as unknown as { grid_options: unknown }).grid_options, { columns: 12, rows: 12 });
  });

  it("home link: title text, path or full URL; empty path = no link; nothing executable", () => {
    const c = validateConfig({ type: "x", home_title: "  Start  ", home_path: " /lovelace/0 " });
    assert.equal(c.home_title, "Start");
    assert.equal(c.home_path, "/lovelace/0");
    assert.equal(validateConfig({ type: "x", home_title: "  " }).home_title, DEFAULT_HOME_TITLE, "blank: the default");
    assert.equal(validateConfig({ type: "x", home_path: "" }).home_path, "");
    assert.equal(validateConfig({ type: "x", home_path: "https://example.org/x" }).home_path, "https://example.org/x");
    for (const path of ["lovelace/0", "//evil.example", "javascript:alert(1)", "/a b", 5]) {
      assert.equal(homePathValue(path), undefined, String(path));
      assert.throws(() => validateConfig({ type: "x", home_path: path }), /'home_path'/);
    }
    assert.throws(() => validateConfig({ type: "x", home_title: 3 }), /'home_title'/);
    assert.equal(isExternalPath("https://x"), true);
    assert.equal(isExternalPath("/lovelace"), false);
  });

  it("accepts HA icon IDs and falls back to the house icon for an empty setting", () => {
    assert.equal(validateConfig({}).home_icon, "mdi:home");
    assert.equal(validateConfig({ home_icon: "  " }).home_icon, "mdi:home");
    assert.equal(validateConfig({ home_icon: " mdi:home-assistant " }).home_icon, "mdi:home-assistant");
    assert.equal(validateConfig({ home_icon: "custom:my-house" }).home_icon, "custom:my-house");
    for (const invalid of [7, "house", "https://example.org/icon.svg", "mdi:home with spaces"]) {
      assert.throws(() => validateConfig({ home_icon: invalid }), /'home_icon'/);
    }
  });

  it("panel_height: CSS lengths only, numbers in px", () => {
    assert.equal(panelHeightValue(800), "800px");
    assert.equal(panelHeightValue(" 80vh "), "80vh");
    assert.equal(panelHeightValue("calc(100vh - 120px)"), "calc(100vh - 120px)");
    for (const bad of ["", "tall", "800px; color: red", "url(x)", -5, 0, Number.NaN, "{}", "a".repeat(200)]) {
      assert.equal(panelHeightValue(bad), undefined, String(bad));
    }
    assert.equal(validateConfig({ type: "x", panel_height: 720 }).panel_height, "720px");
    assert.throws(() => validateConfig({ type: "x", panel_height: "tall" }), /'panel_height'/);
  });
});
