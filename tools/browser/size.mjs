import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { autoHeight, rowsHeight } from "../../src/panel/layout/size.ts";
import { modeForWidth } from "../../src/panel/layout/mode.ts";

const WIDTHS = [390, 600, 800, 1100, 1500];
const WINDOW_HEIGHTS = [800, 1080];
/** column_span of a section of this width (a section column is 320–500 px, 32 px apart). */
const spanFor = (w) => (w <= 500 ? 1 : w <= 1032 ? 2 : 3);
/** Window width around a section: the view's side padding (8 px narrow, 32 px). */
const windowFor = (w) => w + 2 * (w + 16 <= 600 ? 8 : 32);

/** Card measurement in the page; `frames` samples the height over that many frames. */
const MEASURE = (frames = 20) => `(async () => {
  const card = window.masshaPreview.card;
  const haCard = card.shadowRoot.querySelector("ha-card");
  const layout = card.shadowRoot.querySelector("massha-panel-layout");
  const heights = new Set();
  for (let i = 0; i < ${frames}; i++) {
    heights.add(Math.round(haCard.getBoundingClientRect().height * 10) / 10);
    await new Promise((r) => requestAnimationFrame(r));
  }
  const r = haCard.getBoundingClientRect();
  const cell = window.masshaSection?.cell;
  return {
    mode: card.mode,
    source: card.height.source,
    width: Math.round(r.width * 10) / 10,
    height: Math.round(r.height * 10) / 10,
    top: Math.round(r.top),
    bottom: Math.round(r.bottom),
    layoutBottom: layout.getBoundingClientRect().bottom,
    innerHeight,
    stable: heights.size === 1,
    fill: haCard.classList.contains("fill"),
    own: haCard.style.getPropertyValue("--massha-card-height"),
    header: card._headerHeight,
    gridOptions: card.getGridOptions(),
    cardSize: card.getCardSize(),
    section: window.masshaSection ? { span: window.masshaSection.span, rows: window.masshaSection.rows, columns: window.masshaSection.columns,
      cellHeight: Math.round(cell.getBoundingClientRect().height), fullWidth: cell.classList.contains("full-width"), fitRows: cell.classList.contains("fit-rows") } : null,
    overflow: Math.round(layout.scrollHeight - layout.clientHeight),
    pageScroll: Math.round(document.documentElement.scrollHeight - innerHeight),
  };
})()`;

/** Sideways rows of the shown view: native scrollbar hidden, still scrollable. */
const ROWS = `(() => {
  const card = window.masshaPreview.card;
  const layout = card.shadowRoot.querySelector("massha-panel-layout");
  const view = layout.shadowRoot.querySelector(".content > *");
  return [...view.shadowRoot.querySelectorAll(".scroll-x")].map((row) => ({
    kind: row.parentElement.className,
    scrollbarWidth: getComputedStyle(row).scrollbarWidth,
    scrollbarSpace: row.offsetHeight - row.clientHeight,
    scrollable: row.scrollWidth > row.clientWidth + 1,
    arrows: row.parentElement.querySelectorAll(":scope > .scroll-btn").length,
  }));
})()`;

const HOME = `(() => {
  const card = window.masshaPreview.card;
  const layout = card.shadowRoot.querySelector("massha-panel-layout");
  const link = layout.shadowRoot.querySelector("a.home");
  const title = link.querySelector(".home-title");
  const cs = getComputedStyle(title);
  const lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
  const textHeight = title.getBoundingClientRect().height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  return {
    mode: card.mode,
    nav: Math.round(layout.shadowRoot.querySelector(".side").getBoundingClientRect().width),
    lines: Math.round(textHeight / lineHeight),
    truncated: title.scrollWidth > title.clientWidth,
    whiteSpace: cs.whiteSpace,
    textOverflow: cs.textOverflow,
    tooltip: link.getAttribute("title"),
    name: link.textContent.trim(),
    textWidth: title.scrollWidth,
    roomWidth: title.clientWidth,
  };
})()`;

export async function sizeChecks({ open, out, shots, errors }) {
  const failures = [];
  const expect = (ok, text) => {
    if (!ok) failures.push(text);
  };
  const report = { date: new Date().toISOString(), sections: [], rows: [], panel: [], panelHeight: [], masonry: [], resize: [], scrollRows: [], home: [], shots: [] };
  const shot = async (page, name) => {
    if (!shots) return;
    await page.shot(join(out, name));
    report.shots.push(name);
  };
  /* 1. sections, rows auto: the height follows the width --------------------------------- */
  for (const vh of WINDOW_HEIGHTS) {
    for (const w of WIDTHS) {
      const vw = windowFor(w);
      const page = await open({ width: vw, height: vh, params: { view: "sections", span: String(spanFor(w)), width: String(w) } });
      const m = await page.eval(MEASURE());
      const expected = autoHeight(modeForWidth(w), m.width, vh, 56);
      report.sections.push({ sectionWidth: w, span: spanFor(w), window: `${vw}x${vh}`, ...m, expected });
      expect(m.source === "auto" && !m.fill, `sections ${w}@${vh}: own height (${m.source})`);
      expect(Math.abs(m.height - expected) <= 1, `sections ${w}@${vh}: ${m.height} px, expected ${expected}`);
      expect(m.section?.fullWidth && Math.abs(m.width - w) <= 1, `sections ${w}@${vh}: full width (${m.width})`);
      expect(m.bottom <= vh, `sections ${w}@${vh}: fits the window (bottom ${m.bottom})`);
      expect(m.pageScroll <= 0, `sections ${w}@${vh}: a view with only this card does not scroll (${m.pageScroll})`);
      expect(m.stable, `sections ${w}@${vh}: height stable over 20 frames`);
      expect(m.header === 56, `sections ${w}@${vh}: toolbar measured 56 (${m.header})`);
      expect(m.overflow <= 0, `sections ${w}@${vh}: nothing overflows (${m.overflow})`);
      if (vh === 1080) await shot(page, `size-sections-w${w}-light-${vw}x${vh}.png`);
      await page.close();
    }
  }
  if (shots) {
    for (const w of WIDTHS) {
      const vw = windowFor(w);
      const page = await open({ width: vw, height: 1080, params: { view: "sections", span: String(spanFor(w)), width: String(w), theme: "flat-dark" } });
      await shot(page, `size-sections-w${w}-flat-dark-${vw}x1080.png`);
      await page.close();
    }
  }

  /* 2. fixed rows, panel view, panel_height, masonry --------------------------------------- */
  for (const rows of [6, 12]) {
    for (const w of [390, 1100]) {
      const vw = windowFor(w);
      const page = await open({ width: vw, height: 1080, params: { view: "sections", span: String(spanFor(w)), width: String(w), rows: String(rows) } });
      const m = await page.eval(MEASURE());
      report.rows.push({ rows, sectionWidth: w, window: `${vw}x1080`, ...m, expected: rowsHeight(rows) });
      expect(m.fill && m.source === "rows", `rows ${rows} @${w}: fills`);
      expect(Math.abs(m.height - rowsHeight(rows)) <= 0.5, `rows ${rows} @${w}: ${m.height} px, expected ${rowsHeight(rows)}`);
      expect(m.section?.fitRows && m.section.cellHeight === rowsHeight(rows), `rows ${rows} @${w}: section cell ${m.section?.cellHeight}`);
      expect(m.overflow <= 0, `rows ${rows} @${w}: nothing overflows (${m.overflow})`);
      await shot(page, `size-rows${rows}-w${w}-light-${vw}x1080.png`);
      await page.close();
    }
  }
  for (const [vw, vh] of [
    [1500, 1080],
    [1100, 800],
    [390, 800],
  ]) {
    const page = await open({ width: vw, height: vh, params: { view: "panel" } });
    const m = await page.eval(MEASURE());
    report.panel.push({ window: `${vw}x${vh}`, ...m, expected: vh - 56 });
    expect(m.fill && m.source === "panel-view", `panel ${vw}x${vh}: fills`);
    expect(Math.abs(m.height - (vh - 56)) <= 0.5, `panel ${vw}x${vh}: ${m.height}, expected ${vh - 56}`);
    if (vw === 390) {
      // Companion app: the view reserves a gesture inset. Only the card surface should bleed into it.
      for (const [property, inset] of [["--safe-area-inset-bottom", 34], ["--view-container-inset-bottom", 16]]) {
        await page.eval(`document.documentElement.style.setProperty("${property}", "${inset}px")`);
        const panel = await page.eval(MEASURE());
        report.panel.push({ window: `${vw}x${vh}`, inset, ...panel });
        expect(panel.bottom === vh, `panel with ${property}: bottom ${panel.bottom}, expected ${vh}`);
        expect(Math.abs(panel.layoutBottom - (vh - inset)) <= 1, `panel with ${property}: controls end at ${panel.layoutBottom}, expected ${vh - inset}`);
        expect(panel.pageScroll === 0, `panel with ${property}: unexpected page scroll ${panel.pageScroll}`);
      }
    }
    if (vw === 1500) await shot(page, `size-panel-light-${vw}x${vh}.png`);
    await page.close();
  }
  for (const w of [390, 1100]) {
    const vw = windowFor(w);
    const page = await open({ width: vw, height: 1080, params: { view: "sections", span: String(spanFor(w)), width: String(w), config: JSON.stringify({ panel_height: "700px" }) } });
    const m = await page.eval(MEASURE());
    report.panelHeight.push({ sectionWidth: w, window: `${vw}x1080`, ...m, expected: 700 });
    expect(m.source === "panel_height" && Math.abs(m.height - 700) <= 0.5, `panel_height @${w}: ${m.height}`);
    await page.close();
  }
  for (const vh of WINDOW_HEIGHTS) {
    for (const w of [390, 1100]) {
      const page = await open({ width: w + 8, height: vh, params: { view: "masonry", width: String(w) } });
      const m = await page.eval(MEASURE());
      const expected = autoHeight(modeForWidth(w), m.width, vh, 56);
      report.masonry.push({ column: w, window: `${w + 8}x${vh}`, ...m, expected });
      expect(m.source === "auto" && Math.abs(m.height - expected) <= 1, `masonry ${w}@${vh}: ${m.height}, expected ${expected}`);
      await page.close();
    }
  }

  /* 3. window resize: the cap follows, no loop errors -------------------------------------- */
  {
    const before = errors.length;
    const page = await open({ width: 1564, height: 1080, params: { view: "sections", span: "3", width: "1500" } });
    const steps = [];
    for (const [vw, vh] of [
      [1564, 1080],
      [1564, 800],
      [1564, 600],
      [1564, 400],
      [1564, 1080],
    ]) {
      await page.resize(vw, vh);
      const m = await page.eval(MEASURE(10));
      const expected = autoHeight("wide", m.width, vh, 56);
      steps.push({ window: `${vw}x${vh}`, height: m.height, expected, stable: m.stable });
      expect(Math.abs(m.height - expected) <= 1, `resize ${vw}x${vh}: ${m.height}, expected ${expected}`);
      expect(m.stable, `resize ${vw}x${vh}: stable`);
    }
    // A width change smaller than 24 px (a page scrollbar) keeps the height.
    const startHeight = (await page.eval(MEASURE(2))).height;
    await page.eval(`document.documentElement.style.setProperty("--stage-width", "1485px")`);
    await page.resize(1564, 1080);
    const narrower = await page.eval(MEASURE(10));
    steps.push({ window: "1564x1080, section 1485 px", height: narrower.height, expected: startHeight, stable: narrower.stable });
    expect(narrower.height === startHeight, `scrollbar-sized width change keeps the height (${narrower.height} vs ${startHeight})`);
    report.resize = steps;
    const resizeErrors = errors.slice(before);
    report.resizeErrors = resizeErrors;
    expect(resizeErrors.length === 0, `page errors: ${resizeErrors.join(" | ")}`);
    await page.close();
  }

  /* 4. sideways rows: no native scrollbar ------------------------------------------------- */
  for (const [nav, w] of [
    ["discover", 1100],
    ["discover", 390],
    ["favorites", 1100],
    ["favorites", 390],
  ]) {
    const vw = windowFor(w);
    const page = await open({ width: vw, height: 1080, params: { view: "sections", span: String(spanFor(w)), width: String(w), tab: nav } });
    const rows = await page.eval(ROWS);
    report.scrollRows.push({ nav, sectionWidth: w, rows });
    expect(rows.length > 0, `${nav} @${w}: rows found`);
    for (const row of rows) {
      expect(row.scrollbarWidth === "none" && row.scrollbarSpace === 0, `${nav} @${w}: ${row.kind} shows no scrollbar (${row.scrollbarWidth}, ${row.scrollbarSpace})`);
      expect(row.arrows === 2, `${nav} @${w}: ${row.kind} has two arrows`);
    }
    // The fixtures fill some discover rows beyond the width (the favorites groups are short).
    if (nav === "discover") expect(rows.some((r) => r.scrollable), `${nav} @${w}: rows still scroll`);
    if (nav === "discover") {
      await shot(page, `size-discover-light-${vw}x1080.png`);
      if (w === 1100) {
        // Mouse over the first tile row: the arrow towards more tiles appears.
        const point = await page.eval(`(() => {
          const layout = window.masshaPreview.card.shadowRoot.querySelector("massha-panel-layout");
          const view = layout.shadowRoot.querySelector(".content > *");
          const r = view.shadowRoot.querySelector(".scroll-row.tile-row").getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + 60 };
        })()`);
        await page.mouse(point.x, point.y);
        await shot(page, `size-discover-hover-light-${vw}x1080.png`);
      }
    }
    await page.close();
  }
  if (shots) {
    const page = await open({ width: windowFor(1100), height: 1080, params: { view: "sections", span: "3", width: "1100", tab: "discover", theme: "flat-dark" } });
    await shot(page, `size-discover-flat-dark-${windowFor(1100)}x1080.png`);
    await page.close();
  }

  /* 5. home link in the narrow tablet column ---------------------------------------------- */
  for (const w of [720, 800, 1024]) {
    for (const theme of ["light", "flat-dark"]) {
      const vw = windowFor(w);
      const page = await open({ width: vw, height: 800, params: { view: "sections", span: String(spanFor(w)), width: String(w), theme } });
      const m = await page.eval(HOME);
      report.home.push({ sectionWidth: w, theme, ...m });
      expect(m.mode === "tablet", `home @${w}: tablet (${m.mode})`);
      expect(m.lines === 1, `home @${w}: one line (${m.lines})`);
      expect(m.whiteSpace === "nowrap" && m.textOverflow === "ellipsis", `home @${w}: ellipsis`);
      expect(m.tooltip === "Home Assistant" && m.name === "Home Assistant", `home @${w}: full text as name and tooltip`);
      await shot(page, `size-tablet-nav-w${w}-${theme}-${vw}x800.png`);
      await page.close();
    }
  }
  {
    // A long home_title: one line with an ellipsis, the full text stays name and tooltip.
    const title = "Back to the living room dashboard";
    const page = await open({ width: windowFor(800), height: 800, params: { view: "sections", span: "2", width: "800", config: JSON.stringify({ home_title: title }) } });
    const m = await page.eval(HOME);
    report.home.push({ sectionWidth: 800, theme: "light", homeTitle: title, ...m });
    expect(m.lines === 1 && m.truncated, `long home_title: one line with an ellipsis (${m.lines}, ${m.truncated})`);
    expect(m.tooltip === title && m.name === title, "long home_title: full text as name and tooltip");
    await shot(page, `size-tablet-nav-long-title-light-${windowFor(800)}x800.png`);
    await page.close();
  }
  report.failures = failures;
  writeFileSync(join(out, "size.json"), `${JSON.stringify(report, null, 2)}\n`);

  // Height table (Markdown).
  const lines = ["| Section | span | Mode | 800 px: measured / expected | 1080 px: measured / expected |", "|---|---|---|---|---|"];
  for (const w of WIDTHS) {
    const at = (vh) => report.sections.find((s) => s.sectionWidth === w && s.window.endsWith(`x${vh}`));
    const a = at(800);
    const b = at(1080);
    lines.push(`| ${w} px | ${spanFor(w)} | ${a?.mode} | ${a?.height} / ${a?.expected} | ${b?.height} / ${b?.expected} |`);
  }
  console.log(lines.join("\n"));
  return failures;
}
