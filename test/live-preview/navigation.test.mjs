import assert from "node:assert/strict";
import { test } from "node:test";
import { openStartPanel, previewNavigation, previewPosition } from "../../tools/live-preview/page/navigation.js";

test("speaker URLs keep a valid navigation start and open the overlay after mount", async () => {
  for (const [query, tab] of [["tab=speakers", "discover"], ["panel=speakers", "discover"], ["tab=library&panel=speakers", "library"]]) {
    const start = previewNavigation(new URLSearchParams(query));
    assert.deepEqual(start, { tab, panel: "speakers" });
    let mounted = false;
    const calls = [];
    await openStartPanel({
      updateComplete: Promise.resolve().then(() => { mounted = true; }),
      openTab: id => calls.push({ mounted, id }),
    }, start.panel);
    assert.deepEqual(calls, [{ mounted: true, id: "speakers" }]);
  }
  assert.deepEqual(previewNavigation(new URLSearchParams()), { tab: "now_playing", panel: "" });
});

test("reported navigation and overlay follow card state, not the requested scenario", () => {
  const layout = { speakersOpen: true };
  const card = { panelNav: "library", fullscreenOpen: false, shadowRoot: { querySelector: () => layout } };
  assert.deepEqual(previewPosition(card), { navigationView: "library", overlay: "speakers" });
  layout.speakersOpen = false;
  assert.equal(previewPosition(card).overlay, null);
  card.fullscreenOpen = true;
  assert.deepEqual(previewPosition(card), { navigationView: "library", overlay: "now_playing" });
});
