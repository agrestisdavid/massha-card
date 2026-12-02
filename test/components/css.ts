// Inspect Lit stylesheets without relying on browser layout or computed styles.
import type { CSSResultGroup } from "lit";

export function cssOf(styles: CSSResultGroup | undefined): string {
  if (!styles) return "";
  if (Array.isArray(styles)) return styles.map(cssOf).join("\n");
  const text = "cssText" in styles ? styles.cssText : Array.from(styles.cssRules, (rule) => rule.cssText).join("\n");
  return text.replace(/\/\*[\s\S]*?\*\//g, "");
}

export function rules(css: string): { selector: string; body: string }[] {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1]!.trim().replace(/\s+/g, " "), body: m[2]! }));
}
