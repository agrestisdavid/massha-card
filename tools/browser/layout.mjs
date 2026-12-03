import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { rtlChecks } from "./rtl.mjs";
const PAGE_HELPERS = `
  const card = window.masshaPreview.card;
  const layout = () => card.shadowRoot.querySelector("massha-panel-layout");
  const q = (sel) => layout()?.shadowRoot.querySelector(sel);
  const rect = (el) => (el ? el.getBoundingClientRect() : undefined);
  const settle = async () => {
    for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
    await card.updateComplete;
    await layout()?.updateComplete;
    await new Promise((r) => setTimeout(r, 30));
  };
`;

/** Sets the stage width and measures the layout. */
const MODE_STEP = `async (width) => {
  ${PAGE_HELPERS}
  document.documentElement.style.setProperty("--stage-width", width + "px");
  await settle();
  const search = card.pool.peek("search");
  const cardRect = rect(card.shadowRoot.querySelector("ha-card"));
  const phone = card.mode === "phone";
  return {
    width,
    cardWidth: Math.round(cardRect.width),
    mode: card.mode,
    query: search?.query,
    rows: search?.shadowRoot?.querySelectorAll("massha-media-row").length ?? 0,
    side: phone ? null : Math.round(rect(q(".side")).width),
    content: Math.round(rect(q(".content")).width),
    queue: phone ? null : Math.round(rect(q(".queue")).width),
    navbar: phone ? Math.round(rect(q(".navbar")).height) : null,
    barBottomGap: Math.round(rect(layout()).bottom - rect(q(phone ? ".navbar" : ".bar")).bottom),
    cardHeight: Math.round(cardRect.height),
    stageHeight: Math.round(document.getElementById("stage").getBoundingClientRect().height),
  };
}`;

/** Center of a navigation entry (for a real mouse click). */
const NAV_POINT = `(id) => {
  ${PAGE_HELPERS}
  const button = q("#nav-" + id);
  if (!button) return null;
  const r = rect(button);
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
}`;

/** Samples the top edges of player bar and navigation for `frames` frames (started before a click). */
const SAMPLE = `(frames) => {
  ${PAGE_HELPERS}
  window.__samples = [];
  return new Promise((done) => {
    let n = 0;
    const tick = () => {
      const phone = card.mode === "phone";
      window.__samples.push({
        bar: Math.round(rect(q(".bar")).top * 100) / 100,
        nav: Math.round(rect(q(phone ? ".navbar" : ".side")).top * 100) / 100,
        navEntry: layout().nav,
      });
      if (++n < frames) requestAnimationFrame(tick);
      else done(window.__samples);
    };
    requestAnimationFrame(tick);
  });
}`;

/** Card, layout and overflow measures (sections with fixed rows). */
const FILL = `async () => {
  ${PAGE_HELPERS}
  await settle();
  const haCard = card.shadowRoot.querySelector("ha-card");
  const stage = document.getElementById("stage").getBoundingClientRect();
  const c = rect(haCard);
  return {
    mode: card.mode,
    layoutAttr: card.layout,
    fill: haCard.classList.contains("fill"),
    stageHeight: Math.round(stage.height),
    cardHeight: Math.round(c.height),
    cardScroll: haCard.scrollHeight - haCard.clientHeight,
    layoutBottomGap: Math.round(c.bottom - rect(layout()).bottom),
    contentHeight: Math.round(rect(q(".content")).height),
  };
}`;

/** The middle column at a card width: search field, chips, rows; then the library. */
const CENTER = `async () => {
  ${PAGE_HELPERS}
  await settle();
  const search = card.pool.peek("search");
  const s = search.shadowRoot;
  const out = {
    mode: card.mode,
    content: Math.round(rect(q(".content")).width),
    field: Math.round(rect(s.querySelector(".field")).width),
    chipsVisible: [...s.querySelectorAll(".chip")].filter((c) => {
      const r = rect(c);
      const row = rect(c.closest("massha-chip-row"));
      return r.right <= row.right + 1 && r.left >= row.left - 1;
    }).length,
    resultRow: Math.round(rect(s.querySelector("massha-media-row")).width),
    resultTitle: Math.round(rect(s.querySelector("massha-media-row").shadowRoot.querySelector(".title, .name, .text"))?.width ?? 0),
  };
  card.openTab("library");
  await settle();
  await new Promise((r) => setTimeout(r, 400));
  await settle();
  const library = card.pool.peek("library");
  const firstRow = library.shadowRoot.querySelector("massha-media-row");
  out.libraryRow = firstRow ? Math.round(rect(firstRow).width) : 0;
  out.libraryChipsRow = Math.round(rect(library.shadowRoot.querySelector("massha-chip-row"))?.width ?? 0);
  return out;
}`;

export async function layoutChecks({ open, out }) {
  const failures = [];
  const report = { modes: [], stillness: [], rows: [], center: [] };
  /* 1. modes ------------------------------------------------------------------------------ */
  {
    const page = await open({
      width: 1700,
      height: 900,
      params: { tab: "search", width: "1500", height: "calc(100vh - 16px)", search: "demo", more: "1" },
    });
    const plan = [
      [1500, "wide"],
      [1210, "wide"],
      [1190, "wide"], // within 24 px below 1200
      [1170, "tablet"],
      [1195, "tablet"], // up only at 1200
      [1205, "wide"],
      [1180, "wide"], // wobble: stays
      [1024, "tablet"],
      [800, "tablet"],
      [720, "tablet"],
      [705, "tablet"], // within 24 px below 720
      [699, "tablet"],
      [690, "phone"],
      [715, "phone"], // up only at 720
      [390, "phone"],
      [360, "phone"],
      [720, "tablet"],
      [1920, "wide"],
    ];
    for (const [width, expected] of plan) {
      const step = await page.eval(`(${MODE_STEP})(${width})`);
      report.modes.push({ ...step, expected });
      const at = `modes ${width} px`;
      if (step.mode !== expected) failures.push(`${at}: mode ${step.mode}, expected ${expected}`);
      if (step.query !== "demo" || step.rows === 0) failures.push(`${at}: search lost (query ${step.query}, rows ${step.rows})`);
      if (step.barBottomGap !== 0) failures.push(`${at}: bottom bar ${step.barBottomGap} px above the bottom`);
      if (Math.abs(step.cardHeight - step.stageHeight) > 1) failures.push(`${at}: card ${step.cardHeight} px in a ${step.stageHeight} px stage`);
      if (step.mode === "wide" && (step.queue < 300 || step.queue > 360 || step.side < 200 || step.side > 248)) failures.push(`${at}: wide columns ${step.side}/${step.queue}`);
      if (step.mode === "tablet" && (step.queue < 240 || step.queue > 300 || step.side < 152 || step.side > 184)) failures.push(`${at}: tablet columns ${step.side}/${step.queue}`);
      if (step.mode !== "phone" && step.content < 300) failures.push(`${at}: middle column only ${step.content} px`);
    }
    await page.close();
  }

  /* 2. stillness of player bar and navigation ----------------------------------------------- */
  for (const run of [
    { name: "wide 1920x1080", width: 1920, height: 1080 },
    { name: "tablet 1024x768", width: 1024, height: 768 },
    { name: "phone 390x844", width: 390, height: 844 },
    { name: "phone 390x844 reduced motion", width: 390, height: 844, reducedMotion: true },
  ]) {
    const page = await open({
      width: run.width,
      height: run.height,
      reducedMotion: run.reducedMotion,
      params: { tab: "discover", height: "calc(100vh - 16px)" },
    });
    const entries = run.width < 600 ? ["search", "library", "favorites", "discover"] : ["search", "library", "favorites", "radio", "audiobooks", "discover"];
    const result = { name: run.name, clicks: [] };
    for (const id of entries) {
      const point = await page.eval(`(${NAV_POINT})(${JSON.stringify(id)})`);
      if (!point) {
        failures.push(`${run.name}: no navigation entry ${id}`);
        continue;
      }
      const sampling = page.eval(`(${SAMPLE})(30)`);
      await new Promise((r) => setTimeout(r, 20));
      for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
        await page.send("Input.dispatchMouseEvent", { type, x: point.x, y: point.y, button: "left", clickCount: 1 });
      }
      const samples = await sampling;
      const bars = new Set(samples.map((s) => s.bar));
      const navs = new Set(samples.map((s) => s.nav));
      const reached = samples.at(-1)?.navEntry;
      result.clicks.push({ entry: id, frames: samples.length, bar: [...bars], nav: [...navs], reached });
      if (bars.size !== 1) failures.push(`${run.name} → ${id}: the player bar moved (${[...bars].join(", ")})`);
      if (navs.size !== 1) failures.push(`${run.name} → ${id}: the navigation moved (${[...navs].join(", ")})`);
      if (reached !== id) failures.push(`${run.name} → ${id}: the click opened ${reached}`);
    }
    report.stillness.push(result);
    await page.close();
  }

  /* 3. sections with fixed rows ------------------------------------------------------------ */
  for (const [rows, width] of [
    [6, 400],
    [12, 400],
    [6, 1300],
    [12, 1300],
  ]) {
    const page = await open({
      width: width + 16,
      height: 1000,
      params: { tab: "search", width: String(width), rows: String(rows), search: "demo", more: "1" },
    });
    const m = await page.eval(`(${FILL})()`);
    const expected = rows * 64 - 8;
    report.rows.push({ rows, width, expected, ...m });
    const at = `rows ${rows} at ${width} px`;
    if (!m.fill) failures.push(`${at}: the card does not fill the section`);
    if (m.stageHeight !== expected) failures.push(`${at}: stage ${m.stageHeight} px, expected ${expected}`);
    if (Math.abs(m.cardHeight - expected) > 1) failures.push(`${at}: card ${m.cardHeight} px, expected ${expected}`);
    if (m.cardScroll > 0) failures.push(`${at}: the card overflows by ${m.cardScroll} px`);
    if (Math.abs(m.layoutBottomGap) > 2) failures.push(`${at}: layout ends ${m.layoutBottomGap} px above the card bottom`);
    await page.close();
  }

  /* 4. the middle column at typical card widths -------------------------------------------- */
  for (const width of [720, 800, 1024, 1280, 1920]) {
    const page = await open({
      width: width + 16,
      height: 900,
      params: { tab: "search", width: String(width), height: "calc(100vh - 16px)", search: "demo", more: "1" },
    });
    const m = await page.eval(`(${CENTER})()`);
    report.center.push({ width, ...m });
    const at = `center at ${width} px`;
    if (m.mode === "phone") failures.push(`${at}: phone layout`);
    if (m.content < 320) failures.push(`${at}: middle column ${m.content} px`);
    if (m.field < 280) failures.push(`${at}: search field ${m.field} px`);
    // The chip row scrolls sideways (as on a phone); at 720 px two chips and the switch fit.
    if (m.chipsVisible < 2) failures.push(`${at}: only ${m.chipsVisible} filter chips visible`);
    if (m.resultRow < 280 || m.libraryRow < 280) failures.push(`${at}: rows ${m.resultRow}/${m.libraryRow} px`);
    await page.close();
  }

  // The favorites preset opens the same filtered library as its "Show all" button.
  const filtered = await open({ width: 1100, height: 800, params: { lang: "en", tab: "favorites", data: "demo", show: "library", filter: "album" } });
  try {
    report.favoriteAlbums = await filtered.eval(`(() => {
      const root = window.masshaPreview.card.pool.peek("library").shadowRoot;
      return { category: root.querySelector(".chip[aria-pressed=true]").textContent.trim(), favorite: root.querySelector(".fav").getAttribute("aria-pressed") };
    })()`);
    if (report.favoriteAlbums.category !== "Albums" || report.favoriteAlbums.favorite !== "true") failures.push("Favorites preview did not open favorite albums");
  } finally { await filtered.close(); }

  // Both drawer buttons must remain operable from their rails, including in mirrored layouts.
  report.columnFolds = [];
  for (const [width, lang] of [[1440, "de"], [720, "de"], [1024, "ar"]]) {
    const page = await open({ width: width + 16, height: 800, params: { width: String(width), lang, tab: "discover", queue: "full" } });
    try {
      const measurements = await page.eval(`(async () => {
        ${PAGE_HELPERS}
        const queue = q('massha-queue'), nav = q('.nav');
        const sideButton = q('.side .column-toggle'), queueButton = q('.queue .column-toggle');
        const measure = () => {
          const side = rect(q('.side')), footer = rect(q('.side .home-row')), brand = q('.nav-head .brand');
          if (Math.abs(side.bottom - footer.bottom) > 1 || !q('.home').checkVisibility()) throw Error('Home link is not pinned to the bottom');
          if (brand.textContent !== 'Music Assistant' || brand.checkVisibility() !== nav.querySelector('.label').checkVisibility()) throw Error('Unexpected sidebar brand');
          if (queue.shadowRoot.querySelector('.now')) throw Error('Duplicate now-playing summary in the side queue');
          return { center: rect(q('.content')).width, labels: q('.side .label').checkVisibility(), queueVisible: queue.checkVisibility() };
        };
        const toggle = async (button) => {
          const box = rect(button);
          if (!button.contains(layout().shadowRoot.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) throw Error('Fold button unreachable');
          button.focus(); button.click(); await settle();
          if (layout().shadowRoot.activeElement !== button) throw Error('Fold button lost focus');
          return measure();
        };
        const open = measure(), rail = await toggle(sideButton);
        for (const button of nav.querySelectorAll('button.nav-item')) {
          const icon = button.querySelector('ha-icon'), b = rect(icon), col = rect(q('.side'));
          if (!icon.checkVisibility() || b.width < 1 || b.left < col.left || b.right > col.right || !button.title || button.title !== button.getAttribute('aria-label')) throw Error('Missing, clipped or unnamed rail icon');
        }
        const search = q('#nav-search'); search.focus(); search.click(); await settle();
        if (search.getAttribute('aria-current') !== 'page' || sideButton.getAttribute('aria-expanded') !== 'false') throw Error('Collapsed navigation did not select the view in place');
        return [open, rail, await toggle(queueButton), await toggle(sideButton), await toggle(queueButton)];
      })()`);
      const [initial, noNav, both, noQueue, restored] = measurements;
      if (!(noNav.center > initial.center && both.center > noNav.center && both.center > noQueue.center && noQueue.center > restored.center && Math.abs(initial.center - restored.center) < 1
        && !noNav.labels && noNav.queueVisible && !both.labels && !both.queueVisible && noQueue.labels && !noQueue.queueVisible && restored.labels && restored.queueVisible)) {
        failures.push(`column folding at ${width}px (${lang}): ${JSON.stringify(measurements)}`);
      }
      report.columnFolds.push({ width, lang, measurements });
    } finally { await page.close(); }
  }
  report.failures = failures;
  writeFileSync(join(out, "layout.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(`layout: ${report.modes.length} mode steps, ${report.stillness.reduce((n, r) => n + r.clicks.length, 0)} navigation clicks, ${report.rows.length} row cases, ${report.center.length} widths`);
  failures.push(...await rtlChecks({ open, out }));
  return failures;
}
