import { join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { catalogLayout, packCatalog } from "../../src/i18n/schema.ts";
import { englishFile, loadCatalogs, localesDir, placeholderCatalog } from "./catalogs.mjs";

const modulePath = fileURLToPath(new URL("../../src/i18n/catalogs.ts", import.meta.url));

export function bundleLocales({ simulate = false, keyed = false } = {}) {
  return {
    name: "bundle-locales",
    async load(id) {
      if (normalize(id) !== modulePath) return null;
      this.addWatchFile(englishFile);
      this.addWatchFile(localesDir);
      const { english, entries, missing, errors } = await loadCatalogs();
      if (errors.length) this.error(errors.join("\n"));
      for (const code of entries.keys()) this.addWatchFile(join(localesDir, `${code}.ts`));
      if (simulate) for (const code of missing) entries.set(code, placeholderCatalog(code, english));
      const { keys } = catalogLayout(english);
      const values = Object.fromEntries([...entries].map(([code, strings]) => [code, keyed ? strings : packCatalog(strings, keys)]));
      const json = JSON.stringify(values);
      if (keyed) {
        return `import { packCatalog } from "./schema.ts";
          export const catalogs = Object.fromEntries(Object.entries(${json}).map(([code, data]) => [code, packCatalog(data)]));`;
      }
      return `export const catalogs = ${json};`;
    },
  };
}
