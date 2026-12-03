// The Rollup loader replaces this module with all locale files, packed by canonical key order.
// Keep the starter catalogs available to unbundled Node tests too.
import de from "./locales/de.ts";
import enGB from "./locales/en-GB.ts";
import { packCatalog, type Catalogs } from "./schema.ts";

export const catalogs: Catalogs = { de: packCatalog(de), "en-GB": packCatalog(enGB) };
