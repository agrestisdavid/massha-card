// Checks visibility transitions and observer cleanup without a browser.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { VisibilityTracker } from "../../src/core/visibility.ts";

/** Recording IntersectionObserver stand-in; `fire(isIntersecting)` delivers an entry. */
function fakeObserver() {
  const instances: { observed: unknown[]; disconnected: boolean; fire(on: boolean): void }[] = [];
  class Observer {
    observed: unknown[] = [];
    disconnected = false;
    private readonly callback: IntersectionObserverCallback;
    constructor(callback: IntersectionObserverCallback) {
      this.callback = callback;
      instances.push(this);
    }
    observe(el: Element): void {
      this.observed.push(el);
    }
    disconnect(): void {
      this.disconnected = true;
    }
    fire(on: boolean): void {
      this.callback([{ isIntersecting: on } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }
  }
  return { Observer, instances };
}

function fakeDocument() {
  const listeners = new Set<() => void>();
  return {
    visibilityState: "visible" as string,
    listeners,
    addEventListener(_type: "visibilitychange", listener: () => void) {
      listeners.add(listener);
    },
    removeEventListener(_type: "visibilitychange", listener: () => void) {
      listeners.delete(listener);
    },
    set(state: string) {
      this.visibilityState = state;
      for (const l of [...listeners]) l();
    },
  };
}

const el = {} as Element;

describe("VisibilityTracker", () => {
  it("starts visible; follows the element on and off screen; reports only changes", () => {
    const { Observer, instances } = fakeObserver();
    const doc = fakeDocument();
    const seen: boolean[] = [];
    const tracker = new VisibilityTracker((v) => seen.push(v), { observer: Observer, document: doc });
    tracker.observe(el);
    assert.equal(tracker.visible, true);
    assert.deepEqual(instances[0]!.observed, [el]);
    instances[0]!.fire(true);
    instances[0]!.fire(false);
    instances[0]!.fire(false);
    assert.equal(tracker.visible, false);
    instances[0]!.fire(true);
    assert.deepEqual(seen, [false, true]);
  });

  it("a hidden document counts as not visible, also while on screen", () => {
    const { Observer, instances } = fakeObserver();
    const doc = fakeDocument();
    const seen: boolean[] = [];
    const tracker = new VisibilityTracker((v) => seen.push(v), { observer: Observer, document: doc });
    tracker.observe(el);
    doc.set("hidden");
    assert.equal(tracker.visible, false);
    instances[0]!.fire(false);
    doc.set("visible");
    assert.equal(tracker.visible, false, "still off screen");
    instances[0]!.fire(true);
    assert.deepEqual(seen, [false, true]);
  });

  it("disconnect stops observer and listener; observing again starts fresh as visible", () => {
    const { Observer, instances } = fakeObserver();
    const doc = fakeDocument();
    const seen: boolean[] = [];
    const tracker = new VisibilityTracker((v) => seen.push(v), { observer: Observer, document: doc });
    tracker.observe(el);
    instances[0]!.fire(false);
    tracker.disconnect();
    assert.equal(instances[0]!.disconnected, true);
    assert.equal(doc.listeners.size, 0);
    assert.equal(tracker.observing, false);
    doc.set("hidden");
    doc.set("visible");
    tracker.observe(el);
    assert.equal(instances.length, 2);
    assert.equal(tracker.visible, true);
    assert.deepEqual(seen, [false]);
    // observe() twice does not stack observers or listeners.
    tracker.observe(el);
    assert.equal(instances[1]!.disconnected, true);
    assert.equal(doc.listeners.size, 1);
  });

  it("without IntersectionObserver only the document state counts", () => {
    const doc = fakeDocument();
    const seen: boolean[] = [];
    const tracker = new VisibilityTracker((v) => seen.push(v), { observer: null, document: doc });
    tracker.observe(el);
    assert.equal(tracker.visible, true);
    doc.set("hidden");
    doc.set("visible");
    assert.deepEqual(seen, [false, true]);
    tracker.disconnect();
  });

  it("starting while the document is hidden: not visible, no callback until it shows", () => {
    const { Observer } = fakeObserver();
    const doc = fakeDocument();
    doc.visibilityState = "hidden";
    const seen: boolean[] = [];
    const tracker = new VisibilityTracker((v) => seen.push(v), { observer: Observer, document: doc });
    tracker.observe(el);
    assert.equal(tracker.visible, false);
    doc.set("visible");
    assert.deepEqual(seen, [true]);
  });
});
