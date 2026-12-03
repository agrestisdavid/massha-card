// Real-browser checks for the queue toggle of the full-card player.
//
// The checks drive the fixture-backed preview with mouse and keyboard input. They find the
// queue control by its translated accessible name and its aria-pressed/aria-expanded state,
// not by a CSS class, so the implementation can move or restyle the button. The fixture
// preview stays offline: no Home Assistant connection, no media action and no real queue.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { englishFile, readCatalog } from "../i18n/catalogs.mjs";

const QUEUE_LABEL_KEY = "now-playing-full.queue";
const PLAYER_ID = "media_player.living_room";
const CENTER_TOLERANCE_PX = 2;
const SPLIT_MIN_PX = 24;
const TOP_BAND_PX = 96;
const EDGE_BAND_PX = 32;
const SIDE_QUADRANT = 0.25;

const PREVIEW_PARAMS = {
  view: "panel",
  panel: "fullscreen",
  queue: "full",
  data: "fixtures",
  player: PLAYER_ID,
  tab: "discover",
  height: "calc(100vh - 16px)",
};

const PAGE_HELPERS = `
  const card = window.masshaPreview.card;
  const layout = () => card.shadowRoot.querySelector("massha-panel-layout");
  const player = () => layout()?.shadowRoot.querySelector("massha-now-playing-full");
  const dialog = () => player()?.shadowRoot.querySelector('[role="dialog"][aria-modal="true"]');
  const box = (element) => {
    const rect = element?.getBoundingClientRect();
    return rect ? {
      left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
      width: rect.width, height: rect.height,
      centerX: rect.left + rect.width / 2, centerY: rect.top + rect.height / 2,
    } : null;
  };
  const visible = (element) => Boolean(
    element && element.isConnected &&
    (typeof element.checkVisibility !== "function" || element.checkVisibility())
  );
  const accessibleName = (element) => {
    if (!element) return "";
    const ids = (element.getAttribute("aria-labelledby") || "").split(/\\s+/).filter(Boolean);
    if (ids.length) {
      const root = element.getRootNode();
      const text = ids.map((id) => root.getElementById?.(id)?.textContent ?? "").join(" ").trim();
      if (text) return text.replace(/\\s+/g, " ");
    }
    return (element.getAttribute("aria-label") || element.textContent || "").trim().replace(/\\s+/g, " ");
  };
  const allDeep = (root) => {
    const out = [];
    const visit = (node) => {
      out.push(node);
      if (node.shadowRoot) for (const child of node.shadowRoot.children) visit(child);
      if (node.children) for (const child of node.children) visit(child);
    };
    visit(root);
    return out;
  };
  const buttonsNamed = (label, root = player()) => root
    ? allDeep(root).filter((element) => element instanceof HTMLElement && element.matches("button") && accessibleName(element) === label)
    : [];
  const visibleButtonsNamed = (label, root) => buttonsNamed(label, root).filter(visible);
  const stateOf = (button) => {
    if (!button) return null;
    const pressed = button.getAttribute("aria-pressed");
    const expanded = button.getAttribute("aria-expanded");
    return {
      pressed, expanded,
      present: pressed !== null || expanded !== null,
      consistent: pressed === null || expanded === null || pressed === expanded,
      shown: pressed === "true" || expanded === "true",
    };
  };
  const queueHost = () => dialog()?.querySelector("massha-queue");
  const queueRegion = () => {
    const host = queueHost();
    return host?.closest("aside") ?? host?.parentElement ?? null;
  };
  const deepActive = () => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return active ?? null;
  };
  const containsDeep = (container, node) => {
    let current = node;
    while (current) {
      if (current === container) return true;
      current = current.parentNode ?? current.host ?? null;
    }
    return false;
  };
  const deepHit = (x, y) => {
    let element = document.elementFromPoint(x, y);
    for (;;) {
      const inner = element?.shadowRoot?.elementFromPoint?.(x, y);
      if (!inner || inner === element) return element;
      element = inner;
    }
  };
  const focusableIn = (root) => {
    const out = [];
    const visit = (node) => {
      if (!(node instanceof HTMLElement)) return;
      if (node.hasAttribute("inert") || node.hidden) return;
      const tabbable = node.matches("button, input, select, textarea, a[href], [tabindex]") &&
        node.tabIndex >= 0 && !node.hasAttribute("disabled") &&
        node.getAttribute("aria-hidden") !== "true" &&
        (typeof node.checkVisibility !== "function" || node.checkVisibility());
      if (tabbable) out.push(node);
      if (node.shadowRoot) for (const child of node.shadowRoot.children) visit(child);
      for (const child of node.children) visit(child);
    };
    if (root) for (const child of root.children) visit(child);
    return out;
  };
  const snapshot = () => {
    const mock = window.masshaPreview.mock;
    const entity = mock.hass.states[card.playerId];
    const entries = [...document.querySelectorAll("#log li")].map((entry) => entry.textContent ?? "");
    const serviceCalls = entries
      .filter((entry) => !entry.includes("  WS "))
      .map((entry) => entry.split("\\n")[0]?.match(/([a-z_]+\\.[a-z_]+)(?: \\(response\\))?$/)?.[1] ?? null)
      .filter(Boolean);
    const isRead = (name) => /^music_assistant\\.get_|^music_assistant\\.search$|\\.browse_media$/.test(name);
    const readCalls = serviceCalls.filter(isRead);
    const mutatingCalls = serviceCalls.filter((name) => !isRead(name));
    return {
      logCount: entries.length,
      serviceCalls,
      readCalls,
      mutatingCalls,
      wsCount: entries.length - serviceCalls.length,
      state: entity?.state ?? null,
      title: entity?.attributes?.media_title ?? null,
      position: entity?.attributes?.media_position ?? null,
      positionUpdatedAt: entity?.attributes?.media_position_updated_at ?? null,
      localStorage: localStorage.length,
      sessionStorage: sessionStorage.length,
    };
  };
  const styleOf = (button) => {
    if (!button) return null;
    const style = getComputedStyle(button);
    return {
      background: style.backgroundColor,
      color: style.color,
      boxShadow: style.boxShadow,
      borderColor: style.borderColor,
      borderWidth: style.borderWidth,
      outlineColor: style.outlineColor,
      outlineStyle: style.outlineStyle,
      filter: style.filter,
      opacity: style.opacity,
      icon: button.querySelector("ha-icon")?.getAttribute("icon") ?? null,
    };
  };
  const wait = async (ms = 120) => {
    for (let frame = 0; frame < 5; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
    await card.updateComplete;
    await layout()?.updateComplete;
    await player()?.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, ms));
  };
`;

const evaluate = (page, body) => page.eval(`(async () => { ${PAGE_HELPERS} ${body} })()`);

async function settle(page, ms = 120) {
  await evaluate(page, `await wait(${ms}); return true;`);
}

async function clickPoint(page, point) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    await page.send("Input.dispatchMouseEvent", {
      type, x: Math.round(point.x), y: Math.round(point.y), button: "left", clickCount: 1,
    });
  }
  return true;
}

const KEYS = {
  Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: "\r", unmodifiedText: "\r" },
  Space: { key: " ", code: "Space", windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32, text: " ", unmodifiedText: " " },
};

async function pressKey(page, name) {
  const entry = KEYS[name];
  if (!entry) throw new Error(`unsupported key ${name}`);
  await page.send("Input.dispatchKeyEvent", { type: "keyDown", ...entry });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...entry });
}

async function loadQueueLabels() {
  const english = await readCatalog(englishFile);
  const labels = new Map([["en", english[QUEUE_LABEL_KEY]]]);
  for (const language of ["de", "ar"]) {
    const file = fileURLToPath(new URL(`../../src/i18n/locales/${language}.ts`, import.meta.url));
    labels.set(language, (await readCatalog(file))[QUEUE_LABEL_KEY] ?? english[QUEUE_LABEL_KEY]);
  }
  return labels;
}

function makeChecks(name) {
  const checks = [];
  const failures = [];
  const check = (label, ok, detail) => {
    checks.push({ name: label, ok: Boolean(ok), detail });
    if (!ok) failures.push(`${name}: ${label}${detail === undefined ? "" : ` (${detail})`}`);
  };
  return { checks, failures, check };
}

/** Only the parts a queue toggle must not change: service calls, playback data and storage. */
function sameOperations(before, after, { allowReads = false } = {}) {
  const stable = (snapshot) => snapshot && ({
    mutatingCalls: snapshot.mutatingCalls,
    ...(allowReads ? {} : { readCalls: snapshot.readCalls }),
    state: snapshot.state,
    title: snapshot.title,
    position: snapshot.position,
    positionUpdatedAt: snapshot.positionUpdatedAt,
    localStorage: snapshot.localStorage,
    sessionStorage: snapshot.sessionStorage,
  });
  return JSON.stringify(stable(before)) === JSON.stringify(stable(after));
}

const toggleExpression = (label) => `visibleButtonsNamed(${JSON.stringify(label)})[0]`;

function placementOf(body) {
  return `(() => {
    const button = ${body};
    const surface = dialog();
    if (!button || !surface) return null;
    const b = box(button);
    const d = box(surface);
    const direction = getComputedStyle(surface).direction;
    const hit = deepHit(b.centerX, b.centerY);
    const title = queueHost()?.shadowRoot.querySelector('.head h2');
    const h = title && visible(title) ? box(title) : null;
    const gapToTitle = h ? (direction === 'rtl' ? b.left - h.right : h.left - b.right) : null;
    const besideTitle = h && gapToTitle >= -1 && gapToTitle <= 16 && Math.abs(h.centerY - b.centerY) <= 5;
    const edgeGap = direction === "rtl" ? b.left - d.left : d.right - b.right;
    const side = direction === "rtl"
      ? b.centerX <= d.left + d.width * ${SIDE_QUADRANT}
      : b.centerX >= d.left + d.width * (1 - ${SIDE_QUADRANT});
    return {
      direction, button: b, dialog: d, edgeGap, side, besideTitle: Boolean(besideTitle), gapToTitle,
      inside: b.left >= d.left - 1 && b.right <= d.right + 1 && b.top >= d.top - 1 && b.bottom <= d.bottom + 1,
      top: b.top - d.top,
      topBand: b.top - d.top <= ${TOP_BAND_PX},
      edgeBand: edgeGap <= ${EDGE_BAND_PX},
      notCovered: containsDeep(button, hit) || accessibleName(hit?.closest?.("button")) === accessibleName(button),
      hit: hit?.tagName?.toLowerCase?.() ?? null,
    };
  })()`;
}

async function initialView(page, label) {
  return evaluate(page, `
    const label = ${JSON.stringify(label)};
    const toggle = visibleButtonsNamed(label)[0];
    const region = queueRegion();
    const host = queueHost();
    const cover = dialog()?.querySelector("massha-cover");
    const globalVisible = allDeep(document.body)
      .filter((element) => element instanceof HTMLElement && element.matches("button") && visible(element) && accessibleName(element) === label);
    return {
      label,
      mode: layout()?.getAttribute("mode") ?? null,
      playerWide: Boolean(player()?.hasAttribute("wide")),
      fullscreen: Boolean(layout()?.fullscreenOpen),
      direction: dialog() ? getComputedStyle(dialog()).direction : null,
      dialog: box(dialog()),
      player: box(player()),
      toggleCount: buttonsNamed(label).length,
      visibleToggleCount: visibleButtonsNamed(label).length,
      globalVisibleCount: globalVisible.length,
      toggle: box(toggle),
      toggleFocusable: Boolean(toggle && toggle.tabIndex >= 0),
      toggleState: stateOf(toggle),
      toggleStyle: styleOf(toggle),
      queue: region ? { ...box(region), label: region.getAttribute("aria-label"), visible: visible(region), hidden: Boolean(region.hidden) } : null,
      queueHost: Boolean(host),
      queueHostVisible: visible(host),
      queueWidth: box(region)?.width ?? 0,
      cover: box(cover),
      coverVisible: visible(cover),
      snapshot: snapshot(),
    };
  `);
}

async function hiddenView(page, label) {
  return evaluate(page, `
    const label = ${JSON.stringify(label)};
    const toggle = visibleButtonsNamed(label)[0];
    const region = queueRegion();
    const host = queueHost();
    const cover = dialog()?.querySelector("massha-cover");
    const focusables = focusableIn(region);
    const queueButton = region
      ? allDeep(region).find((element) => element instanceof HTMLElement && element.matches("button"))
      : null;
    const activeBefore = deepActive();
    let queueFocusRefused = true;
    if (queueButton) {
      queueButton.focus();
      queueFocusRefused = !containsDeep(region, deepActive());
    }
    if (toggle) toggle.focus();
    await wait(40);
    const globalVisible = allDeep(document.body)
      .filter((element) => element instanceof HTMLElement && element.matches("button") && visible(element) && accessibleName(element) === label);
    const b = box(toggle);
    const d = box(dialog());
    return {
      toggleCount: buttonsNamed(label).length,
      visibleToggleCount: visibleButtonsNamed(label).length,
      globalVisibleCount: globalVisible.length,
      toggle: b,
      toggleFocusable: Boolean(toggle && toggle.tabIndex >= 0),
      toggleState: stateOf(toggle),
      toggleStyle: styleOf(toggle),
      toggleVisible: visible(toggle),
      activeIsToggle: activeBefore === toggle || containsDeep(toggle, activeBefore),
      queueFocusRefused,
      queueFocusables: focusables.length,
      queue: region ? { ...box(region), label: region.getAttribute("aria-label"), visible: visible(region), hidden: Boolean(region.hidden), inert: region.hasAttribute("inert") } : null,
      queueHost: Boolean(host),
      queueHostVisible: visible(host),
      queueWidth: box(region)?.width ?? 0,
      cover: box(cover),
      coverVisible: visible(cover),
      centerDelta: d ? (box(cover)?.centerX ?? Number.NaN) - d.centerX : null,
      dialog: d,
      snapshot: snapshot(),
      storedQueue: Boolean(window.__fqQueue?.isConnected),
      storedScroll: Boolean(window.__fqScroll?.isConnected),
      scrollTop: window.__fqScroll?.scrollTop ?? null,
    };
  `);
}

async function shownView(page, label) {
  return evaluate(page, `
    const label = ${JSON.stringify(label)};
    const toggle = visibleButtonsNamed(label)[0];
    const region = queueRegion();
    const host = queueHost();
    const cover = dialog()?.querySelector("massha-cover");
    const b = box(toggle);
    const d = box(dialog());
    const coverBox = box(cover);
    const active = deepActive();
    const globalVisible = allDeep(document.body)
      .filter((element) => element instanceof HTMLElement && element.matches("button") && visible(element) && accessibleName(element) === label);
    if (host) window.__fqQueue = host;
    return {
      toggleCount: buttonsNamed(label).length,
      visibleToggleCount: visibleButtonsNamed(label).length,
      globalVisibleCount: globalVisible.length,
      toggle: b,
      toggleFocusable: Boolean(toggle && toggle.tabIndex >= 0),
      toggleState: stateOf(toggle),
      toggleVisible: visible(toggle),
      activeIsToggle: active === toggle || containsDeep(toggle, active),
      queue: region ? { ...box(region), label: region.getAttribute("aria-label"), visible: visible(region) } : null,
      queueHost: Boolean(host),
      queueHostVisible: visible(host),
      queueWidth: box(region)?.width ?? 0,
      cover: coverBox,
      coverVisible: visible(cover),
      centerDelta: coverBox && d ? coverBox.centerX - d.centerX : null,
      direction: dialog() ? getComputedStyle(dialog()).direction : null,
      dialog: d,
      snapshot: snapshot(),
      storedQueue: Boolean(window.__fqQueue?.isConnected),
      storedScroll: Boolean(window.__fqScroll?.isConnected),
      scrollTop: window.__fqScroll?.scrollTop ?? null,
    };
  `);
}

async function prepareState(page, label) {
  return evaluate(page, `
    const label = ${JSON.stringify(label)};
    const host = queueHost();
    const scroll = host?.shadowRoot
      ? [...host.shadowRoot.querySelectorAll("*")].find((element) =>
          element.scrollHeight > element.clientHeight + 40 && ["auto", "scroll"].includes(getComputedStyle(element).overflowY))
      : null;
    if (scroll) scroll.scrollTop = Math.min(240, scroll.scrollHeight - scroll.clientHeight);
    const toggle = visibleButtonsNamed(label)[0];
    toggle?.focus();
    await wait(80);
    window.__fqQueue = host;
    window.__fqScroll = scroll;
    window.__fqButton = toggle;
    window.__fqScrollTop = scroll?.scrollTop ?? null;
    return {
      scrollTop: scroll?.scrollTop ?? null,
      scrollMax: scroll ? scroll.scrollHeight - scroll.clientHeight : null,
      toggleState: stateOf(toggle),
      toggleStyle: styleOf(toggle),
      snapshot: snapshot(),
    };
  `);
}

async function closeFullscreen(page) {
  await page.key("Escape");
  await settle(page, 160);
  return evaluate(page, `
    const queue = layout()?.shadowRoot.querySelector("aside[aria-label]");
    const shellQueue = queue?.querySelector("massha-queue");
    return {
      fullscreen: Boolean(layout()?.fullscreenOpen),
      overlay: Boolean(player()),
      shellQueue: Boolean(queue),
      shellQueueVisible: visible(queue),
      shellQueueHasList: Boolean(shellQueue),
      barVisible: visible(layout()?.shadowRoot.querySelector("massha-player-bar")),
    };
  `);
}

async function openFromBar(page) {
  const point = await evaluate(page, `
    const title = window.masshaPreview.mock.hass.states[card.playerId]?.attributes?.media_title ?? "";
    const bar = layout()?.shadowRoot.querySelector("massha-player-bar");
    const candidates = bar ? [...bar.shadowRoot.querySelectorAll("button")].filter(visible) : [];
    const open = candidates.find((button) => accessibleName(button).includes(title)) ??
      candidates.find((button) => button.querySelector("massha-cover"));
    if (!open) return null;
    const r = open.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: accessibleName(open) };
  `);
  if (!point) return null;
  await clickPoint(page, point);
  await settle(page, 320);
  const open = await evaluate(page, `return Boolean(layout()?.fullscreenOpen);`);
  return open ? point : null;
}

function placementDetail(placement) {
  if (!placement) return "missing";
  return JSON.stringify({
    direction: placement.direction,
    gap: Math.round(placement.edgeGap * 10) / 10, titleGap: placement.gapToTitle,
    top: Math.round(placement.top * 10) / 10,
    inside: placement.inside,
    side: placement.side,
    topBand: placement.topBand,
    edgeBand: placement.edgeBand,
    notCovered: placement.notCovered,
  });
}

async function runToggleScenario({ open, name, width, height, language, expectedMode, label, shots, out }) {
  const { checks, failures, check } = makeChecks(name);
  const scenario = { name, width, height, language, expectedMode, label, steps: {}, skipped: [] };
  const page = await open({ width, height, stable: true, params: { ...PREVIEW_PARAMS, lang: language } });
  try {
    await settle(page, 160);
    const first = await initialView(page, label);
    scenario.steps.initial = first;

    check("the preview starts in the expected layout mode", first.mode === expectedMode, `${first.mode} instead of ${expectedMode}`);
    check("the full-card player is open", first.fullscreen);
    check("the queue label is translated", Boolean(label), String(label));
    check("the default queue is present and visible", Boolean(first.queue?.visible && first.queueWidth > 0), JSON.stringify(first.queue));
    check("the full queue element is visible by default", first.queueHost && first.queueHostVisible);
    check("the queue region has an accessible label", Boolean(first.queue?.label), first.queue?.label);
    check("the cover is visible by default", first.coverVisible);
    check("the player has exactly one queue toggle", first.toggleCount === 1, `${first.toggleCount} found`);
    check("exactly one queue-labelled button is visible on the page", first.globalVisibleCount === 1, `${first.globalVisibleCount} visible`);

    if (first.visibleToggleCount !== 1) {
      scenario.skipped.push("queue toggle checks need exactly one visible queue toggle");
      return { scenario, checks, failures };
    }
    check("the queue toggle is visible", Boolean(first.toggle));
    check("the queue toggle is keyboard focusable", first.toggleFocusable);
    check("the queue toggle exposes aria-pressed or aria-expanded", Boolean(first.toggleState?.present));
    check("the toggle state is consistent", Boolean(first.toggleState?.consistent));
    check("the toggle indicates that the queue is shown", Boolean(first.toggleState?.shown));

    const shownPlacement = await evaluate(page, `return ${placementOf(toggleExpression(label))};`);
    scenario.steps.shownPlacement = shownPlacement;
    check("the shown toggle sits immediately before the queue title", Boolean(shownPlacement?.inside && shownPlacement.topBand && shownPlacement.besideTitle), placementDetail(shownPlacement));
    check("the toggle is not covered by another control or the queue heading", Boolean(shownPlacement?.notCovered), placementDetail(shownPlacement));

    if (shots) await page.shot(join(out, `${name}-shown.png`));

    const prepared = await prepareState(page, label);
    scenario.steps.prepared = prepared;
    check("the fixture queue is long enough to scroll", Boolean(prepared.scrollMax > 0), `${prepared.scrollMax}`);
    check("the fixture queue starts scrolled", Boolean(prepared.scrollTop > 0), `${prepared.scrollTop}`);

    const hidePoint = shownPlacement?.button
      ? { x: shownPlacement.button.centerX, y: shownPlacement.button.centerY }
      : null;
    check("the queue toggle has a clickable center", Boolean(hidePoint));
    if (!hidePoint) {
      scenario.skipped.push("queue toggle checks need a clickable toggle center");
      return { scenario, checks, failures };
    }
    await clickPoint(page, hidePoint);
    await settle(page, 160);

    const hidden = await hiddenView(page, label);
    scenario.steps.hidden = hidden;
    check("a mouse click hides the queue", Boolean(hidden.toggleState?.shown === false));
    check("the toggle state says hidden", Boolean(hidden.toggleState?.present && hidden.toggleState.consistent && hidden.toggleState.shown === false));
    check("the queue region is not visible", Boolean(hidden.queue && !hidden.queue.visible), JSON.stringify(hidden.queue));
    check("the full queue element is hidden", hidden.queueHost && !hidden.queueHostVisible);
    check("the queue reserves no column width", hidden.queueWidth <= 1, `${hidden.queueWidth}px`);
    check("the hidden queue has no keyboard stop", hidden.queueFocusables === 0, `${hidden.queueFocusables} stops`);
    check("a hidden queue button cannot take the focus", hidden.queueFocusRefused);
    check("the queue element stays mounted", hidden.storedQueue);
    check("the cover is horizontally centered in the whole player", Math.abs(hidden.centerDelta ?? Number.NaN) <= CENTER_TOLERANCE_PX, `${Math.round((hidden.centerDelta ?? Number.NaN) * 10) / 10}px`);
    check("the cover stays visible", Boolean(hidden.coverVisible));
    check("the toggle stays visible while the queue is hidden", hidden.toggleVisible);
    check("the toggle stays keyboard focusable while hidden", hidden.toggleFocusable);
    check("the focus stays on the toggle after hiding", hidden.activeIsToggle);
    check("the toggle keeps the queue shown/hidden state", hidden.toggleState?.shown === false);
    check("the toggle keeps its pressed style while hidden", JSON.stringify(hidden.toggleStyle) !== JSON.stringify(prepared.toggleStyle), JSON.stringify(hidden.toggleStyle));

    const hiddenPlacement = await evaluate(page, `return ${placementOf(toggleExpression(label))};`);
    scenario.steps.hiddenPlacement = hiddenPlacement;
    check("the toggle stays in the top corner while hidden", Boolean(hiddenPlacement?.inside && hiddenPlacement.topBand && hiddenPlacement.edgeBand && hiddenPlacement.side && hiddenPlacement.notCovered), placementDetail(hiddenPlacement));
    check("no duplicate queue toggle appears while hidden", hidden.visibleToggleCount === 1 && hidden.globalVisibleCount === 1, `${hidden.visibleToggleCount}/${hidden.globalVisibleCount}`);
    check("hiding the queue makes no service or media call", sameOperations(prepared.snapshot, hidden.snapshot), JSON.stringify(hidden.snapshot));
    check("hiding the queue writes no browser preference", hidden.snapshot.localStorage === first.snapshot.localStorage && hidden.snapshot.sessionStorage === first.snapshot.sessionStorage);

    if (shots) await page.shot(join(out, `${name}-hidden.png`));

    // A Home Assistant state update must not reset the choice.
    await evaluate(page, `window.masshaPreview.mock.setDarkMode(true); await wait(160); return true;`);
    const afterHass = await hiddenView(page, label);
    scenario.steps.afterHass = afterHass;
    check("the hidden queue survives a Home Assistant state update", afterHass.toggleState?.shown === false && afterHass.queueWidth <= 1 && afterHass.queueFocusables === 0);
    check("the cover stays centered after a Home Assistant state update", Math.abs(afterHass.centerDelta ?? Number.NaN) <= CENTER_TOLERANCE_PX);
    check("the state update makes no service or media call", sameOperations(prepared.snapshot, afterHass.snapshot));
    await evaluate(page, `window.masshaPreview.mock.setDarkMode(false); await wait(120); return true;`);

    // Keyboard on the hidden toggle: Space shows the queue again.
    const focusHidden = await evaluate(page, `
      const toggle = visibleButtonsNamed(${JSON.stringify(label)})[0];
      toggle?.focus();
      return deepActive() === toggle;
    `);
    check("the hidden toggle can be focused for keyboard use", Boolean(focusHidden));
    await pressKey(page, "Space");
    await settle(page, 200);
    const shown = await shownView(page, label);
    scenario.steps.shownBySpace = shown;
    check("Space shows the queue again", shown.toggleState?.shown === true && Boolean(shown.queue?.visible));
    check("the restored queue has its column width", shown.queueWidth > 0, `${shown.queueWidth}px`);
    check("the cover returns to the split layout", shown.coverVisible && (shown.direction === "rtl" ? shown.centerDelta > SPLIT_MIN_PX : shown.centerDelta < -SPLIT_MIN_PX), `${shown.centerDelta}`);
    check("the focus stays on the toggle after Space", shown.activeIsToggle);
    check("the queue keeps its scroll position after Space", shown.scrollTop === prepared.scrollTop, `${shown.scrollTop} vs ${prepared.scrollTop}`);
    check("showing the queue makes no service or media call", sameOperations(prepared.snapshot, shown.snapshot));

    // Keyboard on the visible toggle: Enter hides the queue again, and the state must survive
    // closing and reopening the fullscreen player.
    const focusShown = await evaluate(page, `
      const toggle = visibleButtonsNamed(${JSON.stringify(label)})[0];
      toggle?.focus();
      return deepActive() === toggle;
    `);
    check("the visible toggle can be focused for keyboard use", Boolean(focusShown));
    await pressKey(page, "Enter");
    await settle(page, 160);
    const hiddenAgain = await hiddenView(page, label);
    scenario.steps.hiddenByEnter = hiddenAgain;
    check("Enter hides the queue", hiddenAgain.toggleState?.shown === false && hiddenAgain.queueWidth <= 1);
    check("the focus stays on the toggle after Enter", hiddenAgain.activeIsToggle);
    check("the queue stays hidden without a keyboard stop", hiddenAgain.queueFocusables === 0);
    check("the cover is centered again after Enter", Math.abs(hiddenAgain.centerDelta ?? Number.NaN) <= CENTER_TOLERANCE_PX);
    check("the queue stays mounted while hidden", hiddenAgain.storedQueue && hiddenAgain.queueHost);
    check("hiding with Enter makes no service or media call", sameOperations(prepared.snapshot, hiddenAgain.snapshot));

    const shell = await closeFullscreen(page);
    scenario.steps.shellAfterClose = shell;
    check("Escape closes the fullscreen player", !shell.fullscreen && !shell.overlay);
    check("the regular shell is visible after closing", shell.barVisible && shell.shellQueueVisible && shell.shellQueueHasList);

    const opener = await openFromBar(page);
    scenario.steps.reopenOpener = opener;
    check("the fullscreen player can be reopened from the player bar", Boolean(opener));
    if (!opener) {
      scenario.skipped.push("reopen checks need the player bar opener");
      return { scenario, checks, failures };
    }
    const reopenedHidden = await hiddenView(page, label);
    scenario.steps.reopenedHidden = reopenedHidden;
    check("reopening restores the hidden split", reopenedHidden.toggleState?.shown === false && reopenedHidden.queueWidth <= 1);
    check("reopening keeps the queue mounted", reopenedHidden.storedQueue && reopenedHidden.queueHost);
    check("the cover is centered after reopening hidden", Math.abs(reopenedHidden.centerDelta ?? Number.NaN) <= CENTER_TOLERANCE_PX);
    check("no duplicate queue toggle appears after reopening", reopenedHidden.visibleToggleCount === 1 && reopenedHidden.globalVisibleCount === 1);

    const focusReopened = await evaluate(page, `
      const toggle = visibleButtonsNamed(${JSON.stringify(label)})[0];
      toggle?.focus();
      return deepActive() === toggle;
    `);
    check("the toggle is keyboard focusable after reopening", Boolean(focusReopened));
    await pressKey(page, "Space");
    await settle(page, 200);
    const reopenedShown = await shownView(page, label);
    scenario.steps.reopenedShown = reopenedShown;
    check("the reopened hidden queue has no keyboard stop", reopenedHidden.queueFocusables === 0 && reopenedHidden.queueFocusRefused);
    check("the hidden toggle still shows the queue by keyboard after reopening", reopenedShown.toggleState?.shown === true && Boolean(reopenedShown.queue?.visible));
    check("the queue stays mounted after reopening", reopenedShown.storedQueue && reopenedShown.queueHost);

    const shellAgain = await closeFullscreen(page);
    scenario.steps.shellBeforeSecondOpen = shellAgain;
    check("the regular shell is unaffected after the second close", !shellAgain.fullscreen && shellAgain.barVisible && shellAgain.shellQueueVisible && shellAgain.shellQueueHasList);
    const openerAgain = await openFromBar(page);
    check("the fullscreen player can be reopened a second time", Boolean(openerAgain));
    if (!openerAgain) {
      scenario.skipped.push("second reopen checks need the player bar opener");
      return { scenario, checks, failures };
    }
    const finalShown = await shownView(page, label);
    scenario.steps.reopenedShownAgain = finalShown;
    check("reopening restores the shown split", finalShown.toggleState?.shown === true && finalShown.queueWidth > 0 && Boolean(finalShown.queue?.visible));
    check("the queue stays mounted after the second reopen", finalShown.storedQueue && finalShown.queueHost);
    check("no duplicate queue toggle appears after the second reopen", finalShown.visibleToggleCount === 1 && finalShown.globalVisibleCount === 1);
    check("the queue toggle returns beside the title after reopening", Boolean((await evaluate(page, `return ${placementOf(toggleExpression(label))};`))?.besideTitle));

    const finalShell = await closeFullscreen(page);
    scenario.steps.finalShell = finalShell;
    check("the regular shell remains usable at the end", !finalShell.fullscreen && finalShell.barVisible && finalShell.shellQueueVisible && finalShell.shellQueueHasList);

    return { scenario, checks, failures };
  } finally {
    await page.close();
  }
}

async function runPhoneScenario({ open, name, width, height, language, label, shots, out }) {
  const { checks, failures, check } = makeChecks(name);
  const scenario = { name, width, height, language, expectedMode: "phone", label, steps: {}, skipped: [] };
  const page = await open({ width, height, stable: true, params: { ...PREVIEW_PARAMS, lang: language } });
  try {
    await settle(page, 160);
    const first = await initialView(page, label);
    scenario.steps.initial = first;
    check("the preview starts in the phone layout", first.mode === "phone", first.mode);
    check("the full-card player is open", first.fullscreen);
    check("the phone player starts without the queue view", !first.queue?.visible && !first.queueHostVisible);
    check("the phone cover is visible", first.coverVisible);
    check("the phone player has exactly one queue toggle", first.toggleCount === 1, `${first.toggleCount} found`);
    check("exactly one queue-labelled button is visible on the phone", first.globalVisibleCount === 1, `${first.globalVisibleCount} visible`);
    if (first.visibleToggleCount !== 1) {
      scenario.skipped.push("phone checks need exactly one visible queue toggle");
      return { scenario, checks, failures };
    }
    check("the phone toggle is visible and focusable", Boolean(first.toggle) && first.toggleFocusable);
    check("the phone toggle exposes a state", Boolean(first.toggleState?.present && first.toggleState.consistent));
    check("the phone toggle starts unpressed", first.toggleState?.shown === false);

    const focus = await evaluate(page, `
      const toggle = visibleButtonsNamed(${JSON.stringify(label)})[0];
      toggle?.focus();
      return deepActive() === toggle;
    `);
    check("the phone toggle can be focused", Boolean(focus));
    await pressKey(page, "Space");
    await settle(page, 220);
    const shown = await shownView(page, label);
    scenario.steps.shown = shown;
    check("the phone toggle shows the queue", shown.toggleState?.shown === true && Boolean(shown.queue?.visible));
    check("the phone cover gives way to the queue", !shown.coverVisible && shown.queueWidth > 0);
    check("the phone toggle keeps the focus", shown.activeIsToggle);
    const queuePlacement = await evaluate(page, `return ${placementOf(toggleExpression(label))};`);
    check("the phone queue toggle is before the title and reachable", queuePlacement?.besideTitle && queuePlacement.notCovered, placementDetail(queuePlacement));
    check("the phone still has one queue toggle", shown.visibleToggleCount === 1 && shown.globalVisibleCount === 1);
    check("showing the phone queue makes no mutating service or media call", sameOperations(first.snapshot, shown.snapshot, { allowReads: true }));
    if (shots) await page.shot(join(out, `${name}-queue.png`));

    const focusAgain = await evaluate(page, `
      const toggle = visibleButtonsNamed(${JSON.stringify(label)})[0];
      toggle?.focus();
      return deepActive() === toggle;
    `);
    check("the phone toggle stays focusable while the queue is shown", Boolean(focusAgain));
    await pressKey(page, "Enter");
    await settle(page, 180);
    const hidden = await hiddenView(page, label);
    scenario.steps.hidden = hidden;
    check("the phone toggle restores the cover", hidden.toggleState?.shown === false && Boolean(hidden.coverVisible) && hidden.queueWidth <= 1);
    check("the phone queue keeps its state and is not focusable", hidden.storedQueue && hidden.queueFocusables === 0 && hidden.queueFocusRefused);
    check("the phone toggle stays visible and focusable", hidden.toggleVisible && hidden.toggleFocusable);
    check("the phone toggle keeps the focus after hiding", hidden.activeIsToggle);
    check("the phone still has one queue toggle after hiding", hidden.visibleToggleCount === 1 && hidden.globalVisibleCount === 1);
    check("hiding the phone queue makes no service or media call", sameOperations(shown.snapshot, hidden.snapshot));

    const shell = await closeFullscreen(page);
    scenario.steps.shell = shell;
    check("the phone player closes with Escape", !shell.fullscreen && !shell.overlay);
    check("the phone shell player bar stays visible", shell.barVisible);
    return { scenario, checks, failures };
  } finally {
    await page.close();
  }
}

/** Runs the fullscreen queue checks; returns failure texts for tools/check-browser.mjs. */
export async function fullQueueChecks({ open, out, shots }) {
  mkdirSync(out, { recursive: true });
  const labels = await loadQueueLabels();
  const scenarios = [];
  const failures = [];
  const runs = [
    { name: "wide-tall", width: 1920, height: 1080, language: "de", expectedMode: "wide" },
    { name: "tablet", width: 1024, height: 768, language: "de", expectedMode: "tablet" },
    { name: "short-landscape", width: 844, height: 390, language: "de", expectedMode: "tablet" },
    { name: "wide-rtl", width: 1440, height: 900, language: "ar", expectedMode: "wide" },
  ];
  try {
    for (const run of runs) {
      const label = labels.get(run.language) ?? labels.get("en");
      const result = await runToggleScenario({ open, ...run, label, shots, out });
      result.scenario.checks = result.checks;
      result.scenario.failures = result.failures;
      scenarios.push(result.scenario);
      failures.push(...result.failures);
      const passed = result.checks.filter((check) => check.ok).length;
      console.log(`full-queue ${run.name}: ${passed}/${result.checks.length} checks passed`);
    }
    for (const run of [
      { name: "phone", width: 390, height: 844, language: "de" },
      { name: "phone-rtl", width: 390, height: 844, language: "ar" },
    ]) {
      const label = labels.get(run.language) ?? labels.get("en");
      const result = await runPhoneScenario({ open, ...run, label, shots, out });
      result.scenario.checks = result.checks;
      result.scenario.failures = result.failures;
      scenarios.push(result.scenario);
      failures.push(...result.failures);
      const passed = result.checks.filter((check) => check.ok).length;
      console.log(`full-queue ${run.name}: ${passed}/${result.checks.length} checks passed`);
    }
  } finally {
    writeFileSync(join(out, "full-queue-toggle.json"), JSON.stringify({
      date: new Date().toISOString(),
      centerTolerancePx: CENTER_TOLERANCE_PX,
      topBandPx: TOP_BAND_PX,
      edgeBandPx: EDGE_BAND_PX,
      scenarios,
      failures,
    }, null, 2) + "\n");
  }
  return failures;
}
