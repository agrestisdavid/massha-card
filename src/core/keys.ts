// Row keys for Lit's repeat(): stable across updates and unique within a list.

/**
 * Keep each URI when available. Resolve collisions with numbered suffixes, including collisions
 * with literal URIs containing those suffixes. Appending rows never changes existing keys.
 */
export function uniqueKeys(values: readonly string[]): string[] {
  const used = new Set<string>();
  const counts = new Map<string, number>();
  return values.map((value) => {
    let count = counts.get(value) ?? 1;
    let key = value;
    while (used.has(key)) key = `${value}#${++count}`;
    counts.set(value, count);
    used.add(key);
    return key;
  });
}
