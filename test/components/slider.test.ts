// Pointer and keyboard behavior of the accessible slider.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { assertSame } from "./same.ts";
import { describe, it } from "node:test";
import { MasshaSlider, clampToStep, ratioOf, valueForKey, valueFromRatio } from "../../src/components/slider.ts";
import { $, settle } from "../helpers/dom.ts";

describe("slider math", () => {
  it("clampToStep", () => {
    assert.equal(clampToStep(47, 0, 100, 5), 45);
    assert.equal(clampToStep(48, 0, 100, 5), 50);
    assert.equal(clampToStep(140, 0, 100, 1), 100);
    assert.equal(clampToStep(-1, 0, 100, 1), 0);
    assert.equal(clampToStep(0.1 + 0.2, 0, 1, 0.01), 0.3);
    assert.equal(clampToStep(Number.NaN, 10, 20, 1), 10);
  });

  it("valueFromRatio / ratioOf", () => {
    assert.equal(valueFromRatio(0.5, 0, 214, 1), 107);
    assert.equal(valueFromRatio(-2, 0, 100, 1), 0);
    assert.equal(valueFromRatio(3, 0, 100, 1), 100);
    assert.equal(ratioOf(25, 0, 100), 0.25);
    assert.equal(ratioOf(5, 5, 5), 0);
  });

  it("valueForKey", () => {
    assert.equal(valueForKey("ArrowRight", 50, 0, 100, 1), 51);
    assert.equal(valueForKey("ArrowDown", 50, 0, 100, 1), 49);
    assert.equal(valueForKey("PageUp", 50, 0, 100, 1), 60);
    assert.equal(valueForKey("PageDown", 5, 0, 100, 1), 0);
    assert.equal(valueForKey("Home", 50, 0, 100, 1), 0);
    assert.equal(valueForKey("End", 50, 0, 100, 1), 100);
    assert.equal(valueForKey("a", 50, 0, 100, 1), undefined);
  });
});

describe("<massha-slider>", () => {
  async function make(props: Partial<MasshaSlider> = {}) {
    const el = document.createElement("massha-slider") as MasshaSlider;
    Object.assign(el, { value: 40, min: 0, max: 100, step: 1, label: "Volume" }, props);
    document.body.append(el);
    await settle(el);
    return el;
  }

  it("renders an ARIA slider", async () => {
    const el = await make({ formatValue: (v: number) => `${v} %` });
    const slider = $(el, "[role=slider]");
    assert.equal(slider.getAttribute("aria-valuenow"), "40");
    assert.equal(slider.getAttribute("aria-valuemin"), "0");
    assert.equal(slider.getAttribute("aria-valuemax"), "100");
    assert.equal(slider.getAttribute("aria-valuetext"), "40 %");
    assert.equal(slider.getAttribute("aria-label"), "Volume");
    assert.equal(slider.getAttribute("tabindex"), "0");
    el.remove();
  });

  it("keyboard: value-input on keydown, value-change only on keyup", async () => {
    const el = await make();
    const inputs: number[] = [];
    const changes: number[] = [];
    el.addEventListener("value-input", (e) => inputs.push(e.detail.value));
    el.addEventListener("value-change", (e) => changes.push(e.detail.value));
    const slider = $(el, "[role=slider]");
    slider.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    slider.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await settle(el);
    assert.deepEqual(inputs, [41, 42]);
    assert.deepEqual(changes, []);
    assert.ok(el.shadowRoot!.querySelector(".bubble"), "bubble visible while keying");
    slider.dispatchEvent(new KeyboardEvent("keyup", { key: "ArrowRight", bubbles: true }));
    await settle(el);
    assert.deepEqual(changes, [42]);
    assertSame(el.shadowRoot!.querySelector(".bubble"), null);
    assert.equal($(el, "[role=slider]").getAttribute("aria-valuenow"), "42", "keeps the committed value until value follows");
    el.value = 42;
    await settle(el);
    assert.equal($(el, "[role=slider]").getAttribute("aria-valuenow"), "42");
    el.remove();
  });

  it("pointer: shows the value while dragging, commits on release", async () => {
    const el = await make();
    const slider = $(el, "[role=slider]");
    slider.getBoundingClientRect = () => ({ left: 0, width: 200, top: 0, height: 28, right: 200, bottom: 28, x: 0, y: 0, toJSON() {} }) as DOMRect;
    const changes: number[] = [];
    el.addEventListener("value-change", (e) => changes.push(e.detail.value));
    slider.dispatchEvent(new PointerEvent("pointerdown", { clientX: 50, button: 0, pointerId: 1, pointerType: "mouse", bubbles: true }));
    slider.dispatchEvent(new PointerEvent("pointermove", { clientX: 150, pointerId: 1, pointerType: "mouse", bubbles: true }));
    await settle(el);
    assert.equal($(el, ".bubble").textContent?.trim(), "75");
    assert.deepEqual(changes, []);
    slider.dispatchEvent(new PointerEvent("pointerup", { clientX: 160, pointerId: 1, pointerType: "mouse", bubbles: true }));
    await settle(el);
    assert.deepEqual(changes, [80]);
    el.remove();
  });

  it("disabled: no events, not focusable", async () => {
    const el = await make({ disabled: true });
    const changes: number[] = [];
    el.addEventListener("value-change", (e) => changes.push(e.detail.value));
    const slider = $(el, "[role=slider]");
    assert.equal(slider.getAttribute("tabindex"), "-1");
    assert.equal(slider.getAttribute("aria-disabled"), "true");
    slider.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    slider.dispatchEvent(new KeyboardEvent("keyup", { key: "End", bubbles: true }));
    await settle(el);
    assert.deepEqual(changes, []);
    el.remove();
  });
});
