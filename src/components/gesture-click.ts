import { LitElement, type ReactiveController } from "lit";

/** Grace period for the browser to deliver the click that follows the gesture. */
export const CLICK_GUARD_MS = 400;
const MAX_PRESS_MS = 15000;
const guards = new WeakMap<LitElement, () => void>();

function cardScope(source: LitElement): LitElement {
  for (let node: Node | null = source; node; node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null)) {
    if (node instanceof LitElement && node.localName === "massha-card") return node;
  }
  return source;
}

/**
 * The click from the menu-opening gesture can land on the newly opened sheet instead
 * of the row. Capture it on that card instance, not on the document or on the row.
 * The controller outlives a rerender of the source but stops immediately on card removal.
 */
export function guardGestureClick(source: LitElement, pointerId?: number): void {
  const scope = cardScope(source);
  if (!scope.isConnected) return;
  guards.get(scope)?.();
  const doc = scope.ownerDocument;
  let awaitingRelease = pointerId !== undefined;
  let timer: ReturnType<typeof setTimeout>;

  const controller: ReactiveController = { hostDisconnected: stop };
  function stop(): void {
    clearTimeout(timer);
    scope.removeEventListener("click", swallow, true);
    scope.removeEventListener("pointerdown", newPress, true);
    doc.removeEventListener("pointerup", released, true);
    doc.removeEventListener("pointercancel", canceled, true);
    scope.removeController(controller);
    guards.delete(scope);
  }
  function swallow(ev: MouseEvent): void {
    // Keyboard clicks aren't release clicks. PointerEvent clicks carry the originating ID;
    // older browsers deliver a MouseEvent without that field.
    if (awaitingRelease || ev.detail === 0 || ev.button !== 0 ||
        (pointerId !== undefined && "pointerId" in ev && ev.pointerId !== pointerId)) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    stop();
  }
  function newPress(ev: PointerEvent): void {
    // A new press after the release is intentional, including on the sheet itself.
    if (!awaitingRelease || ev.pointerId === pointerId) stop();
  }
  function released(ev: PointerEvent): void {
    if (!awaitingRelease || ev.pointerId !== pointerId) return;
    awaitingRelease = false;
    clearTimeout(timer);
    timer = setTimeout(stop, CLICK_GUARD_MS);
  }
  function canceled(ev: PointerEvent): void {
    if (awaitingRelease && ev.pointerId === pointerId) stop();
  }

  scope.addEventListener("click", swallow, true);
  scope.addEventListener("pointerdown", newPress, true);
  if (awaitingRelease) {
    // The pointer can be released outside the card. Only observe its lifetime there.
    doc.addEventListener("pointerup", released, { passive: true, capture: true });
    doc.addEventListener("pointercancel", canceled, { passive: true, capture: true });
  }
  timer = setTimeout(stop, awaitingRelease ? MAX_PRESS_MS : CLICK_GUARD_MS);
  guards.set(scope, stop);
  scope.addController(controller);
}
