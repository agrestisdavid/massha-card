// Registers a happy-dom window as globals. Import this FIRST in component tests, before any
// module that imports Lit, so Lit's Node build picks up the real DOM classes.

import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered) {
  GlobalRegistrator.register({ url: "http://localhost/", width: 1024, height: 768 });
}

/** Waits for a Lit element (and optionally nested ones) to finish rendering. */
export async function settle(el: Element & { updateComplete?: Promise<unknown> }): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await el.updateComplete;
    const nested = [...(el.shadowRoot?.querySelectorAll("*") ?? [])] as (Element & { updateComplete?: Promise<unknown> })[];
    await Promise.all(nested.map((n) => n.updateComplete));
    await new Promise((r) => setTimeout(r, 0));
  }
}

/** Query inside the shadow root. */
export function $<T extends Element = HTMLElement>(el: Element, selector: string): T {
  const found = el.shadowRoot?.querySelector<T>(selector);
  if (!found) throw new Error(`not found: ${selector}`);
  return found;
}
