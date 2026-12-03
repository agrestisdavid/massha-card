import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function measureBar() {
  const bar = document.querySelector("massha-player-bar");
  const root = bar.shadowRoot;
  const visible = (sel) => [...root.querySelectorAll(sel)].some((el) => el.checkVisibility());
  const box = (sel) => {
    const el = root.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) };
  };
  const name = root.querySelector(".pname");
  const title = root.querySelector(".title");
  // Content wider than its column (it would spill into the next one).
  const overflow = [".now", ".controls", ".side"].filter((sel) => {
    const el = root.querySelector(sel);
    return el && el.scrollWidth > el.clientWidth + 1;
  });
  return {
    barWidth: Math.round(bar.getBoundingClientRect().width),
    barHeight: Math.round(root.querySelector(".bar").getBoundingClientRect().height),
    times: visible(".time"),
    shuffle: visible(".shuffle"),
    repeat: visible(".repeat"),
    volumeSlider: visible(".vol-inline massha-slider"),
    volumeIcon: visible(".vol-toggle"),
    speakerNameCut: name ? name.scrollWidth > name.clientWidth : null,
    titleCut: title ? title.scrollWidth > title.clientWidth : null,
    overflow,
    columns: { now: box(".now"), center: box(".center"), side: box(".side"), speaker: box(".speaker"), volume: box(".volume-slider") },
  };
}

/** Center of an element inside the player's shadow root (page coordinates). */
const centerOf = (host, selector) => `(() => {
  const el = ${host === "massha-now-playing-full" ? "window.masshaPreview.card.pool.peek('now_playing')" : `document.querySelector(${JSON.stringify(host)})`}.shadowRoot.querySelector(${JSON.stringify(selector)});
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
})()`;

async function touchDrag(page, from, dy, steps = 8, stepMs = 16) {
  const point = (y) => [{ x: from.x, y, id: 1 }];
  await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(from.y) });
  for (let i = 1; i <= steps; i++) {
    await page.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(from.y + (dy * i) / steps) });
    await new Promise((r) => setTimeout(r, stepMs));
  }
  await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await new Promise((r) => setTimeout(r, 120));
}

const overlayHidden = "!window.masshaPreview.card.fullscreenOpen";
const reopen = "(async () => { window.masshaPreview.card.shadowRoot.querySelector('massha-panel-layout').shadowRoot.querySelector('massha-player-bar').shadowRoot.querySelector('button.open').click(); await new Promise((r) => setTimeout(r, 120)); return true; })()";
/** Element focused inside the player (deep), described by its class and label. */
const focused = `(() => {
  let el = document.activeElement;
  while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
  return el ? (el.getAttribute('aria-label') || el.className || el.tagName) : null;
})()`;

// Measure the actual card, not the viewport: dashboards may grant a short panel.
function fullPlayerGeometry() {
  const full = window.masshaPreview.card.pool.peek("now_playing");
  const box = el => {
    const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
    return { left, top, right, bottom, width, height };
  };
  const host = box(full);
  const parts = {};
  for (const selector of [".head", ".art.cover massha-cover", ".info", ".tools", ".queue"]) {
    const element = full.shadowRoot.querySelector(selector);
    if (element?.checkVisibility()) parts[selector] = box(element);
  }
  const clipped = Object.entries(parts).filter(([, r]) => r.top < host.top - 1 || r.bottom > host.bottom + 1 || r.left < host.left - 1 || r.right > host.right + 1).map(([name]) => name);
  return { host, parts, clipped };
}

// Updating starts from this run's gallery measurements, never from a saved variant.
export function checkBarMeasurements(fixture, measurements, update) {
  if (update) {
    writeFileSync(fixture, JSON.stringify(measurements, null, 2) + "\n");
    return [];
  }
  // Compare behavior, not platform-dependent text widths and pixel positions.
  const reference = JSON.parse(readFileSync(fixture, "utf8"));
  const failures = [];
  for (const [width, { plain }] of Object.entries(measurements)) {
    for (const key of ["barHeight", "times", "shuffle", "repeat", "volumeSlider", "volumeIcon", "titleCut", "speakerNameCut", "overflow"]) {
      if (JSON.stringify(plain[key]) !== JSON.stringify(reference[width]?.plain?.[key])) failures.push(`player bar ${width}px: ${key}`);
    }
  }
  return failures;
}

export async function playerChecks({ open, out, errors, updateMeasurements }) {
  const results = {};
  // Touch: phone layout with touch emulation.
  const page = await open({ width: 390, height: 844, params: { layout: "phone", panel: "fullscreen", height: "calc(100vh - 16px)", queue: "full" } });
  try {
    await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    const cover = await page.eval(centerOf("massha-now-playing-full", ".art.cover"));
    await touchDrag(page, cover, 40, 2, 120);
    results.shortSwipeKeepsOpen = (await page.eval(overlayHidden)) === false;
    results.shortSwipeSnapsBack = (await page.eval("window.masshaPreview.card.pool.peek('now_playing').shadowRoot.querySelector('.full').style.transform")) === "";
    await touchDrag(page, cover, 220);
    results.swipeCloses = (await page.eval(overlayHidden)) === true;
    await page.eval(reopen);
    results.reopenFocusesPlay = (await page.eval(focused)) === "Pausieren";
    // Queue view: a swipe on the list scrolls it and does not close.
    await page.eval("window.masshaPreview.card.pool.peek('now_playing').shadowRoot.querySelector('.queue-toggle').click()");
    await new Promise((r) => setTimeout(r, 400));
    const list = await page.eval(centerOf("massha-now-playing-full", "aside.queue"));
    await touchDrag(page, list, -200);
    results.queueSwipeKeepsOpen = (await page.eval(overlayHidden)) === false;
    // Tab from the toggle goes into the queue.
    await page.eval("window.masshaPreview.card.pool.peek('now_playing').shadowRoot.querySelector('.queue-toggle').focus()");
    await page.key("Tab");
    results.tabAfterToggle = await page.eval(focused);
    results.tabAfterToggleInQueue = await page.eval(`(() => {
      const full = window.masshaPreview.card.pool.peek('now_playing');
      const q = full.shadowRoot.querySelector('massha-queue');
      return Boolean(q.shadowRoot.activeElement) || full.shadowRoot.activeElement === q;
    })()`);
    // Esc closes; the close button as well.
    await page.key("Escape");
    results.escCloses = (await page.eval(overlayHidden)) === true;
    await page.eval(reopen);
    await page.eval("window.masshaPreview.card.pool.peek('now_playing').shadowRoot.querySelector('.close').click()");
    results.closeButtonCloses = (await page.eval(overlayHidden)) === true;
  } finally {
    await page.close();
  }
  // Missing a playback control must not open the full-card player.
  const bars = await open({ page: "components", params: { gallery: "bars" }, width: 1366, height: 860 });
  try {
    await bars.eval(`(() => {
      window.__fs = 0;
      document.addEventListener('massha-fullscreen', () => { window.__fs += 1; });
      return true;
    })()`);
    const click = async (selector, dx = 0) => {
      const p = await bars.eval(centerOf("massha-player-bar", selector));
      for (const type of ["mousePressed", "mouseReleased"]) {
        await bars.send("Input.dispatchMouseEvent", { type, x: p.x + dx, y: p.y, button: "left", clickCount: 1 });
      }
      await new Promise((r) => setTimeout(r, 60));
      return bars.eval("window.__fs");
    };
    results.barPlayDoesNotOpen = (await click(".play")) === 0;
    // The empty room between the transport and the right edge of the center column.
    results.barSurfaceDoesNotOpen = (await click(".controls", 200)) === 0;
    results.barCoverOpens = (await click("button.open")) === 1;
  } finally {
    await bars.close();
  }
  // Mini player: tapping the title opens the player, tapping the speaker does not.
  const mini = await open({ page: "components", params: { gallery: "bars", variant: "mini" }, width: 390, height: 844 });
  try {
    await mini.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await mini.eval("(() => { window.__fs = 0; document.addEventListener('massha-fullscreen', () => { window.__fs += 1; }); return true; })()");
    const tap = async (selector) => {
      const p = await mini.eval(centerOf("massha-player-bar", selector));
      await mini.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
      await mini.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await new Promise((r) => setTimeout(r, 120));
      return mini.eval("window.__fs");
    };
    results.miniSpeakerDoesNotOpen = (await tap(".speaker")) === 0;
    results.miniTapOpens = (await tap("button.open")) === 1;
  } finally {
    await mini.close();
  }
  const failures = Object.entries(results).filter(([, value]) => value === false).map(([name]) => name);
  const sizes = [[1920,1080], [1366,768], [1024,768], [390,844], [390,844,"fullscreen-queue"], [1024,600], [844,390]];
  const geometry = [];
  for (const [width, height, panel = "fullscreen"] of sizes) {
    const page = await open({ width, height, params: { view: "panel", panel, queue: "full" } });
    try {
      const measured = await page.eval(`(${fullPlayerGeometry.toString()})()`);
      const expectsQueue = width >= 720 || panel === "fullscreen-queue";
      if (Boolean(measured.parts[".queue"]) !== expectsQueue || !measured.parts[".info"] || measured.clipped.length) {
        failures.push(`full player ${width}x${height} ${panel}: unexpected geometry (${measured.clipped.join(", ")})`);
      }
      geometry.push({ width, height, panel, ...measured });
    } finally { await page.close(); }
  }
  writeFileSync(join(out, "player.json"), JSON.stringify({ input: results, geometry }, null, 2) + "\n");
  const measurements = {};
  for (const width of [720, 800, 1024, 1366, 1920]) {
    const bar = await open({ page: "components", params: { gallery: "bars", names: "long" }, width, height: 860 });
    try { measurements[width] = { plain: await bar.eval(`(${measureBar.toString()})()`) }; }
    finally { await bar.close(); }
  }
  writeFileSync(join(out, "player-bar.json"), JSON.stringify(measurements, null, 2) + "\n");
  const fixture = new URL("../../test/player-bar/fixtures/measurements.json", import.meta.url);
  if (!updateMeasurements || (!failures.length && !errors.length)) {
    failures.push(...checkBarMeasurements(fixture, measurements, updateMeasurements));
  }
  console.log(`player: ${Object.keys(results).length - 1} input checks, ${geometry.length} overlay layouts, 5 bar widths`);
  return failures;
}
