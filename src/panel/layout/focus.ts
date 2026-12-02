// Finds focus targets across shadow roots for sheets and the full-card player.

/**
 * The focused element of a document or shadow root; null when there is none. A focused element
 * that was removed meanwhile counts as none (browsers move the focus to the body then; some test
 * DOMs keep it and even throw while resolving it).
 */
export function activeIn(root: Document | ShadowRoot | null | undefined): Element | null {
  if (!root) return null;
  try {
    const active = root.activeElement;
    return active?.isConnected ? active : null;
  } catch {
    return null;
  }
}

/** The focused element, following open shadow roots down (undefined: none or the body). */
export function deepActiveElement(doc: Document = document): HTMLElement | undefined {
  let active: Element | null = activeIn(doc);
  for (let next = activeIn(active?.shadowRoot); next; next = activeIn(active?.shadowRoot)) active = next;
  if (!active || active === doc.body || active === doc.documentElement) return undefined;
  return active as HTMLElement;
}

/** True when `node` is `container` or lies inside it, also through shadow roots. */
export function containsDeep(container: Node, node: Node | null | undefined): boolean {
  let current: Node | null | undefined = node;
  while (current) {
    if (current === container) return true;
    current = current.parentNode ?? (current as ShadowRoot).host ?? null;
  }
  return false;
}

const NATIVE = "button, input, select, textarea, a[href], [tabindex]";

function isTabStop(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement) || !el.matches(NATIVE)) return false;
  if (el.tabIndex < 0 || el.hasAttribute("disabled") || el.hidden) return false;
  if (el.getAttribute("aria-hidden") === "true") return false;
  if (typeof el.checkVisibility === "function" && el.isConnected) {
    try {
      if (!el.checkVisibility()) return false;
    } catch {
      // Older engines: treat as visible.
    }
  }
  return true;
}

/** Keyboard stops inside `root` (not `root` itself) in focus order. Inert subtrees are skipped. */
export function tabStops(root: Element | ShadowRoot): HTMLElement[] {
  const out: HTMLElement[] = [];
  const visit = (node: Element): void => {
    if (node.hasAttribute("inert") || (node as HTMLElement).hidden) return;
    if (isTabStop(node)) out.push(node);
    if (node instanceof HTMLSlotElement) {
      for (const assigned of node.assignedElements({ flatten: true })) visit(assigned);
      return;
    }
    const children = node.shadowRoot ? node.shadowRoot.children : node.children;
    for (const child of [...children]) visit(child);
  };
  for (const child of [...root.children]) visit(child);
  return out;
}
