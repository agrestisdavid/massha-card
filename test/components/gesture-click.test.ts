import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { normalizeItem } from "../../src/api/normalize.ts";
import type { RawSearchResponse } from "../../src/api/types.ts";
import { LONG_PRESS_MS } from "../../src/components/media-row.ts";
import type { MasshaPlayMenu } from "../../src/components/play-menu.ts";
import { $, settle } from "../helpers/dom.ts";
import { fixture } from "../helpers/fixtures.ts";
import { mountCard } from "../panel-layout/helpers.ts";

const track = normalizeItem(fixture<RawSearchResponse>("ma/search.json").tracks![1]!);
const pointerId = 7;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const pointer = (type: string) => new PointerEvent(type, {
  pointerType: "touch", pointerId, bubbles: true, composed: true, cancelable: true, detail: 1,
});
const click = (el: EventTarget) => el.dispatchEvent(pointer("click"));

afterEach(() => { document.body.replaceChildren(); });

function probe(container: HTMLElement) {
  const button = container.appendChild(document.createElement("button"));
  let hits = 0;
  button.addEventListener("click", () => { hits++; });
  return { button, count: () => hits };
}

for (const tag of ["massha-media-row", "massha-media-tile"] as const) {
  for (const gesture of ["contextmenu", "long press"] as const) {
    async function open(card: HTMLElement) {
      const source = $(card, "ha-card").appendChild(document.createElement(tag));
      source.item = track;
      await settle(source);
      const main = $(source, ".main");
      if (gesture === "contextmenu") {
        main.dispatchEvent(new MouseEvent("contextmenu", { button: 2, bubbles: true, composed: true, cancelable: true }));
      } else {
        main.dispatchEvent(pointer("pointerdown"));
        await wait(LONG_PRESS_MS + 30);
      }
      const menu = $<MasshaPlayMenu>(card, "massha-play-menu");
      await menu.updateComplete;
      assert.equal(menu.item, track);
      return { source, menu };
    }

    it(`${tag}: ${gesture} blocks the overlay ghost across a row rerender, not another card or dashboard control`, async () => {
      const { el: origin } = await mountCard();
      const { el: other } = await mountCard();
      const outside = probe(document.body);
      const foreign = probe($(other, "ha-card"));
      const { source, menu } = await open(origin);
      const close = $(menu, "button.close");
      // A render can replace the source entirely while the newly opened sheet stays mounted.
      source.replaceWith(document.createElement(tag));
      if (gesture === "long press") close.dispatchEvent(pointer("pointerup"));
      assert.equal(click(foreign.button), true);
      assert.equal(click(outside.button), true);
      assert.deepEqual([foreign.count(), outside.count()], [1, 1]);
      assert.equal(click(close), false, "the same gesture's ghost must not activate the overlay");
      assert.equal(menu.item, track, "ghost did not close the menu");
      assert.equal(click(close), true, "the guard consumes only one click");
      await menu.updateComplete;
      assert.equal(menu.item, undefined);
    });

    it(`${tag}: ${gesture} leaves no stale guard when changing dashboards or remounting`, async () => {
      const { el: origin } = await mountCard();
      const { el: destination } = await mountCard();
      const old = probe($(origin, "ha-card"));
      const next = probe($(destination, "ha-card"));
      destination.remove();
      const { source } = await open(origin);
      if (gesture === "long press") $(source, ".main").dispatchEvent(pointer("pointerup"));
      origin.remove();
      document.body.append(destination);
      assert.equal(click(next.button), true);
      assert.equal(next.count(), 1);
      destination.remove();
      document.body.append(origin);
      assert.equal(click(old.button), true, "the disconnected card also dropped its own guard");
      assert.equal(old.count(), 1);
    });
  }
}
